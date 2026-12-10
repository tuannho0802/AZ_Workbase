import {
  assertDateRange,
  assertDateStarted,
  assertFacebookPages,
  assertUniquePages,
  BotInputError,
  isFacebookFanpage,
} from './fanpage-kpi-bot-guards';

describe('Kiểm tra dữ liệu bot gửi lên', () => {
  it('Page Facebook: theo nền tảng hoặc link (cả link chia sẻ fb.me / share)', () => {
    expect(isFacebookFanpage({ platformName: 'Facebook', url: 'x' })).toBe(true);
    expect(isFacebookFanpage({ url: 'https://www.facebook.com/share/14vxauHXcuS/' })).toBe(true);
    expect(isFacebookFanpage({ url: 'https://fb.me/abc' })).toBe(true);
    expect(isFacebookFanpage({ url: 'https://m.fb.com/abc' })).toBe(true);
    expect(isFacebookFanpage({ platformName: 'TikTok', url: 'https://www.tiktok.com/@daututhongminh' })).toBe(false);
    expect(isFacebookFanpage({ platformName: 'Zalo', url: 'https://zalo.me/g/traderviet' })).toBe(false);
    expect(isFacebookFanpage({})).toBe(false);
  });

  it('từ chối Page không phải Facebook, nêu tên + id', () => {
    expect(() => assertFacebookPages([{ id: 1, url: 'https://www.facebook.com/a' }])).not.toThrow();
    expect(() =>
      assertFacebookPages([
        { id: 1, url: 'https://www.facebook.com/a' },
        { id: 3, name: 'Đầu Tư Thông Minh', platformName: 'TikTok', url: 'https://www.tiktok.com/@x' },
      ]),
    ).toThrow(/Đầu Tư Thông Minh \(id 3\)/);
  });

  it('từ chối 1 Page gửi 2 lần trong 1 payload', () => {
    expect(() => assertUniquePages([{ fanpageId: 1 }, { fanpageId: 2 }])).not.toThrow();
    expect(() => assertUniquePages([{ fanpageId: 1 }, { fanpageId: 2 }, { fanpageId: 1 }])).toThrow(BotInputError);
    expect(() => assertUniquePages([{ fanpageId: 1 }, { fanpageId: 1 }])).toThrow(/Page id 1 gửi 2 lần/);
    expect(() => assertUniquePages([])).not.toThrow();
  });

  it('ngày KPI chưa bắt đầu: trước 9:00 (giờ VN) của ngày đó', () => {
    // 10/12/2026 08:59 VN = 01:59 UTC: ngày 10/12 chưa bắt đầu, ngày 09/12 đã bắt đầu.
    const now = new Date('2026-12-10T01:59:00Z');
    expect(() => assertDateStarted('2026-12-09', now)).not.toThrow();
    expect(() => assertDateStarted('2026-12-10', now)).toThrow(/2026-12-10 chưa bắt đầu/);
    expect(() => assertDateStarted('2026-12-10', new Date('2026-12-10T02:00:00Z'))).not.toThrow();
    expect(() => assertDateStarted('2030-01-01', now)).toThrow(BotInputError);
  });

  it('coverage: from sau to -> lỗi; thiếu 1 đầu -> bỏ qua', () => {
    expect(() => assertDateRange('2026-12-01', '2026-12-09')).not.toThrow();
    expect(() => assertDateRange('2026-12-09', '2026-12-09')).not.toThrow();
    expect(() => assertDateRange('2026-12-09')).not.toThrow();
    expect(() => assertDateRange('2026-12-09', '2026-12-01')).toThrow(/từ 2026-12-09 sau 2026-12-01/);
  });
});
