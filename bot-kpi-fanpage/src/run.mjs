// 1 lượt quét: lấy danh sách Page từ web -> mở Facebook bằng trình duyệt của bot -> chia clip theo ngày KPI -> gửi lên web.
// Dùng chung cho `npm start/now/dry-run` (index.mjs) và agent (agent.mjs, khi Admin bấm "Quét ngay" hoặc tới lịch).
import { openBrowser } from './browser.mjs';
import { config, readState, writeState } from './common.mjs';
import { describeDiag, NotLoggedInError, scanPage } from './facebook.mjs';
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

/** Gợi ý lý do khi 1 Page ra 0 clip (dựa trên chẩn đoán của scanPage). */
export function zeroClipHint(d) {
  if (!d) return 'không có chẩn đoán';
  const listed = d.tabs.reduce((a, t) => a + (t.listed || 0), 0);
  if (!listed) return 'không thấy video nào ở tab Reels và tab Video. Kiểm tra link Page đúng chưa, tài khoản Facebook của bot xem được Page không';
  if (d.noPublishTime && !d.older && !d.newer) return 'có video nhưng không đọc được giờ đăng (Facebook đổi giao diện?). Chạy "npm run scan-page" để xem chi tiết';
  if (d.older && !d.newer) return 'các video mới nhất đều đăng TRƯỚC khung giờ cần quét, tức Page không đăng clip trong ngày KPI này';
  if (d.newer && !d.older) return 'các video đều đăng SAU khung giờ cần quét';
  return 'không có video nào nằm trong khung giờ cần quét';
}

/**
 * Chạy 1 lượt quét. Trả về { status, message, dates, pagesOk, pagesFailed, pages }.
 * Ném NotLoggedInError nếu Facebook bị đăng xuất (người gọi báo lại cho web).
 * `runId`: gửi kèm mỗi lần ingest -> web ghi số liệu trước/sau vào "Chi tiết" của lượt đó.
 * `report.pages`: được điền DẦN từng Page (kể cả khi lượt bị lỗi giữa chừng) -> "Chi tiết" trên web
 *   biết Page nào OK/lỗi, bao nhiêu clip theo từng ngày KPI, follower đọc được, mất bao lâu.
 */
