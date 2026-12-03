import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const STORAGE_ROOT = path.join(SERVER_ROOT, 'storage');
export const RAW_DIR = path.join(STORAGE_ROOT, 'raw');
export const HLS_DIR = path.join(STORAGE_ROOT, 'hls');
export const KEYS_DIR = path.join(STORAGE_ROOT, 'keys');
export const DB_PATH = path.join(STORAGE_ROOT, 'pilates.db');

const envPath = path.join(SERVER_ROOT, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

for (const dir of [STORAGE_ROOT, RAW_DIR, HLS_DIR, KEYS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const CONFIG = {
  port: Number(process.env.PORT || 3001),
  jwtSecret: process.env.JWT_SECRET || 'pilates-dev-jwt-secret-change-in-prod',
  streamSignSecret: process.env.STREAM_SIGN_SECRET || 'pilates-dev-stream-sign-secret-change-in-prod',
  streamUrlTtlSeconds: 10 * 60, // 10 minutes short-lived playback URL
  maxUploadBytes: 2 * 1024 * 1024 * 1024, // 2GB per video
};
