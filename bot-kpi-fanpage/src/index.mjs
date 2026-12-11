// Bot Báo cáo KPI Fanpage - chạy 1 lần rồi thoát (dùng khi không muốn để agent chạy nền).
//   npm start          chờ tới 9:00 (nếu mở máy sớm), quét các ngày KPI đã chốt còn thiếu, gửi lên web.
//   npm run now        chạy ngay, không chờ 9:00.
//   npm run today      chạy ngay, gửi số TẠM TÍNH của ngày KPI hiện tại (9:00 hôm nay tới giờ).
//   npm run now -- --date 2026-11-29   quét lại đúng 1 ngày KPI.
//   npm run now -- --backfill 2026-12-01  quét bù số liệu reel (lượt xem, cảm xúc, bình luận, chia sẻ) của 1 ngày KPI.
//   npm run dry-run    chạy ngay, CHỈ in kết quả, không gửi lên web.
// Muốn bấm "Quét ngay" từ web + tự quét theo lịch: dùng `npm run agent` (xem README).
import './safe-console.mjs';
import { createApi } from './api.mjs';
import { acquireLock, assertConfig, config, HOST, log, releaseLock, VERSION } from './common.mjs';
import { NotLoggedInError } from './facebook.mjs';
import { msUntilStartToday } from './kpi-time.mjs';
import { runScan } from './run.mjs';

const argv = process.argv.slice(2);
const args = new Set(argv);
const DRY = args.has('--dry-run');
const NO_WAIT = args.has('--no-wait');
const dateIdx = argv.indexOf('--date');
const DATE = dateIdx >= 0 ? argv[dateIdx + 1] : undefined;
const bfIdx = argv.indexOf('--backfill');
const BACKFILL = bfIdx >= 0 ? argv[bfIdx + 1] : undefined;
const MODE = BACKFILL ? 'backfill' : DATE ? 'date' : args.has('--today') ? 'today' : 'catchup';

async function main() {
  assertConfig();
  if (!acquireLock()) {
    log('Bot đang chạy ở cửa sổ khác (hoặc agent đang quét), bỏ qua lần này.');
    return;
  }
  const api = createApi(config.apiUrl, config.secret, { userAgent: `az-bot-kpi-fanpage/${VERSION} (${HOST})` });
  let runId = null;
  try {
    if (!NO_WAIT && MODE === 'catchup') {
      const wait = msUntilStartToday(new Date(), config.startHour);
      if (wait > 0) {
        log(`Chưa tới ${config.startHour}:00, chờ ${Math.round(wait / 60000)} phút...`);
        await new Promise((r) => setTimeout(r, wait + 60 * 1000));
      }
    }
    // Ghi lịch sử lên web (không bắt buộc - backend cũ chưa có API này thì bỏ qua).
    if (!DRY) runId = await api.startRun({ source: 'manual', mode: MODE, ...(BACKFILL || DATE ? { date: BACKFILL || DATE } : {}) }).catch(() => null);
    const result = await runScan({ api, mode: MODE, date: BACKFILL || DATE, dryRun: DRY, log });
    if (runId) await api.finishRun(runId, result).catch(() => {});
  } catch (e) {
    const message = e instanceof NotLoggedInError ? e.message : String(e.message).slice(0, 900);
    if (runId) await api.finishRun(runId, { status: 'failed', message }).catch(() => {});
    throw e;
  } finally {
    releaseLock();
  }
}

main().catch((e) => {
  log(`LỖI: ${e.message}`);
  releaseLock();
  process.exit(1);
});
