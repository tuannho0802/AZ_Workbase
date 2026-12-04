import { activeQuietWindow, catchupDueWindow, isValidTimezone, lastEndedQuietWindow, localParts, zonedToUtc, type QuietConfig } from './push-quiet';

const VN = 'Asia/Ho_Chi_Minh';
/** Giờ VN -> ms. */
const vn = (iso: string) => Date.parse(`${iso}+07:00`);
const cfg = (o: Partial<QuietConfig> = {}): QuietConfig => ({ quietEnabled: true, quietStart: '22:00', quietEnd: '07:00', quietDays: null, timezone: VN, ...o });

describe('push-quiet', () => {
  it('zonedToUtc / localParts', () => {
    expect(zonedToUtc(2026, 12, 4, 22, 0, VN)).toBe(vn('2026-12-04T22:00:00'));
    expect(localParts(vn('2026-12-04T22:30:00'), VN)).toEqual(expect.objectContaining({ y: 2026, m: 12, d: 4, hh: 22, mm: 30 }));
    // Múi giờ có giờ mùa hè: New York 2026-07-01 09:00 = 13:00Z
    expect(zonedToUtc(2026, 7, 1, 9, 0, 'America/New_York')).toBe(Date.parse('2026-07-01T13:00:00Z'));
    expect(zonedToUtc(2026, 12, 1, 9, 0, 'America/New_York')).toBe(Date.parse('2026-12-01T14:00:00Z'));
  });

  it('isValidTimezone', () => {
    expect(isValidTimezone(VN)).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });

  it('khoảng qua nửa đêm 22:00-07:00', () => {
    expect(activeQuietWindow(cfg(), vn('2026-12-04T21:59:00'))).toBeNull();
    expect(activeQuietWindow(cfg(), vn('2026-12-04T22:00:00'))).toEqual({ start: vn('2026-12-04T22:00:00'), end: vn('2026-12-05T07:00:00') });
    expect(activeQuietWindow(cfg(), vn('2026-12-05T03:00:00'))).toEqual({ start: vn('2026-12-04T22:00:00'), end: vn('2026-12-05T07:00:00') });
    expect(activeQuietWindow(cfg(), vn('2026-12-05T07:00:00'))).toBeNull();
  });

  it('khoảng trong ngày 12:00-13:30', () => {
    const c = cfg({ quietStart: '12:00', quietEnd: '13:30' });
    expect(activeQuietWindow(c, vn('2026-12-04T12:45:00'))).not.toBeNull();
    expect(activeQuietWindow(c, vn('2026-12-04T13:30:00'))).toBeNull();
    expect(activeQuietWindow(c, vn('2026-12-04T11:00:00'))).toBeNull();
  });

  it('theo thứ: chọn T2-T6 -> tối T6 sang sáng T7 vẫn yên lặng, tối T7 thì không', () => {
    const c = cfg({ quietDays: [1, 2, 3, 4, 5] });
    // 2026-12-04 là Thứ Sáu
    expect(activeQuietWindow(c, vn('2026-12-05T06:00:00'))).not.toBeNull();
    expect(activeQuietWindow(c, vn('2026-12-05T23:00:00'))).toBeNull(); // tối T7
    expect(activeQuietWindow(c, vn('2026-12-06T23:00:00'))).toBeNull(); // tối CN
    expect(activeQuietWindow(c, vn('2026-12-07T23:00:00'))).not.toBeNull(); // tối T2
  });

  it('tắt / giờ bằng nhau / giờ sai -> không bao giờ yên lặng', () => {
    expect(activeQuietWindow(cfg({ quietEnabled: false }), vn('2026-12-04T23:00:00'))).toBeNull();
    expect(activeQuietWindow(cfg({ quietEnd: '22:00' }), vn('2026-12-04T23:00:00'))).toBeNull();
    expect(activeQuietWindow(cfg({ quietStart: '25:00' }), vn('2026-12-04T23:00:00'))).toBeNull();
  });

  it('múi giờ của người dùng (Tokyo = VN + 2h)', () => {
    const c = cfg({ timezone: 'Asia/Tokyo' });
    // 22:30 Tokyo = 20:30 VN
    expect(activeQuietWindow(c, vn('2026-12-04T20:30:00'))).not.toBeNull();
    expect(activeQuietWindow(c, vn('2026-12-04T19:30:00'))).toBeNull();
  });

  it('lastEndedQuietWindow + catchupDueWindow (idempotent, quá 12h thì thôi)', () => {
    const now = vn('2026-12-05T07:20:00');
    const w = { start: vn('2026-12-04T22:00:00'), end: vn('2026-12-05T07:00:00') };
    expect(lastEndedQuietWindow(cfg(), now)).toEqual(w);
    expect(catchupDueWindow({ ...cfg(), lastCatchupAt: null }, now)).toEqual(w);
    expect(catchupDueWindow({ ...cfg(), lastCatchupAt: new Date(vn('2026-12-04T08:00:00')) }, now)).toEqual(w);
    expect(catchupDueWindow({ ...cfg(), lastCatchupAt: new Date(vn('2026-12-05T07:05:00')) }, now)).toBeNull();
    expect(catchupDueWindow({ ...cfg(), lastCatchupAt: null }, vn('2026-12-05T20:00:00'))).toBeNull();
    // đang trong giờ yên lặng đêm sau -> khoảng đã xong gần nhất là đêm trước
    expect(lastEndedQuietWindow(cfg(), vn('2026-12-05T23:00:00'))).toEqual(w);
  });
});