export async function runScan({
  api,
  mode = 'catchup',
  date,
  runId,
  dryRun = false,
  log = console.log,
  onProgress = () => {},
  report = { pages: [] },
  // Cho test thay trình duyệt / hàm quét Facebook bằng bản giả.
  deps = { openBrowser, scanPage },
}) {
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
  const failed = [];
  const sent = new Set();
  /** Ngày nào server xác nhận "đã chốt" ở MỌI lần gửi (để dời mốc lastSentFinal của chế độ catchup). */
  const finalByDate = Object.fromEntries(allDates.map((d) => [d, true]));
  let postsCreated = 0;

  /**
   * Gửi số liệu của 1 Page NGAY sau khi quét xong Page đó (mỗi ngày KPI 1 lần gửi) -> bài đăng mới hiện ở module
   * Fanpage trong lúc bot còn quét các Page khác; lượt bị lỗi giữa chừng cũng không mất số liệu các Page đã xong.
   * Server ghi đè theo (Page, ngày) nên gửi riêng từng Page không ảnh hưởng Page khác.
   */
  async function sendPage(p, entries) {
    for (const { date: d, entry } of entries) {
      const payload = { date: d, pages: [entry], ...(runId ? { runId } : {}) };
      if (dryRun) {
        log(`  [dry-run] Ngày ${d}: ${JSON.stringify(payload)}`);
        continue;
      }
      onProgress(`Đang gửi số liệu "${p.name}" ngày ${d}`);
      const r = await api.ingest(payload);
      sent.add(d);
      if (!r.isFinal) finalByDate[d] = false;
      const pr = r.pages?.[0];
      const sync = pr?.sync;
      if (sync) postsCreated += sync.postsCreated || 0;
      log(
        `  => Đã gửi ngày ${d} (${r.isFinal ? 'đã chốt' : 'tạm tính'}): ${pr?.clips ?? entry.clips.length} clip` +
          (sync ? `, bài đăng Fanpage: +${sync.postsCreated} mới, ${sync.postsUpdated} cập nhật${sync.postsSkipped ? `, bỏ qua ${sync.postsSkipped} bài nhập tay` : ''}` : '') +
          (pr?.skippedOutsideWindow ? `, bỏ ${pr.skippedOutsideWindow} clip ngoài khung giờ` : ''),
      );
    }
  }

  const { page, close } = await deps.openBrowser();
  try {
    for (const [i, p] of pages.entries()) {
      log(`Quét "${p.name}"...`);
      onProgress(`Đang quét "${p.name}" (${i + 1}/${pages.length})`);
      const t0 = Date.now();
      let scanned;
      try {
        scanned = await deps.scanPage(page, p.url, from, to, {
          scrollRounds: 3 + Math.min(allDates.length, 7),
          log,
        });
      } catch (e) {
        const error = String(e.message).split('\n')[0];
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
        if (e instanceof NotLoggedInError) throw e;
        failed.push(p.name);
        log(`  ! Lỗi khi quét "${p.name}": ${error}`);
        continue;
      }
      const { clips, followers, diag } = scanned;
      const perDate = [];
      const entries = [];
      for (const d of allDates) {
        const { start, end } = kpiWindow(d, h);
        const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
        // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
        const isLatest = d === allDates[allDates.length - 1];
        entries.push({ date: d, entry: { fanpageId: p.id, ...(isLatest && followers != null ? { followers } : {}), clips: dayClips } });
        perDate.push({ date: d, clips: dayClips.length, views: dayClips.reduce((a, c) => a + (c.views || 0), 0) });
      }
      const diagText = describeDiag(diag);
      log(`  -> ${clips.length} clip trong khoảng cần quét (${perDate.map((x) => `${x.date}: ${x.clips}`).join(', ')}), follower: ${followers ?? 'không đọc được'}`);
      log(`     Chẩn đoán: ${diagText}`);
      if (!clips.length) log(`     (0 clip: ${zeroClipHint(diag)})`);
      const pageReport = {
        fanpageId: p.id,
        name: String(p.name).slice(0, 200),
        ok: true,
        clipsFound: clips.length,
        followers: followers ?? null,
        durationMs: Date.now() - t0,
        perDate,
        diag: diagText.slice(0, 500),
      };
      report.pages.push(pageReport);
      try {
        await sendPage(p, entries);
      } catch (e) {
        const error = `Quét xong nhưng gửi số liệu lỗi: ${String(e.message).split('\n')[0]}`;
        Object.assign(pageReport, { ok: false, error: error.slice(0, 500) });
        failed.push(p.name);
        log(`  ! ${error}`);
      }
    }
  } finally {
    await close();
  }

  // Chỉ chế độ catchup mới dời mốc "đã gửi tới ngày" (quét lại 1 ngày lẻ không làm mất ngày ở giữa); Page lỗi -> chưa dời.
  if (mode === 'catchup' && !dryRun && !failed.length) {
    const lastFinal = [...allDates].reverse().find((d) => sent.has(d) && finalByDate[d]);
    if (lastFinal) writeState({ lastSentFinal: lastFinal, lastRunAt: new Date().toISOString() });
  }
  const pagesOk = pages.length - failed.length;
  if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
  const message = dryRun
    ? `Quét thử (không gửi) ${allDates.join(', ')}: ${pagesOk}/${pages.length} Page OK`
    : `Đã gửi ${[...sent].join(', ') || '(không có)'}: ${pagesOk}/${pages.length} Page OK, ${postsCreated} bài đăng mới${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}`;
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
