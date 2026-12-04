import { describe, expect, it } from 'vitest';
import {
  buildImportPayload,
  buildSettingsExport,
  changedSections,
  countUnavailableSidebarKeys,
  encodeSettingsCode,
  exportFileName,
  parseSettingsExport,
  type SettingsData,
} from './settings-export';

const CUR: SettingsData = {
  themeMode: 'dark',
  primaryColor: '#722ed1',
  fontFamily: 'inter',
  fontSize: 16,
  density: 'compact',
  sidebarTheme: 'primary',
  sidebarConfig: { v: 2, order: [], groupsEnabled: true, groups: null, favorites: ['customers', 'phan-quyen'], hidden: ['storage-img'] },
};
const NOW = new Date('2026-12-04T03:00:00Z');

describe('Xuất cài đặt (GĐ F #11)', () => {
  it('file JSON đúng khung app/type/v/data', () => {
    const f = buildSettingsExport(CUR, { now: NOW });
    expect(f).toMatchObject({ app: 'azworkbase', type: 'ui-settings', v: 2, exportedAt: '2026-12-04T03:00:00.000Z', data: CUR });
    expect(f.customFontName).toBeUndefined();
  });
  it('font tự upload không mang theo được -> default + customFontName', () => {
    const f = buildSettingsExport({ ...CUR, fontFamily: 'custom:5' }, { customFonts: [{ id: 5, name: 'Font Riêng' }] });
    expect(f.data.fontFamily).toBe('default');
    expect(f.customFontName).toBe('Font Riêng');
  });
  it('font dùng chung của công ty được giữ nguyên', () => {
    expect(buildSettingsExport({ ...CUR, fontFamily: 'shared:3' }).data.fontFamily).toBe('shared:3');
  });
  it('tên file không dấu + ngày', () => {
    expect(exportFileName('Lê Hoàng Tuấn Đạt', new Date(2026, 11, 4))).toBe('azworkbase-giao-dien-le-hoang-tuan-dat-20261204.json');
    expect(exportFileName(null, new Date(2026, 0, 9))).toBe('azworkbase-giao-dien-tai-khoan-20260109.json');
  });
});

describe('Nhập cài đặt', () => {
  it('xuất rồi nhập lại (cả file JSON lẫn mã base64 có tiếng Việt) -> giống hệt, không có phần nào thay đổi', () => {
    const f = buildSettingsExport(CUR, { now: NOW });
    for (const text of [JSON.stringify(f, null, 2), encodeSettingsCode({ ...f, customFontName: 'Font có dấu ặ' })]) {
      const r = parseSettingsExport(text);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.data).toEqual(CUR);
      expect(r.warnings).toEqual([]);
      expect(changedSections(CUR, r.data)).toEqual([]);
    }
    const r2 = parseSettingsExport(encodeSettingsCode({ ...f, customFontName: 'Font có dấu ặ' }));
    expect(r2.ok && r2.customFontName).toBe('Font có dấu ặ');
  });
  it('file hỏng / sai app / sai type / v cao hơn / thiếu data -> lỗi rõ ràng', () => {
    const base = buildSettingsExport(CUR);
    const err = (x: unknown) => {
      const r = parseSettingsExport(typeof x === 'string' ? x : JSON.stringify(x));
      return r.ok ? null : r.error;
    };
    expect(err('')).toMatch(/Chưa có/);
    expect(err('{hỏng')).toMatch(/không đọc được/);
    expect(err('%%%không-phải-base64')).toMatch(/không đọc được/);
    expect(err({ ...base, app: 'khac' })).toMatch(/không phải file cài đặt/);
    expect(err({ ...base, type: 'customers' })).toMatch(/không phải file cài đặt/);
    expect(err({ ...base, v: 3 })).toMatch(/bản mới hơn \(v3\)/);
    expect(err({ ...base, v: 'x' })).toMatch(/phiên bản/);
    expect(err({ ...base, data: [] })).toMatch(/dữ liệu/);
    expect(err({ ...base, data: { lung: 'tung' } })).toMatch(/không có mục nào/);
  });
  it('trường sai kiểu bị bỏ (kèm cảnh báo), trường đúng vẫn nhận; font tự upload -> default', () => {
    const r = parseSettingsExport(
      JSON.stringify({ app: 'azworkbase', type: 'ui-settings', v: 1, data: { themeMode: 'neon', primaryColor: '#ABCDEF', fontSize: 17, density: 'compact', fontFamily: 'custom:9', sidebarConfig: 'x' } }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toEqual({ primaryColor: '#abcdef', density: 'compact', fontFamily: 'default' });
    expect(r.warnings).toHaveLength(3);
  });
  it('chọn từng phần: payload chỉ gồm phần được chọn', () => {
    const inc: Partial<SettingsData> = { themeMode: 'light', fontSize: 13, sidebarTheme: 'light', sidebarConfig: null };
    expect(changedSections(CUR, inc)).toEqual(['appearance', 'display', 'sidebar']);
    expect(buildImportPayload(inc, ['sidebar'])).toEqual({ sidebarTheme: 'light', sidebarConfig: null });
    expect(buildImportPayload(inc, ['appearance', 'font'])).toEqual({ themeMode: 'light' });
  });
  it('cấu hình Sidebar v1 tương đương v2 rỗng -> không tính là thay đổi', () => {
    const cur = { ...CUR, sidebarConfig: { order: ['a'], groupsEnabled: false, groups: null } };
    expect(changedSections(cur, { sidebarConfig: { v: 2, order: ['a'], groupsEnabled: false, groups: null, hidden: [], favorites: [] } })).toEqual([]);
  });
  it('nhập chéo Admin -> Employee: đếm mục Sidebar không có quyền', () => {
    expect(countUnavailableSidebarKeys(CUR.sidebarConfig, ['customers', 'storage-img'])).toBe(1); // phan-quyen
    expect(countUnavailableSidebarKeys(null, [])).toBe(0);
  });
});
