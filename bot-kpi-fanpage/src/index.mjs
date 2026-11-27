// Bot Báo cáo KPI Fanpage - chạy trên máy văn phòng đã đăng nhập tài khoản FB A.
//   npm start          chờ tới 9:00 (nếu mở máy sớm), quét các ngày KPI đã chốt còn thiếu, gửi lên web. Mỗi ngày chạy 1 lần.
//   npm run now        chạy ngay, không chờ 9:00.
//   npm run dry-run    chạy ngay, CHỈ in kết quả, không gửi lên web.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createApi } from './api.mjs';
import { openBrowser, ROOT } from './browser.mjs';
import { NotLoggedInError, scanPage } from './facebook.mjs';
import { finalDatesToSend, kpiDateOf, kpiWindow, msUntilStartToday } from './kpi-time.mjs';

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const NO_WAIT = args.has('--no-wait');
const START_HOUR = Number(process.env.KPI_START_HOUR || 9);
const MAX_CATCHUP = Number(process.env.MAX_CATCHUP_DAYS || 7);
const SEND_PROVISIONAL = process.env.SEND_PROVISIONAL === 'true';
const HEADLESS = process.env.HEADLESS === 'true';

const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LOCK_FILE = path.join(DATA_DIR, 'running.lock');
fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });
const logFile = path.join(DATA_DIR, 'logs', `${new Date().toISOString().slice(0, 10)}.log`);
const log = (msg) => {
  const line = `[${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}] ${msg}`;
  console.log(line);
  fs.appendFileSync(logFile, line + '\n');
};

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));

/** Khoá đơn giản để 2 lịch (mở máy + 9:00) không chạy chồng nhau. Khoá cũ hơn 3 giờ coi như hỏng. */
function acquireLock() {
  try {
    const st = fs.statSync(LOCK_FILE);
    if (Date.now() - st.mtimeMs < 3 * 3600 * 1000) return false;
  } catch {}
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  return true;
}

async function main() {
  const apiUrl = process.env.AZ_API_URL;
  const secret = process.env.FANPAGE_KPI_BOT_SECRET;
  if (!apiUrl || !secret) throw new Error('Thiếu AZ_API_URL hoặc FANPAGE_KPI_BOT_SECRET trong file .env');
  if (!acquireLock()) {
    log('Bot đang chạy ở cửa sổ khác, bỏ qua lần này.');
    return;
  }
  try {
    if (!NO_WAIT) {
      const wait = msUntilStartToday(new Date(), START_HOUR);
      if (wait > 0) {
        log(`Chưa tới ${START_HOUR}:00, chờ ${Math.round(wait / 60000)} phút...`);
        await new Promise((r) => setTimeout(r, wait + 60 * 1000));
      }
    }

    const state = readState();
    const now = new Date();
    const dates = finalDatesToSend(now, state.lastSentFinal, MAX_CATCHUP, START_HOUR);
    const provisional = SEND_PROVISIONAL ? kpiDateOf(now, START_HOUR) : null;
    if (!dates.length && !provisional) {
      log(`Đã gửi đủ tới ngày ${state.lastSentFinal}. Không có gì để quét.`);
      return;
    }
    log(`Ngày cần quét: ${[...dates, ...(provisional ? [provisional + ' (tạm tính)'] : [])].join(', ')}`);

    const api = createApi(apiUrl, secret);
    const pages = await api.listPages();
    log(`Lấy được ${pages.length} Page Facebook từ web.`);

    const allDates = [...dates, ...(provisional ? [provisional] : [])];
    const from = kpiWindow(allDates[0], START_HOUR).start;
    const to = provisional ? now : kpiWindow(allDates[allDates.length - 1], START_HOUR).end;
    const byDate = Object.fromEntries(allDates.map((d) => [d, []]));
    const failed = [];

    const { ctx, page } = await openBrowser({ headless: HEADLESS });
    try {
      for (const p of pages) {
        log(`Quét "${p.name}"...`);
        try {
          const { clips, followers } = await scanPage(page, p.url, from, to, {
            scrollRounds: 3 + Math.min(allDates.length, 7),
            log,
          });
          for (const d of allDates) {
            const { start, end } = kpiWindow(d, START_HOUR);
            const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
            // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
            const isLatest = d === allDates[allDates.length - 1];
            byDate[d].push({ fanpageId: p.id, ...(isLatest && followers != null ? { followers } : {}), clips: dayClips });
          }
          log(`  -> ${clips.length} clip trong khoảng cần quét, follower: ${followers ?? 'không đọc được'}`);
        } catch (e) {
          if (e instanceof NotLoggedInError) throw e;
          failed.push(p.name);
          log(`  ! Lỗi khi quét "${p.name}": ${String(e.message).split("\n")[0]}`);
        }
      }
    } finally {
      await ctx.close();
    }

    for (const d of allDates) {
      const payload = { date: d, pages: byDate[d] };
      if (DRY) {
        log(`[dry-run] Ngày ${d}: ${JSON.stringify(payload, null, 2)}`);
        continue;
      }
      if (!payload.pages.length) continue;
      const r = await api.ingest(payload);
      log(`Đã gửi ngày ${d} (${r.isFinal ? 'đã chốt' : 'tạm tính'}): ${r.pages.map((x) => `Page ${x.fanpageId}=${x.clips} clip`).join(', ')}`);
      if (r.isFinal && !failed.length) writeState({ ...readState(), lastSentFinal: d, lastRunAt: new Date().toISOString() });
    }
    if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
    log('Xong.');
  } finally {
    fs.rmSync(LOCK_FILE, { force: true });
  }
}

main().catch((e) => {
  log(`LỖI: ${e.message}`);
  fs.rmSync(LOCK_FILE, { force: true });
  process.exit(1);
});
