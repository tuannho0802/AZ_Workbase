// Dùng chung cho index.mjs (chạy 1 lần), agent.mjs (chạy nền, nhận lệnh "Quét ngay" từ web) và check.mjs.
import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './browser.mjs';

// Đọc .env cạnh package.json (không phụ thuộc thư mục đang đứng khi chạy - Task Scheduler/shortcut).
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VERSION = pkg.version;
export const HOST = os.hostname().slice(0, 100);

export const config = {
  apiUrl: process.env.AZ_API_URL || '',
  secret: (process.env.FANPAGE_KPI_BOT_SECRET || '').trim(),
  startHour: Number(process.env.KPI_START_HOUR || 9),
  maxCatchup: Number(process.env.MAX_CATCHUP_DAYS || 7),
  sendProvisional: process.env.SEND_PROVISIONAL === 'true',
  headless: process.env.HEADLESS === 'true',
  /** Chu kỳ heartbeat trong giờ làm việc (T2-T6 08:45-18:45 VN) và ngoài giờ. */
  pollSeconds: Math.max(15, Number(process.env.POLL_SECONDS || 60)),
  pollSecondsOffHours: Math.max(60, Number(process.env.POLL_SECONDS_OFFHOURS || 900)),
  /** false = agent KHÔNG tự quét theo lịch, chỉ chạy khi Admin bấm "Quét ngay" trên web. */
  scheduleEnabled: process.env.SCHEDULE_ENABLED !== 'false',
};

export const DATA_DIR = path.join(ROOT, 'data');
export const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LOCK_FILE = path.join(DATA_DIR, 'running.lock');
fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });

export const log = (msg) => {
  const line = `[${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}] ${msg}`;
  console.log(line);
  const file = path.join(DATA_DIR, 'logs', `${new Date().toISOString().slice(0, 10)}.log`);
  try {
    fs.appendFileSync(file, line + '\n');
  } catch {}
};

export const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
};
export const writeState = (patch) => fs.writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...patch }, null, 2));

/** Khoá để 2 tiến trình bot (agent + chạy tay) không quét chồng nhau. Khoá cũ hơn 3 giờ coi như hỏng. */
export function acquireLock() {
  try {
    const st = fs.statSync(LOCK_FILE);
    if (Date.now() - st.mtimeMs < 3 * 3600 * 1000) return false;
  } catch {}
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  return true;
}
export const releaseLock = () => fs.rmSync(LOCK_FILE, { force: true });

const VN_OFFSET_MS = 7 * 3600 * 1000;
/** T2-T6, 08:45-18:45 giờ VN (khớp khung giờ làm việc của backend). */
export function isVnWorkingHours(now = new Date()) {
  const d = new Date(now.getTime() + VN_OFFSET_MS);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return min >= 8 * 60 + 45 && min < 18 * 60 + 45;
}

export function assertConfig() {
  const missing = [];
  if (!config.apiUrl) missing.push('AZ_API_URL');
  if (!config.secret) missing.push('FANPAGE_KPI_BOT_SECRET');
  if (missing.length) throw new Error(`Thiếu ${missing.join(' và ')} trong file .env (mở bot-kpi-fanpage/.env để điền).`);
}
