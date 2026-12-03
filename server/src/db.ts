import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { DB_PATH } from './config.ts';

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('coach', 'student')),
    display_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    active_device_id TEXT DEFAULT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT '入门',
    coach_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (coach_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS lessons (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'encrypting' CHECK(status IN ('uploading', 'encrypting', 'ready', 'failed')),
    error_msg TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS enrollments (
    student_id TEXT NOT NULL,
    course_id TEXT NOT NULL,
    granted_at TEXT NOT NULL,
    PRIMARY KEY (student_id, course_id),
    FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
  );
`);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function seedDefaultData() {
  const now = new Date().toISOString();
  const coachExists = db.prepare('SELECT id FROM users WHERE username = ?').get('coach');
  if (!coachExists) {
    db.prepare(
      'INSERT INTO users (id, username, password_hash, role, display_name, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('user_coach_1', 'coach', hashPassword('coach123'), 'coach', '林教练 (主理人)', '13800000001', now);
  }

  const studentExists = db.prepare('SELECT id FROM users WHERE username = ?').get('student');
  if (!studentExists) {
    db.prepare(
      'INSERT INTO users (id, username, password_hash, role, display_name, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('user_student_1', 'student', hashPassword('student123'), 'student', '张小敏', '13912345678', now);
  }

  const courseExists = db.prepare('SELECT id FROM courses LIMIT 1').get();
  if (!courseExists) {
    const courseId = 'course_pilates_core_1';
    db.prepare(
      'INSERT INTO courses (id, title, description, level, coach_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      courseId,
      '普拉提核心呼吸与脊柱稳定性训练',
      '系统掌握普拉提横向呼吸、骨盆中立位与深层核心激活，安全高效塑形。',
      '基础入门',
      'user_coach_1',
      now
    );
    db.prepare('INSERT OR IGNORE INTO enrollments (student_id, course_id, granted_at) VALUES (?, ?, ?)').run(
      'user_student_1',
      courseId,
      now
    );
  }
}

seedDefaultData();
