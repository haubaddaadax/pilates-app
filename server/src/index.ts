import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import multer from 'multer';
import {
  issueJwt,
  requireAuth,
  signStreamToken,
  verifyStreamToken,
  type AuthenticatedRequest,
} from './auth.ts';
import { CONFIG, HLS_DIR, KEYS_DIR, RAW_DIR } from './config.ts';
import { db, hashPassword, verifyPassword } from './db.ts';
import { enqueueHlsEncryption } from './transcoder.ts';

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

const upload = multer({
  dest: RAW_DIR,
  limits: { fileSize: CONFIG.maxUploadBytes },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'pilates-secure-server' });
});

// ==================== Auth ====================

app.post('/api/auth/login', (req, res) => {
  const { username, password, deviceId } = req.body as {
    username?: string;
    password?: string;
    deviceId?: string;
  };
  if (!username || !password) {
    res.status(400).json({ error: '请输入账号和密码' });
    return;
  }

  const user = db
    .prepare('SELECT id, username, password_hash, role, display_name, phone FROM users WHERE username = ?')
    .get(username.trim()) as
    | {
        id: string;
        username: string;
        password_hash: string;
        role: 'coach' | 'student';
        display_name: string;
        phone: string;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: '账号或密码错误' });
    return;
  }

  const effectiveDeviceId = (deviceId || crypto.randomUUID()).slice(0, 64);
  if (user.role === 'student') {
    db.prepare('UPDATE users SET active_device_id = ? WHERE id = ?').run(effectiveDeviceId, user.id);
  }

  const token = issueJwt({
    userId: user.id,
    username: user.username,
    role: user.role,
    displayName: user.display_name,
    phone: user.phone,
    deviceId: effectiveDeviceId,
  });

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      displayName: user.display_name,
      phone: user.phone,
      deviceId: effectiveDeviceId,
    },
  });
});

// ==================== Coach Admin Routes ====================

app.get('/api/coach/courses', requireAuth('coach'), (req: AuthenticatedRequest, res) => {
  const courses = db
    .prepare('SELECT id, title, description, level, created_at FROM courses WHERE coach_id = ? ORDER BY created_at DESC')
    .all(req.user!.userId) as Array<{
    id: string;
    title: string;
    description: string;
    level: string;
    created_at: string;
  }>;

  const stmtLessons = db.prepare(
    'SELECT id, course_id, title, sort_order, duration_sec, status, error_msg, created_at FROM lessons WHERE course_id = ? ORDER BY sort_order ASC, created_at ASC'
  );

  const result = courses.map((c) => ({
    ...c,
    lessons: stmtLessons.all(c.id),
  }));
  res.json({ courses: result });
});

app.post('/api/coach/courses', requireAuth('coach'), (req: AuthenticatedRequest, res) => {
  const { title, description, level } = req.body as {
    title?: string;
    description?: string;
    level?: string;
  };
  if (!title?.trim()) {
    res.status(400).json({ error: '课程名称不能为空' });
    return;
  }
  const id = `course_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO courses (id, title, description, level, coach_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    title.trim(),
    (description || '').trim(),
    (level || '入门').trim(),
    req.user!.userId,
    now
  );
  res.status(201).json({ id, title: title.trim(), description: description || '', level: level || '入门', lessons: [] });
});

app.delete('/api/coach/courses/:courseId', requireAuth('coach'), (req: AuthenticatedRequest, res) => {
  const { courseId } = req.params;
  const lessons = db.prepare('SELECT id FROM lessons WHERE course_id = ?').all(courseId) as Array<{ id: string }>;
  for (const l of lessons) {
    cleanupLessonFiles(l.id);
  }
  db.prepare('DELETE FROM courses WHERE id = ? AND coach_id = ?').run(courseId, req.user!.userId);
  res.json({ ok: true });
});

app.post(
  '/api/coach/courses/:courseId/lessons',
  requireAuth('coach'),
  upload.single('video'),
  (req: AuthenticatedRequest, res) => {
    const { courseId } = req.params;
    const course = db
      .prepare('SELECT id FROM courses WHERE id = ? AND coach_id = ?')
      .get(courseId, req.user!.userId);
    if (!course) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(404).json({ error: '课程不存在' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: '请上传视频文件' });
      return;
    }

    const title = ((req.body?.title as string) || req.file.originalname || '未命名课时').trim();
    const lessonId = `lesson_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE course_id = ?')
      .get(courseId) as { m: number };

    db.prepare(
      'INSERT INTO lessons (id, course_id, title, sort_order, duration_sec, status, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
    ).run(lessonId, courseId, title, (maxOrderRow?.m || 0) + 1, 'encrypting', now);

    enqueueHlsEncryption(lessonId, req.file.path);

    res.status(201).json({
      lesson: {
        id: lessonId,
        course_id: courseId,
        title,
        status: 'encrypting',
        created_at: now,
      },
    });
  }
);

