/**
 * Đọc chuỗi khoảng trang người dùng gõ ("1-3, 5, 8-", "chẵn", "lẻ", "tất cả") thành danh sách chỉ số trang (bắt đầu từ 0).
 * Trang lặp lại bị gộp, giữ thứ tự xuất hiện đầu tiên (người dùng có thể gõ "3,1,2" để đảo thứ tự khi trích trang).
 */
export type PageRangeResult = { ok: true; pages: number[] } | { ok: false; error: string };

export function parsePageRange(input: string, pageCount: number): PageRangeResult {
  const raw = input.trim().toLowerCase();
  if (pageCount <= 0) return { ok: false, error: 'File không có trang nào.' };
  if (!raw || raw === 'tất cả' || raw === 'tat ca' || raw === 'all' || raw === '*') {
    return { ok: true, pages: Array.from({ length: pageCount }, (_, i) => i) };
  }
  if (raw === 'chẵn' || raw === 'chan' || raw === 'even') {
    return { ok: true, pages: Array.from({ length: pageCount }, (_, i) => i).filter((i) => (i + 1) % 2 === 0) };
  }
  if (raw === 'lẻ' || raw === 'le' || raw === 'odd') {
    return { ok: true, pages: Array.from({ length: pageCount }, (_, i) => i).filter((i) => (i + 1) % 2 === 1) };
  }
  const seen = new Set<number>();
  const pages: number[] = [];
  const add = (p: number) => {
    if (!seen.has(p)) {
      seen.add(p);
      pages.push(p - 1);
    }
  };
  for (const partRaw of raw.split(/[,;]+/)) {
    const part = partRaw.replace(/\s+/g, '');
    if (!part) continue;
    const m = /^(\d*)[-–](\d*)$/.exec(part);
    if (m) {
      const from = m[1] ? Number(m[1]) : 1;
      const to = m[2] ? Number(m[2]) : pageCount;
      if (from < 1 || to < 1) return { ok: false, error: `"${partRaw.trim()}": số trang bắt đầu từ 1.` };
      if (from > pageCount || to > pageCount) return { ok: false, error: `"${partRaw.trim()}": file chỉ có ${pageCount} trang.` };
      if (from <= to) for (let p = from; p <= to; p++) add(p);
      else for (let p = from; p >= to; p--) add(p);
      continue;
    }
    if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p < 1) return { ok: false, error: `"${part}": số trang bắt đầu từ 1.` };
      if (p > pageCount) return { ok: false, error: `"${part}": file chỉ có ${pageCount} trang.` };
      add(p);
      continue;
    }
    return { ok: false, error: `Không hiểu "${partRaw.trim()}". Gõ dạng 1-3, 5, 8- (8- nghĩa là từ trang 8 tới hết).` };
  }
  if (pages.length === 0) return { ok: false, error: 'Chưa chọn trang nào.' };
  return { ok: true, pages };
}
