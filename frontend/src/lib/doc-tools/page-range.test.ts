import { describe, expect, it } from 'vitest';
import { parsePageRange } from './page-range';

const pages = (s: string, n = 10) => {
  const r = parsePageRange(s, n);
  return r.ok ? r.pages.map((p) => p + 1) : r.error;
};

describe('parsePageRange', () => {
  it('trống / tất cả', () => {
    expect(pages('', 3)).toEqual([1, 2, 3]);
    expect(pages('tất cả', 2)).toEqual([1, 2]);
  });
  it('khoảng, lẻ, khoảng mở, đảo chiều, gộp trùng, giữ thứ tự gõ', () => {
    expect(pages('1-3, 5, 8-')).toEqual([1, 2, 3, 5, 8, 9, 10]);
    expect(pages('-2')).toEqual([1, 2]);
    expect(pages('3,1,2,1')).toEqual([3, 1, 2]);
    expect(pages('5-3')).toEqual([5, 4, 3]);
    expect(pages(' 2 – 4 ; 6')).toEqual([2, 3, 4, 6]);
  });
  it('chẵn / lẻ', () => {
    expect(pages('chẵn', 5)).toEqual([2, 4]);
    expect(pages('le', 5)).toEqual([1, 3, 5]);
  });
  it('báo lỗi tiếng Việt', () => {
    expect(pages('0')).toMatch(/bắt đầu từ 1/);
    expect(pages('11')).toMatch(/chỉ có 10 trang/);
    expect(pages('2-20')).toMatch(/chỉ có 10 trang/);
    expect(pages('abc')).toMatch(/Không hiểu "abc"/);
    expect(pages(',,')).toMatch(/Chưa chọn trang/);
    expect(parsePageRange('1', 0)).toEqual({ ok: false, error: 'File không có trang nào.' });
  });
});