app.delete('/api/coach/lessons/:lessonId', requireAuth('coach'), (req: AuthenticatedRequest, res) => {
  const { lessonId } = req.params;
  const row = db
    .prepare(
      'SELECT l.id FROM lessons l JOIN courses c ON l.course_id = c.id WHERE l.id = ? AND c.coach_id = ?'
    )
    .get(lessonId, req.user!.userId);
  if (!row) {
    res.status(404).json({ error: '课时不存在' });
    return;
  }
  cleanupLessonFiles(lessonId);
  db.prepare('DELETE FROM lessons WHERE id = ?').run(lessonId);
  res.json({ ok: true });
});

app.get('/api/coach/students', requireAuth('coach'), (_req, res) => {
  const students = db
    .prepare("SELECT id, username, display_name, phone, created_at FROM users WHERE role = 'student' ORDER BY created_at DESC")
    .all() as Array<{ id: string; username: string; display_name: string; phone: string; created_at: string }>;

  const stmtEnroll = db.prepare('SELECT course_id FROM enrollments WHERE student_id = ?');
  const result = students.map((s) => ({
    ...s,
    enrolledCourseIds: (stmtEnroll.all(s.id) as Array<{ course_id: string }>).map((e) => e.course_id),
  }));
  res.json({ students: result });
});

