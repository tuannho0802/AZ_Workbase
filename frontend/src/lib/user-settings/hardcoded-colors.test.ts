/**
 * BÁNH CÓC Dark mode (PLAN_USER_SETTINGS_V2 GĐ 0): số màu ghi cứng làm hỏng chế độ Tối chỉ được GIẢM.
 * - Thêm code mới có `background: '#fafafa'` / `color: '#595959'` / `border: '1px solid #f0f0f0'`... -> test đỏ:
 *   dùng token antd (xem `theme-tokens.ts`) hoặc ghi chú `dark-ok: <lý do>` nếu cố ý.
 * - Sửa bớt (GĐ B từng đợt) -> test cũng đỏ để NHẮC hạ BASELINE xuống đúng số mới (không cho baseline "nới" ngầm).
 * Xem số liệu chi tiết: `node scripts/find-hardcoded-colors.mjs --files`.
 */
import { describe, expect, it } from 'vitest';
import { luminance, NON_UI_FILES, scanProject, scanSource } from '../../../scripts/find-hardcoded-colors.mjs';
import { HEX_TO_TOKEN, tokenForHex } from './theme-tokens';
import { themeText } from './themed-colors';

/** GĐ B đã đưa cả 3 nhóm về 0 (2026-12-03) - từ giờ màu mới trong style phải dùng themeBg/themeText/themeBorder hoặc token. */
const BASELINE = { lightBg: 0, darkText: 0, lightBorder: 0 };

describe('màu ghi cứng (Dark mode) - bánh cóc', () => {
  const { totals } = scanProject();

  it.each(Object.keys(BASELINE) as (keyof typeof BASELINE)[])('%s không tăng so với baseline', (k) => {
    expect(totals[k], `Có thêm màu ghi cứng (${k}). Dùng token antd - xem lib/user-settings/theme-tokens.ts`).toBeLessThanOrEqual(BASELINE[k]);
  });

  it.each(Object.keys(BASELINE) as (keyof typeof BASELINE)[])('%s đã giảm thì phải hạ baseline cho khớp', (k) => {
    expect(totals[k], `Đã sửa bớt màu ghi cứng (${k}) - hạ BASELINE.${k} xuống ${totals[k]}`).toBe(BASELINE[k]);
  });
});

describe('NON_UI_FILES', () => {
  it('chỉ bỏ qua file metadata (manifest) - không có file giao diện nào trong danh sách', () => {
    expect([...NON_UI_FILES]).toEqual(['app/manifest.ts']);
    expect(scanProject().files.some((f) => NON_UI_FILES.has(f.file))).toBe(false);
  });
});

describe('scanSource', () => {
  it('độ sáng: trắng 1, đen 0, màu trạng thái nằm giữa (không bị đếm)', () => {
    expect(luminance('#fff')).toBeCloseTo(1);
    expect(luminance('#000')).toBe(0);
    for (const c of ['#1677ff', '#52c41a', '#f5222d', '#fa8c16']) {
      expect(luminance(c)).toBeGreaterThan(0.13);
      expect(luminance(c)).toBeLessThan(0.6);
    }
    // Tím đậm #722ed1 tối ngang xám #595959 -> trên nền tối chỉ ~3:1 (dưới chuẩn 4.5:1) -> ĐÚNG là bị đếm.
    expect(luminance('#722ed1')).toBeLessThanOrEqual(0.13);
  });

  it('đếm đúng 3 nhóm, bỏ màu trạng thái và dòng dark-ok', () => {
    const src = [
      "<div style={{ background: '#fafafa', color: '#595959', border: '1px solid #f0f0f0' }} />",
      "<Tag style={{ color: '#52c41a', background: '#1677ff' }} />",
      "<img style={{ background: '#fff' }} /> {/* dark-ok: logo luôn nền trắng */}",
      "<p style={{ backgroundColor: `#e6f4ff`, borderBottom: '2px dashed #d9d9d9' }} />",
      "<b style={{ background: done ? '#f6ffed' : '#fff', color: x ? '#262626' : '#1677ff' }} />",
      "<i style={{ background: themeBg('#fafafa'), border: `1px solid ${themeBorder('#f0f0f0')}`, color: 'var(--a, #000)' }} />",
      "<u style={{ background: 'linear-gradient(135deg, #f0f7ff 0%, #fafcff 100%)' }} />",
      "<s style={{ background: 'rgba(255, 255, 255, 0.85)', backgroundColor: 'rgba(255,255,255,0.2)' }} />",
    ].join('\n');
    // dòng 5: ternary -> 2 nền + 1 chữ; dòng 6: đã qua themeBg/themeBorder/var() -> 0;
    // dòng 7: gradient có dấu phẩy vẫn đọc trọn -> 2 nền; dòng 8: trắng 85% -> 1 nền (trắng 20% không tính)
    expect(scanSource(src)).toEqual({ lightBg: 7, darkText: 2, lightBorder: 2 });
  });
});

describe('theme-tokens', () => {
  it('mọi khoá là mã hex chữ thường hợp lệ, hoặc chữ đen bán trong suốt rgba(0,0,0,a) viết liền', () => {
    for (const k of Object.keys(HEX_TO_TOKEN)) expect(k).toMatch(/^(#[0-9a-f]{3}([0-9a-f]{3})?|rgba\(0,0,0,0\.\d+\))$/);
  });
  it('chữ đen bán trong suốt -> token chữ (không phân biệt khoảng trắng); themeText đổi sang biến theo theme', () => {
    expect(tokenForHex('rgba(0, 0, 0, 0.45)')).toBe('colorTextTertiary');
    expect(tokenForHex('rgba(0,0,0,0.88)')).toBe('colorText');
    expect(themeText('rgba(0,0,0,0.65)')).toBe('var(--az-c-text-secondary, rgba(0,0,0,0.65))');
  });
  it('script quét bắt chữ đen bán trong suốt chưa qua themeText', () => {
    expect(scanSource("<span style={{ color: 'rgba(0,0,0,0.45)' }}>")).toMatchObject({ darkText: 1 });
    expect(scanSource("<span style={{ color: themeText('rgba(0,0,0,0.45)') }}>")).toMatchObject({ darkText: 0 });
    expect(scanSource("<span style={{ color: 'rgba(0,0,0,0.1)' }}>")).toMatchObject({ darkText: 0 });
  });
  it('tra không phân biệt hoa thường', () => {
    expect(tokenForHex('#FAFAFA')).toBe('colorFillQuaternary');
    expect(tokenForHex('#123456')).toBeUndefined();
  });
});
