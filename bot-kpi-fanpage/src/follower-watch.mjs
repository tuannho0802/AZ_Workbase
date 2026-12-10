// KIỂM TRA LẠI FOLLOWER lúc bot rảnh (v1.0.9): web trả các Page đáng ngờ (follower đột biến) hoặc chưa biết ngày tạo; bot mở
// từng Page đọc lại follower + tuổi Page rồi gửi web. Web quyết định giữ / gỡ cờ "Nghi ngờ".
import { readPageInfo } from './facebook.mjs';
import { NotLoggedInError } from './facebook.mjs';
import { openVerifiedBrowser, shareLinkCache } from './run.mjs';
import { pageUrlForScan } from './share-link.mjs';

/** Mỗi đợt tối đa bấy nhiêu Page (đợt ngắn, không chặn lệnh quét của người dùng lâu). */
export const WATCH_BATCH = 3;

const DEFAULT_DEPS = { open: openVerifiedBrowser, readPageInfo, pageUrl: pageUrlForScan };

/** Trả số Page đã kiểm tra xong. Lỗi 1 Page không làm hỏng các Page khác; phiên Facebook hỏng thì dừng cả đợt (ném lỗi). */
export async function runFollowerWatch({ api, items, delay, log = console.log, onSession = () => {}, onProgress = () => {}, shouldStop = () => false, deps: depsIn = {} }) {
  const deps = { ...DEFAULT_DEPS, ...depsIn };
  const list = items.slice(0, WATCH_BATCH);
  if (!list.length) return 0;
  const browser = await deps.open({ log, onSession });
  let done = 0;
  try {
    for (const [i, p] of list.entries()) {
      if (i > 0) await delay();
      if (shouldStop()) break;
      onProgress(`Kiểm tra follower + tuổi Page "${p.name}" (${i + 1}/${list.length})`);
      try {
        // Link chia sẻ (/share/...) -> đọc bằng link Page thật (v1.2.0), báo web sửa link.
        const { url } = await deps.pageUrl(browser.page, p, { api, log, cache: shareLinkCache });
        const info = await deps.readPageInfo(browser.page, url, { confirm: p.reason === 'flag' });
        // Gửi cả khi không đọc được: web ghi "đã kiểm tra" để không hỏi lại liên tục.
        const r = await api.sendFollowers({
          fanpageId: p.id,
          recheck: true,
          ...(info.followers != null ? { followers: info.followers } : {}),
          ...(info.createdDate ? { pageCreatedDate: info.createdDate } : {}),
        });
        done++;
        log(`Kiểm tra lại "${p.name}": follower ${info.followers ?? 'không đọc được'}, Page tạo ngày ${info.createdDate ?? 'không rõ'}${r?.flagged ? ' -> web giữ cờ NGHI NGỜ' : ''}.`);
      } catch (e) {
        if (e instanceof NotLoggedInError) throw e;
        log(`  ! Không kiểm tra được "${p.name}": ${String(e.message).split('\n')[0]}`);
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return done;
}