app.post('/api/coach/students', requireAuth('coach'), (req, res) => {
  const { username, password, displayName, phone } = req.body as {
    username?: string;
    password?: string;
    displayName?: string;
    phone?: string;
  };
  if (!username?.trim() || !password || !displayName?.trim()) {
    res.status(400).json({ error: '用户名、密码和姓名均为必填' });
    return;
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
  if (exists) {
    res.status(409).json({ error: '该学员账号已存在' });
    return;
  }
  const id = `user_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO users (id, username, password_hash, role, display_name, phone, created_at) VALUES (?, ?, ?, 'student', ?, ?, ?)"
  ).run(id, username.trim(), hashPassword(password), displayName.trim(), (phone || '').trim(), now);
  res.status(201).json({ id, username: username.trim(), display_name: displayName.trim(), phone: phone || '', enrolledCourseIds: [] });
});

app.post('/api/coach/enrollments', requireAuth('coach'), (req, res) => {
  const { studentId, courseId, grant } = req.body as {
    studentId?: string;
    courseId?: string;
    grant?: boolean;
  };
  if (!studentId || !courseId) {
    res.status(400).json({ error: '缺少 studentId 或 courseId' });
    return;
  }
  if (grant) {
    db.prepare('INSERT OR IGNORE INTO enrollments (student_id, course_id, granted_at) VALUES (?, ?, ?)').run(
      studentId,
      courseId,
      new Date().toISOString()
    );
  } else {
    db.prepare('DELETE FROM enrollments WHERE student_id = ? AND course_id = ?').run(studentId, courseId);
  }
  res.json({ ok: true });
});

// ==================== Student Routes ====================

app.get('/api/student/courses', requireAuth('student'), (req: AuthenticatedRequest, res) => {
  const courses = db
    .prepare(
      `SELECT c.id, c.title, c.description, c.level, c.created_at
       FROM courses c
       JOIN enrollments e ON e.course_id = c.id
       WHERE e.student_id = ?
       ORDER BY c.created_at DESC`
    )
    .all(req.user!.userId) as Array<{
    id: string;
    title: string;
    description: string;
    level: string;
    created_at: string;
  }>;

  const stmtLessons = db.prepare(
    "SELECT id, course_id, title, sort_order, duration_sec, status FROM lessons WHERE course_id = ? AND status = 'ready' ORDER BY sort_order ASC, created_at ASC"
  );

  res.json({
    courses: courses.map((c) => ({
      ...c,
      lessons: stmtLessons.all(c.id),
    })),
  });
});

app.get('/api/student/lessons/:lessonId/play-info', requireAuth('student'), (req: AuthenticatedRequest, res) => {
  const { lessonId } = req.params;
  const user = req.user!;

  const lesson = db
    .prepare(
      `SELECT l.id, l.title, l.course_id, l.duration_sec, l.status
       FROM lessons l
       JOIN enrollments e ON e.course_id = l.course_id
       WHERE l.id = ? AND e.student_id = ?`
    )
    .get(lessonId, user.userId) as
    | { id: string; title: string; course_id: string; duration_sec: number; status: string }
    | undefined;

  if (!lesson) {
    res.status(403).json({ error: '未购买或无权观看该课程' });
    return;
  }
  if (lesson.status !== 'ready') {
    res.status(409).json({ error: '课程视频正在加密处理中，请稍后再试' });
    return;
  }

  const { exp, sig } = signStreamToken(lesson.id, user.userId, user.deviceId);
  const query = `uid=${encodeURIComponent(user.userId)}&did=${encodeURIComponent(user.deviceId)}&exp=${exp}&sig=${sig}`;
  const maskedPhone = user.phone ? user.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '';

  res.json({
    lessonId: lesson.id,
    title: lesson.title,
    durationSec: lesson.duration_sec,
    streamPath: `/api/stream/${lesson.id}/index.m3u8?${query}`,
    expiresAt: exp,
    watermark: {
      userId: user.userId,
      displayName: user.displayName,
      phone: maskedPhone,
      label: `${user.displayName} ${maskedPhone || user.username} · 严禁翻拍外传`,
    },
  });
});

// ==================== Secure Encrypted Stream Routes ====================

function validateStreamRequest(req: express.Request, res: express.Response): boolean {
  const { lessonId } = req.params;
  const uid = String(req.query.uid || '');
  const did = String(req.query.did || '');
  const exp = String(req.query.exp || '');
  const sig = String(req.query.sig || '');

  const check = verifyStreamToken(lessonId, uid, did, exp, sig);
  if (!check.valid) {
    res.status(403).json({ error: check.reason || '无权访问视频流' });
    return false;
  }

  // Verify enrollment still exists
  const enrolled = db
    .prepare(
      `SELECT 1 FROM lessons l JOIN enrollments e ON e.course_id = l.course_id WHERE l.id = ? AND e.student_id = ?`
    )
    .get(lessonId, uid);
  if (!enrolled) {
    res.status(403).json({ error: '课程授权已取消' });
    return false;
  }

  return true;
}

app.get('/api/stream/:lessonId/index.m3u8', (req, res) => {
  if (!validateStreamRequest(req, res)) return;
  const { lessonId } = req.params;
  const playlistPath = path.join(HLS_DIR, lessonId, 'index.m3u8');
  if (!fs.existsSync(playlistPath)) {
    res.status(404).end();
    return;
  }

  const query = new URLSearchParams({
    uid: String(req.query.uid),
    did: String(req.query.did),
    exp: String(req.query.exp),
    sig: String(req.query.sig),
  }).toString();

  const rawM3u8 = fs.readFileSync(playlistPath, 'utf8');
  const rewritten = rawM3u8
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('#EXT-X-KEY:') && trimmed.includes('URI="key"')) {
        return trimmed.replace('URI="key"', `URI="/api/stream/${lessonId}/key?${query}"`);
      }
      if (trimmed && !trimmed.startsWith('#') && trimmed.endsWith('.ts')) {
        return `/api/stream/${lessonId}/${trimmed}?${query}`;
      }
      return line;
    })
    .join('\n');

  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Disposition', 'inline');
  res.send(rewritten);
});

app.get('/api/stream/:lessonId/key', (req, res) => {
  if (!validateStreamRequest(req, res)) return;
  const { lessonId } = req.params;
  const keyPath = path.join(KEYS_DIR, `${lessonId}.key`);
  if (!fs.existsSync(keyPath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.send(fs.readFileSync(keyPath));
});

app.get('/api/stream/:lessonId/:segment', (req, res) => {
  if (!validateStreamRequest(req, res)) return;
  const { lessonId, segment } = req.params;
  if (!/^seg_\d+\.ts$/.test(segment)) {
    res.status(400).end();
    return;
  }
  const segPath = path.join(HLS_DIR, lessonId, segment);
  if (!fs.existsSync(segPath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Disposition', 'inline');
  fs.createReadStream(segPath).pipe(res);
});

function cleanupLessonFiles(lessonId: string): void {
  const hlsDir = path.join(HLS_DIR, lessonId);
  const keyPath = path.join(KEYS_DIR, `${lessonId}.key`);
  if (fs.existsSync(hlsDir)) fs.rmSync(hlsDir, { recursive: true, force: true });
  if (fs.existsSync(keyPath)) fs.unlinkSync(keyPath);
}

const aiRateLimitMap = new Map<string, { count: number; resetAt: number }>();

const PILATES_SYSTEM_PROMPT = `你是一位拥有国际认证（STOTT / Balanced Body）的资深普拉提康复与塑形教练。
请严格遵守以下规则：
1. 【领域限制】你只回答与普拉提（Pilates）、核心呼吸、体态评估、肌肉发力控制、动作防代偿及课程编排相关的问题。如果用户提问超出该范围（如编程、娱乐、政治、日常闲聊等），请礼貌拒绝并引导回普拉提专业问题。
2. 【回答必须非常细节】不要只给笼统概念，每次回答尽量拆解到可直接照做的细节：
   - ① 体位摆放：精确到骨盆位置（中立位/后倾）、脊柱延展、肋骨与肩胛骨稳定；
   - ② 呼吸与发力顺序：明确吸气/呼气秒数、盆底肌与腹横肌启动顺序；
   - ③ 常见代偿与微调：指出容易代偿的部位（如腰椎、斜方肌上束、髋屈肌）及退阶/辅助道具方法；
3. 【疑难与高风险转介老师】如果遇到复杂或难以在线判断的情况（如关节刺痛、麻木、椎间盘突出、脊柱侧弯、术后或产后腹直肌严重分离、或需要现场触觉纠偏），切勿强行给结论，必须明确建议：“这个问题涉及个体体态差异，建议你直接去问一下你的普拉提老师，由老师现场评估后为你定制安全参数。”`;

function buildLocalPilatesReply(question: string, role: string, lessonTitle?: string): string {
  const q = question.trim();
  if (/代码|编程|政治|股票|天气|笑话|游戏/.test(q)) {
    return '我是你的专属普拉提教练，仅解答普拉提动作技巧、呼吸节奏、体态改善与课程编排相关问题哦。你可以问我“骨盆中立位怎么找”或“百次拍击怎么做”。';
  }
  if (/痛|麻|突出|侧弯|手术|受伤|产后|分离|眩晕|骨折/.test(q)) {
    return '【安全提示 · 建议咨询老师】\n你提到的情况涉及关节疼痛或特殊体态康复，盲目跟练容易造成二次代偿损伤。建议先暂停高负荷动作，直接询问你的普拉提老师（或物理治疗师），由老师根据你的现场体态与活动度做一对一评估后再安排安全动作。';
  }
  if (/腰|酸|塌/.test(q)) {
    return '【腰部防代偿超详细指导】\n① 体位摆放：仰卧屈膝双脚踩地，先找骨盆中立位，下腰部与垫面保留“可穿过一只蚂蚁”的微隙；若做双腿抬起动作，改用轻度骨盆后倾让腰椎轻贴垫面。\n② 呼吸与发力：用鼻吸气 4 秒准备，用嘴呼气 6 秒时先收紧盆底肌，再将下腹（肚脐下方 2 指）向脊柱方向收平，同时肋骨向内下收拢。\n③ 退阶微调：减小腿部下放角度或改为单腿交替，若仍持续腰酸，建议拍视频或当面去问一下你的普拉提老师帮你检查核心启动顺序。';
  }
  if (/呼吸|吸气|呼气|百次/.test(q)) {
    return '【普拉提横向肋骨呼吸法详解】\n① 预备姿势：坐姿或仰卧，双手轻放于两侧下肋骨外侧，双肩下沉远离耳朵。\n② 吸气（4秒）：用鼻缓慢深吸气，感受两侧及后背肋骨像手风琴一样向两侧撑开，注意肚子不要向前顶出。\n③ 呼气（6秒）：用嘴像吹蜡烛一样均匀吐气，感受双手之间的肋骨缓缓合拢，同时盆底肌微上提、腹横肌收紧像系紧一条隐形腰带。\n④ 实战节拍：练习“百次拍击”时保持吸气拍 5 下、呼气拍 5 下，共 10 组。';
  }
  if (/肩|颈|斜方/.test(q)) {
    return '【肩颈放松与沉肩控制细节】\n① 肩胛定位：动作前先做 3 次“耸肩-沉肩”对比，把肩胛骨下角向后下方裤兜方向沉稳贴住胸廓。\n② 颈部细节：卷腹起身时先微收下巴（像夹住一颗小桃子），用胸椎一节节带动抬起至肩胛骨下角离地，视线看向前方膝盖之间。\n③ 辅助技巧：若颈前侧仍容易紧张，可单手轻托后脑勺承重，或先做退阶版本；如长期改善不明显，建议直接问一下你的普拉提老师调整发力习惯。';
  }
  const roleHint = role === 'coach'
    ? '建议授课时先带学员做 3 分钟骨盆时钟与横向呼吸激活，并观察肋骨是否外翻'
    : '建议从 4 秒吸气、6 秒呼气的慢节奏开始，保持骨盆稳定与脊柱轴向延展';
  const courseHint = lessonTitle ? `（当前课程：${lessonTitle}）` : '';
  return `【普拉提细致指导】${courseHint}\n① 准备：先确认双肩下沉、肋骨微收、骨盆处于稳定中立位。\n② 控制：${roleHint}，动作全程以深层核心控制代替惯性甩动。\n③ 提醒：如果你不确定自己的动作是否标准或遇到个体难点，建议随时去问一下你的普拉提老师进行一对一动作纠正。`;
}

app.post('/api/ai/pilates-chat', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  const now = Date.now();
  const limit = aiRateLimitMap.get(clientIp);
  if (limit && now < limit.resetAt) {
    if (limit.count >= 15) {
      res.status(429).json({ error: '提问过于频繁，请 1 分钟后再试' });
      return;
    }
    limit.count += 1;
  } else {
    aiRateLimitMap.set(clientIp, { count: 1, resetAt: now + 60_000 });
  }

  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const role = req.body?.role === 'coach' ? 'coach' : 'student';
  const lessonTitle = typeof req.body?.lessonTitle === 'string' ? req.body.lessonTitle.trim() : '';
  const clientApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';

  if (!question || question.length > 300) {
    res.status(400).json({ error: '请输入 1-300 字以内的普拉提问题' });
    return;
  }

  const apiKey = clientApiKey || process.env.DEEPSEEK_API_KEY || '';
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  if (!apiKey) {
    res.json({
      provider: 'pilates-expert-local',
      reply: buildLocalPilatesReply(question, role, lessonTitle),
    });
    return;
  }

  try {
    const contextPrefix = `当前提问者身份：${role === 'coach' ? '普拉提老师' : '普拉提学员'}${lessonTitle ? `；当前课程：${lessonTitle}` : ''}。`;
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 800,
        messages: [
          { role: 'system', content: PILATES_SYSTEM_PROMPT },
          { role: 'user', content: `${contextPrefix}\n问题：${question}` },
        ],
      }),
    });

    if (!response.ok) {
      res.json({
        provider: 'pilates-expert-fallback',
        reply: buildLocalPilatesReply(question, role, lessonTitle),
      });
      return;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data?.choices?.[0]?.message?.content?.trim();
    res.json({
      provider: model,
      reply: content || buildLocalPilatesReply(question, role, lessonTitle),
    });
  } catch {
    res.json({
      provider: 'pilates-expert-fallback',
      reply: buildLocalPilatesReply(question, role, lessonTitle),
    });
  }
});

app.listen(CONFIG.port, '0.0.0.0', () => {
  console.log(`[pilates-secure-server] listening on http://0.0.0.0:${CONFIG.port}`);
});
