/** STATS-SYNC-01 - kỳ của Modal thẻ thống kê ở /customers. */
import { BadRequestException } from '@nestjs/common';
import { parseStatsWindow } from './stats-window.util';

describe('parseStatsWindow', () => {
  it('thiếu cả 2 -> undefined (hành vi cũ)', () => {
    expect(parseStatsWindow()).toBeUndefined();
    expect(parseStatsWindow('', '')).toBeUndefined();
  });

  it('tháng đủ ngày 1 -> ngày cuối tháng', () => {
    expect(parseStatsWindow('2026-12-01', '2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(parseStatsWindow('2026-02-01', '2026-02-28')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('thiếu 1 đầu / sai định dạng / ngày không tồn tại / ngược / quá 1 năm -> 400', () => {
    for (const [f, t] of [
      ['2026-12-01', undefined],
      ['12/01/2026', '2026-12-31'],
      ['2026-02-30', '2026-03-01'],
      ['2026-12-31', '2026-12-01'],
      ['2025-01-01', '2026-12-31'],
      ["2026-12-01' OR 1=1", '2026-12-31'],
    ]) {
      expect(() => parseStatsWindow(f as string, t as string)).toThrow(BadRequestException);
    }
  });
});
