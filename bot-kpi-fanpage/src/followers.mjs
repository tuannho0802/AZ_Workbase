// Chọn đúng số follower CỦA PAGE đang quét (phần thuần, có test: followers.test.mjs).
// Sự cố 08/12/2026: bot lấy dòng chữ "... người theo dõi" ĐẦU TIÊN trên cả trang (thông báo, Page gợi ý...) nên Page 0
// follower bị ghi 1.600. Nay chỉ nhận số ở link "người theo dõi" trỏ về đúng Page, hoặc ở phần đầu Page. Không chắc -> null.
import { parseCount } from './kpi-time.mjs';

const FOLLOWER_RE = /([\d.,]+\s*(?:K|N|Tr|M|triệu|nghìn)?)\s*(?:người theo dõi|followers?(?!\p{L}))/iu;

/** Số follower trong 1 dòng chữ ("1,6K người theo dõi • 2 đang theo dõi" -> 1600). Không có -> null. */
export function followerCountIn(text) {
  const m = String(text ?? '').replace(/ /g, ' ').match(FOLLOWER_RE);
  return m && /\d/.test(m[1]) ? parseCount(m[1]) : null;
}

/** Danh tính Page trong link Facebook: id số, hoặc tên rút gọn (chữ thường). Không nhận ra -> null. */
export function pageKeyOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)facebook\.com$/i.test(u.hostname)) return null;
  const seg = u.pathname.split('/').filter(Boolean);
  if (seg[0] === 'profile.php') return u.searchParams.get('id');
  if (seg[0] === 'people') return seg[2] ?? null;
  return seg[0] ? seg[0].toLowerCase() : null;
}

const isFollowersLink = (url) => {
  try {
    const u = new URL(url);
    return u.searchParams.get('sk') === 'followers' || /\/followers\/?$/.test(u.pathname);
  } catch {
    return false;
  }
};

/** Các số khác nhau -> không biết số nào đúng -> null. */
const onlyOne = (nums) => {
  const set = new Set(nums.filter((n) => n != null));
  return set.size === 1 ? [...set][0] : null;
};

/**
 * @param c.links  [{ href, text }] mọi link trên trang có chữ follower
 * @param c.header chữ follower trong phần đầu Page (quanh tên Page, trong vùng nội dung chính)
 * @param pageUrls link Page trên web + địa chỉ trình duyệt đang mở (Facebook có thể đổi id <-> tên rút gọn)
 */
export function pickFollowers({ links = [], header = [] } = {}, pageUrls = []) {
  const keys = new Set(pageUrls.map(pageKeyOf).filter(Boolean));
  const own = links.filter((l) => isFollowersLink(l.href) && keys.has(pageKeyOf(l.href))).map((l) => followerCountIn(l.text));
  if (own.some((n) => n != null)) return onlyOne(own);
  return onlyOne(header.map(followerCountIn));
}
