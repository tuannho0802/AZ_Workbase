import { describe, expect, it } from 'vitest';
import { groupRuns, groupSummary, type RunGroup, type RunRow } from './run-groups';

const run = (id: string, at: string, over: Partial<RunRow> = {}): RunRow =>
  ({ id, source: 'manual', mode: 'newpages', startedAt: at, finishedAt: at, status: 'success', hasDetails: true, ...over }) as RunRow;

describe('groupRuns (gộp các lượt bù từng Page liền nhau)', () => {
  it('lượt bù Page liền nhau -> 1 nhóm; lượt khác / lệnh từ web / cách xa giữ riêng', () => {
    const rows = [
      run('a', '2026-12-08T07:09:00Z', { message: 'Giải mã giá vàng: chưa có reel' }),
      run('b', '2026-12-08T07:08:00Z', { message: 'Kim Phú Quý Gold: 0 clip' }),
      run('c', '2026-12-08T07:07:00Z', { message: 'THỊ TRƯỜNG VÀNG: lỗi - timeout', status: 'failed' }),
      run('web', '2026-12-08T07:02:00Z', { source: 'web' }),
      run('d', '2026-12-08T05:00:00Z'),
      run('m', '2026-12-08T02:00:00Z', { mode: 'catchup', source: 'schedule' }),
    ];
    const out = groupRuns(rows);
    expect(out.map((r) => r.id)).toEqual(['group:a', 'web', 'd', 'm']);
    const g = out[0] as RunGroup;
    expect(g).toMatchObject({ group: true, status: 'failed', failed: 1, startedAt: '2026-12-08T07:07:00Z' });
    expect(groupSummary(g)).toBe('3 Page: 1 OK, 1 chưa có reel, 1 lỗi - Giải mã giá vàng, Kim Phú Quý Gold, THỊ TRƯỜNG VÀNG');
  });

  it('lượt cũ (lời nhắn dài của bot) vẫn lấy được tên Page', () => {
    const g = groupRuns([
      run('a', '2026-12-08T07:09:00Z', { message: 'Đã gửi (không có): 0/1 Page OK, 0 bài đăng mới, bỏ qua (không thấy video, giữ số cũ): Giải mã giá vàng · Web: 1 Page chưa có reel nào.' }),
      run('b', '2026-12-08T07:08:00Z', { message: 'Đã gửi (không có): 0/1 Page OK, bỏ qua (không thấy video, giữ số cũ): Kim Phú Quý Gold' }),
    ])[0] as RunGroup;
    expect(groupSummary(g)).toMatch(/- Giải mã giá vàng, Kim Phú Quý Gold$/);
  });
});

import { filterRows, reliabilityText } from './kpi-format';

describe('Bộ lọc nhanh bảng báo cáo + độ tin cậy số liệu', () => {
  const r = (over: Record<string, unknown>) =>
    ({ fanpageId: 1, pageName: 'Giá Vàng A', ownerNames: ['Lan'], scanned: true, passed: false, exempt: null, ...over }) as never;
  const rows = [
    r({}),
    r({ fanpageId: 2, pageName: 'Kim B', passed: true, ownerNames: ['Minh'] }),
    r({ fanpageId: 3, pageName: 'C', scanned: false }),
    r({ fanpageId: 4, pageName: 'D', scanned: false, exempt: 'day_off' }),
  ];
  it('lọc theo trạng thái, người phụ trách, tên Page', () => {
    const ids = (xs: Array<{ fanpageId: number }>) => xs.map((x) => x.fanpageId);
    expect(ids(filterRows(rows, 'failed'))).toEqual([1]);
    expect(ids(filterRows(rows, 'passed'))).toEqual([2]);
    expect(ids(filterRows(rows, 'unscanned'))).toEqual([3]);
    expect(ids(filterRows(rows, 'exempt'))).toEqual([4]);
    expect(ids(filterRows(rows, 'all', 'Minh'))).toEqual([2]);
    expect(ids(filterRows(rows, 'all', undefined, 'vàng'))).toEqual([1]);
  });
  it('độ tin cậy', () => {
    expect(reliabilityText({ pages: 35, exemptPages: 2, finalPages: 30, provisionalPages: 3, unscannedPages: 2 })).toBe('Đã chốt 30/37 Page · 3 tạm tính · 2 chưa quét');
  });
});
