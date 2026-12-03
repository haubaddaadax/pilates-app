import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HLS_DIR, KEYS_DIR } from './config.ts';
import { db } from './db.ts';

/**
 * Transcodes an uploaded raw video into AES-128 encrypted HLS segments.
 * The 16-byte decryption key is stored strictly outside the HLS directory
 * and served only via authenticated, short-lived signed requests.
 */
export function enqueueHlsEncryption(lessonId: string, rawFilePath: string): void {
  setImmediate(() => {
    void runEncryption(lessonId, rawFilePath);
  });
}

async function runEncryption(lessonId: string, rawFilePath: string): Promise<void> {
  const lessonHlsDir = path.join(HLS_DIR, lessonId);
  fs.mkdirSync(lessonHlsDir, { recursive: true });

  const keyFilePath = path.join(KEYS_DIR, `${lessonId}.key`);
  const keyInfoPath = path.join(KEYS_DIR, `${lessonId}.keyinfo`);
  const playlistPath = path.join(lessonHlsDir, 'index.m3u8');
  const segmentPattern = path.join(lessonHlsDir, 'seg_%04d.ts');

  try {
    // 1. Generate random 16-byte AES-128 key + IV
    const keyBytes = crypto.randomBytes(16);
    const ivHex = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(keyFilePath, keyBytes);

    // keyinfo format:
    // Line 1: URI written into m3u8 (rewritten dynamically per request with signature)
    // Line 2: Local path to key file for ffmpeg to encrypt segments
    // Line 3: IV in hex
    const keyInfoContent = `key\n${keyFilePath}\n${ivHex}\n`;
    fs.writeFileSync(keyInfoPath, keyInfoContent, 'utf8');

    // 2. Probe duration (best effort)
    const durationSec = await probeDuration(rawFilePath).catch(() => 0);

    // 3. Run FFmpeg to produce encrypted HLS
    await new Promise<void>((resolve, reject) => {
      const args = [
        '-y',
        '-i',
        rawFilePath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-f',
        'hls',
        '-hls_time',
        '6',
        '-hls_playlist_type',
        'vod',
        '-hls_key_info_file',
        keyInfoPath,
        '-hls_segment_filename',
        segmentPattern,
        playlistPath,
      ];

      const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}: ${stderr}`));
      });
    });

    // Clean up temporary keyinfo and raw source file so original MP4 is never retained unencrypted
    if (fs.existsSync(keyInfoPath)) fs.unlinkSync(keyInfoPath);
    if (fs.existsSync(rawFilePath)) fs.unlinkSync(rawFilePath);

    db.prepare('UPDATE lessons SET status = ?, duration_sec = ?, error_msg = ? WHERE id = ?').run(
      'ready',
      Math.round(durationSec),
      '',
      lessonId
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.prepare('UPDATE lessons SET status = ?, error_msg = ? WHERE id = ?').run('failed', msg.slice(0, 500), lessonId);
    if (fs.existsSync(keyInfoPath)) fs.unlinkSync(keyInfoPath);
  }
}

function probeDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    let out = '';
    proc.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) {
        const val = parseFloat(out.trim());
        resolve(Number.isFinite(val) ? val : 0);
      } else {
        reject(new Error('ffprobe failed'));
      }
    });
  });
}
