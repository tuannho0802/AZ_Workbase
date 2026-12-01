// 1 lượt quét: lấy danh sách Page từ web -> mở Facebook bằng trình duyệt của bot -> chia clip theo ngày KPI -> gửi lên web.
// Dùng chung cho `npm start/now/dry-run` (index.mjs) và agent (agent.mjs, khi Admin bấm "Quét ngay" hoặc tới lịch).
import { openBrowser } from './browser.mjs';
import { config, readState, writeState } from './common.mjs';
import { NotLoggedInError, scanPage } from './facebook.mjs';
import { finalDatesToSend, kpiDateOf, kpiWindow } from './kpi-time.mjs';

/**
 * Các ngày cần quét theo chế độ:
 *  - catchup: các ngày ĐÃ CHỐT còn thiếu (từ lần gửi thành công cuối, tối đa MAX_CATCHUP_DAYS) (+ hôm nay tạm tính nếu SEND_PROVISIONAL=true)
 *  - today:   ngày KPI hiện tại (từ 9:00 hôm nay tới bây giờ, tạm tính)
 *  - date:    đúng 1 ngày KPI (chưa hết khung thì tính tới bây giờ, tạm tính)
 * Trả về { finals: [...], provisional: 'YYYY-MM-DD' | null }.
 */
export function planDates({ mode = 'catchup', date } = {}, now = new Date(), state = readState()) {
  const h = config.startHour;
  const current = kpiDateOf(now, h);
  if (mode === 'today') return { finals: [], provisional: current };
  if (mode === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error(`Ngày không hợp lệ: ${date}`);
    if (date > current) throw new Error(`Ngày KPI ${date} chưa bắt đầu (khung bắt đầu ${h}:00 ngày đó).`);
    return date === current ? { finals: [], provisional: date } : { finals: [date], provisional: null };
  }
  const finals = finalDatesToSend(now, state.lastSentFinal, config.maxCatchup, h);
  return { finals, provisional: config.sendProvisional ? current : null };
}

/**
 * Chạy 1 lượt quét. Trả về { status, message, dates, pagesOk, pagesFailed, pages }.
 * Ném NotLoggedInError nếu Facebook bị đăng xuất (người gọi báo lại cho web).
 * `runId`: gửi kèm mỗi lần ingest -> web ghi số liệu trước/sau vào "Chi tiết" của lượt đó.
 * `report.pages`: được điền DẦN từng Page (kể cả khi lượt bị lỗi giữa chừng) -> "Chi tiết" trên web
 *   biết Page nào OK/lỗi, bao nhiêu clip theo từng ngày KPI, follower đọc được, mất bao lâu.
 */
export async function runScan({ api, mode = 'catchup', date, runId, dryRun = false, log = console.log, onProgress = () => {}, report = { pages: [] } }) {
  const now = new Date();
  const { finals, provisional } = planDates({ mode, date }, now);
  const allDates = [...finals, ...(provisional ? [provisional] : [])];
  if (!allDates.length) {
    const msg = `Đã gửi đủ tới ngày ${readState().lastSentFinal}. Không có gì để quét.`;
    log(msg);
    return { status: 'success', message: msg, dates: [], pagesOk: 0, pagesFailed: [] };
  }
  log(`Ngày cần quét: ${[...finals, ...(provisional ? [provisional + ' (tạm tính)'] : [])].join(', ')}`);

  const pages = await api.listPages();
  log(`Lấy được ${pages.length} Page Facebook từ web.`);
  if (!pages.length) {
    const msg = 'Module Fanpage chưa có Page Facebook nào (chưa lưu trữ) để quét.';
    log(msg);
    return { status: 'success', message: msg, dates: allDates, pagesOk: 0, pagesFailed: [] };
  }

  const h = config.startHour;
  const from = kpiWindow(allDates[0], h).start;
  const lastEnd = kpiWindow(allDates[allDates.length - 1], h).end;
  const to = lastEnd > now ? now : lastEnd;
  const byDate = Object.fromEntries(allDates.map((d) => [d, []]));
  const failed = [];

  const { page, close } = await openBrowser();
  try {
    for (const [i, p] of pages.entries()) {
      log(`Quét "${p.name}"...`);
      onProgress(`Đang quét "${p.name}" (${i + 1}/${pages.length})`);
      const t0 = Date.now();
      try {
        const { clips, followers } = await scanPage(page, p.url, from, to, {
          scrollRounds: 3 + Math.min(allDates.length, 7),
          log,
        });
        const perDate = [];
        for (const d of allDates) {
          const { start, end } = kpiWindow(d, h);
          const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
          // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
          const isLatest = d === allDates[allDates.length - 1];
          byDate[d].push({ fanpageId: p.id, ...(isLatest && followers != null ? { followers } : {}), clips: dayClips });
          perDate.push({ date: d, clips: dayClips.length, views: dayClips.reduce((a, c) => a + (c.views || 0), 0) });
        }
        report.pages.push({
          fanpageId: p.id,
          name: String(p.name).slice(0, 200),
          ok: true,
          clipsFound: clips.length,
          followers: followers ?? null,
          durationMs: Date.now() - t0,
          perDate,
        });
        log(`  -> ${clips.length} clip trong khoảng cần quét (${perDate.map((x) => `${x.date}: ${x.clips}`).join(', ')}), follower: ${followers ?? 'không đọc được'}`);
      } catch (e) {
        const error = String(e.message).split('\n')[0];
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
        if (e instanceof NotLoggedInError) throw e;
        failed.push(p.name);
        log(`  ! Lỗi khi quét "${p.name}": ${error}`);
      }
    }
  } finally {
    await close();
  }

  const sent = [];
  for (const d of allDates) {
    const payload = { date: d, pages: byDate[d], ...(runId ? { runId } : {}) };
    if (dryRun) {
      log(`[dry-run] Ngày ${d}: ${JSON.stringify(payload, null, 2)}`);
      continue;
    }
    if (!payload.pages.length) continue;
    onProgress(`Đang gửi số liệu ngày ${d}`);
    const r = await api.ingest(payload);
    sent.push(d);
    log(`Đã gửi ngày ${d} (${r.isFinal ? 'đã chốt' : 'tạm tính'}): ${r.pages.map((x) => `Page ${x.fanpageId}=${x.clips} clip`).join(', ')}`);
    // Chỉ chế độ catchup mới dời mốc "đã gửi tới ngày" (quét lại 1 ngày lẻ không làm mất ngày ở giữa).
    if (mode === 'catchup' && r.isFinal && !failed.length) writeState({ lastSentFinal: d, lastRunAt: new Date().toISOString() });
  }
  const pagesOk = pages.length - failed.length;
  if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
  const message = dryRun
    ? `Quét thử (không gửi) ${allDates.join(', ')}: ${pagesOk}/${pages.length} Page OK`
    : `Đã gửi ${sent.join(', ') || '(không có)'}: ${pagesOk}/${pages.length} Page OK${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}`;
  log('Xong.');
  return {
    status: failed.length && pagesOk === 0 ? 'failed' : 'success',
    message,
    dates: allDates,
    pagesOk,
    pagesFailed: failed,
    pages: report.pages,
  };
}
