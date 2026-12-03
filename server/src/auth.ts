import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { CONFIG } from './config.ts';
import { db } from './db.ts';

export interface AuthPayload {
  userId: string;
  username: string;
  role: 'coach' | 'student';
  displayName: string;
  phone: string;
  deviceId: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

export function issueJwt(payload: AuthPayload): string {
  return jwt.sign(payload, CONFIG.jwtSecret, { expiresIn: '7d' });
}

export function requireAuth(role?: 'coach' | 'student') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
      res.status(401).json({ error: '未登录或缺少身份凭证' });
      return;
    }

    try {
      const decoded = jwt.verify(token, CONFIG.jwtSecret) as AuthPayload;
      if (role && decoded.role !== role) {
        res.status(403).json({ error: '无权访问该端接口' });
        return;
      }

      // Single-device enforcement for students to prevent account sharing
      if (decoded.role === 'student') {
        const row = db
          .prepare('SELECT active_device_id FROM users WHERE id = ?')
          .get(decoded.userId) as { active_device_id: string | null } | undefined;
        if (!row || row.active_device_id !== decoded.deviceId) {
          res.status(401).json({ error: '账号已在其他设备登录，当前会话已下线' });
          return;
        }
      }

      req.user = decoded;
      next();
    } catch {
      res.status(401).json({ error: '登录已过期，请重新登录' });
    }
  };
}

export function signStreamToken(lessonId: string, userId: string, deviceId: string): { exp: number; sig: string } {
  const exp = Math.floor(Date.now() / 1000) + CONFIG.streamUrlTtlSeconds;
  const raw = `${lessonId}:${userId}:${deviceId}:${exp}`;
  const sig = crypto.createHmac('sha256', CONFIG.streamSignSecret).update(raw).digest('hex');
  return { exp, sig };
}

export function verifyStreamToken(
  lessonId: string,
  userId: string,
  deviceId: string,
  expStr: string,
  sig: string
): { valid: boolean; reason?: string } {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return { valid: false, reason: '播放凭证已过期，请刷新页面' };
  }

  const raw = `${lessonId}:${userId}:${deviceId}:${exp}`;
  const expected = crypto.createHmac('sha256', CONFIG.streamSignSecret).update(raw).digest('hex');
  const sigBuf = Buffer.from(sig || '', 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: '非法播放签名' };
  }

  // Also verify active device for student
  const userRow = db
    .prepare('SELECT role, active_device_id FROM users WHERE id = ?')
    .get(userId) as { role: string; active_device_id: string | null } | undefined;
  if (!userRow) {
    return { valid: false, reason: '用户不存在' };
  }
  if (userRow.role === 'student' && userRow.active_device_id !== deviceId) {
    return { valid: false, reason: '账号已在其他设备登录' };
  }

  return { valid: true };
}
