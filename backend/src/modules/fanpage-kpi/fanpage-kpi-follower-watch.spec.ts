import { emptyWatch, flagFromHistory, nextWatch, pageAgeDays, recheckReason, WatchRow } from './fanpage-kpi-follower-watch';
import { emptyBotState, queueScan, supportsPageScan } from './fanpage-kpi-bot-state';

const now = new Date('2026-12-08T11:00:00Z');
const w = (p: Partial<WatchRow> = {}): WatchRow => ({ ...emptyWatch(7), ...p });
const read = (reading: number, prev: number | null, x: { reverted?: boolean; accepted?: boolean } = {}) => ({ reading, prev, reverted: false, accepted: true, ...x });

describe('Cờ nghi ngờ follower', () => {
  it('0 -> 1.600 -> treo cờ; kiểm tra lại ra 0 -> gỡ; ra 1.600 -> xác nhận nhưng VẪN treo', () => {
    const f = nextWatch(w(), read(1600, 0, { accepted: false }), now);
    expect(f).toMatchObject({ flag: 'spike', flagFrom: 0, flagTo: 1600, confirmedAt: null });
    expect(nextWatch(f, read(0, 0), now).flag).toBeNull();
    expect(nextWatch(f, read(1620, 0), now)).toMatchObject({ flag: 'spike', confirmedAt: now });
    expect(nextWatch(f, read(1620, 1600), now).flag).toBe('spike');
  });

  it('tăng bình thường / quay về mức cũ / đã bỏ cờ số tương tự -> không treo', () => {
    expect(nextWatch(w(), read(120, 100), now).flag).toBeNull();
    expect(nextWatch(w(), read(0, 1600, { reverted: true }), now).flag).toBeNull();
    expect(nextWatch(w({ dismissedFollowers: 1600 }), read(1650, 0), now).flag).toBeNull();
    expect(nextWatch(w({ dismissedFollowers: 1600 }), read(9000, 1600), now).flag).toBe('spike');
  });

  it('Page mới tạo mà follower cao -> treo cờ young; Page cũ thì không', () => {
    expect(nextWatch(w({ pageCreatedDate: '2026-12-04' }), read(1600, null), now)).toMatchObject({ flag: 'young', flagTo: 1600 });
    expect(nextWatch(w({ pageCreatedDate: '2025-01-01' }), read(1600, null), now).flag).toBeNull();
    expect(pageAgeDays('2026-12-04', now)).toBe(4);
  });

  it('cú nhảy đã lỡ ghi trước khi có cờ', () => {
    expect(flagFromHistory(w(), [1600, 0], now)).toMatchObject({ flag: 'spike', flagFrom: 0, flagTo: 1600 });
    expect(flagFromHistory(w(), [0, 1600, 0], now).flag).toBeNull();
    expect(flagFromHistory(w(), [], now).flag).toBeNull();
  });

  it('khi nào bot cần kiểm tra lại', () => {
    const ago = (h: number) => new Date(now.getTime() - h * 3600_000);
    expect(recheckReason(w({ flag: 'spike', checkedAt: null }), now)).toBe('flag');
    expect(recheckReason(w({ flag: 'spike', checkedAt: ago(2) }), now)).toBeNull();
    expect(recheckReason(w({ flag: 'spike', checkedAt: ago(7), confirmedAt: ago(7) }), now)).toBeNull();
    expect(recheckReason(w(), now)).toBe('age');
    expect(recheckReason(w({ checkedAt: ago(24) }), now)).toBeNull();
    expect(recheckReason(w({ pageCreatedDate: '2026-12-04' }), now)).toBeNull();
  });
});

describe('Quét riêng 1 Page từ web', () => {
  const input = { mode: 'page' as const, fanpageId: 7, pageName: 'Thị Trường Vàng', requestedBy: null };
  it('bot cũ -> từ chối (tránh quét nhầm tất cả); bot 1.0.9 -> nhận kèm Page', () => {
    expect(supportsPageScan('1.0.8')).toBe(false);
    expect(supportsPageScan(undefined)).toBe(false);
    expect(['1.0.9', '1.0.10', '1.1.0', '2.0.0'].every(supportsPageScan)).toBe(true);
    const s = emptyBotState();
    s.heartbeat = { at: now.toISOString(), status: 'idle', version: '1.0.8' };
    expect(() => queueScan(s, input, now)).toThrow(/1\.0\.9/);
    s.heartbeat.version = '1.0.9';
    expect(queueScan(s, input, now)[0]).toMatchObject({ mode: 'page', fanpageId: 7, pageName: 'Thị Trường Vàng' });
  });
});
