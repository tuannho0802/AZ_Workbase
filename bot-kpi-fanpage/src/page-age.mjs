// NGÀY TẠO PAGE đọc từ mục "Minh bạch Trang" của Facebook (phần thuần, test: page-age.test.mjs).
// Trang hiện 2 dòng liền nhau: "4 tháng 12" / "Ngày tạo" (hoặc "4 December" / "Creation date"). Năm hiện tại thì Facebook bỏ năm.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LABEL_RE = /^(creation date|date created|ngày tạo)$/i;
const VN_OFFSET_MS = 7 * 3600 * 1000;

/** "4 tháng 12, 2025" / "4 December" / "December 4, 2025" -> 'YYYY-MM-DD' (không nhận ra -> null). */
export function parseFbDate(text, now = new Date()) {
  const t = String(text ?? '').replace(/ /g, ' ').trim().toLowerCase();
  const month = (w) => MONTHS.indexOf(w.slice(0, 3)) + 1;
  let m;
  let d;
  let mo;
  let y;
  if ((m = t.match(/^(?:ngày )?(\d{1,2}) tháng (\d{1,2})(?:,? (?:năm )?(\d{4}))?$/))) [d, mo, y] = [m[1], m[2], m[3]];
  else if ((m = t.match(/^(\d{1,2}) ([a-z]{3,9})\.?(?:,? (\d{4}))?$/))) [d, mo, y] = [m[1], month(m[2]), m[3]];
  else if ((m = t.match(/^([a-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?$/))) [d, mo, y] = [m[2], month(m[1]), m[3]];
  else return null;
  const today = new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
  const ymd = (year) => `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let out = ymd(y ?? today.slice(0, 4));
  if (!y && out > today) out = ymd(Number(today.slice(0, 4)) - 1);
  const check = new Date(`${out}T00:00:00Z`);
  return !Number.isNaN(check.getTime()) && check.toISOString().slice(0, 10) === out && out <= today ? out : null;
}

/** Ngày tạo Page trong chữ của trang "Minh bạch Trang" (null = không thấy). */
export function createdDateIn(text, now = new Date()) {
  const lines = String(text ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  for (const [i, l] of lines.entries()) {
    if (!LABEL_RE.test(l)) continue;
    const v = parseFbDate(lines[i - 1], now) ?? parseFbDate(lines[i + 1], now);
    if (v) return v;
  }
  return null;
}
