// XÁC MINH CỜ "NGHI NGỜ" (v1.1.0): web nghi follower của Page (đột biến / Page quá mới mà follower cao) và người quản lý bấm
// "Xác minh & quét đè" -> bot quét lại Page rồi đọc follower ở trang Giới thiệu 2 LẦN (tải lại trang, 2 lần phải ra cùng số).
// Số đã xác minh gửi web kèm `verify: true` -> web ghi đè số liệu, gỡ cờ. Đọc không ổn định -> thử thêm, vẫn không được thì
// KHÔNG gửi số nào (web giữ nguyên cờ, không ghi bừa).

/** Số lần thử đọc ổn định (mỗi lần = đọc + tải lại + đọc lại). */
export const VERIFY_ATTEMPTS = 2;

/** { followers, createdDate } đã xác minh; followers = null nếu không đọc ổn định. Lỗi (kể cả đăng xuất) ném ra cho người gọi quyết định. */
export async function readVerifiedInfo(readPageInfo, page, url, { attempts = VERIFY_ATTEMPTS, log = () => {} } = {}) {
  let createdDate = null;
  for (let i = 1; i <= attempts; i++) {
    const info = await readPageInfo(page, url, { confirm: true });
    createdDate = info.createdDate ?? createdDate;
    if (info.followers != null) return { followers: info.followers, createdDate };
    if (i < attempts) log('  ... 2 lần đọc follower không giống nhau, thử lại.');
  }
  return { followers: null, createdDate };
}

/**
 * Gửi số đã xác minh lên web. Trả { ok, result, note } - `ok` = web đã ghi đè (bot dùng số này cho các bước sau);
 * lỗi / web bản cũ không hiểu `verify` -> ok = false (bot quét như thường, không mất lượt).
 */
export async function sendVerified(api, { fanpageId, followers, createdDate }) {
  try {
    const r = await api.sendFollowers({
      fanpageId,
      recheck: true,
      verify: true,
      ...(followers != null ? { followers } : {}),
      ...(createdDate ? { pageCreatedDate: createdDate } : {}),
    });
    if (followers == null) return { ok: false, result: r, note: 'không đọc được follower 2 lần giống nhau - web giữ nguyên cờ Nghi ngờ, thử lại sau' };
    if (!r?.verified) return { ok: false, result: r, note: 'web chưa xác nhận (backend bản cũ?) - số liệu quét như thường' };
    return {
      ok: true,
      result: r,
      note: `web đã ghi đè số liệu${r.cleared ? ', gỡ cờ Nghi ngờ' : ''}${r.corrected ? `, sửa ${r.corrected} mốc` : ''}`,
    };
  } catch (e) {
    return { ok: false, result: null, note: `không gửi được xác minh: ${String(e.message).split('\n')[0]} (cần cập nhật backend?)` };
  }
}
