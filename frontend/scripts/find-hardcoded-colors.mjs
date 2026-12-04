#!/usr/bin/env node
/**
 * Đếm màu HEX ghi cứng trong style của các trang/thành phần (PLAN_USER_SETTINGS_V2 - GĐ 0, phục vụ GĐ B "Dark mode").
 * Màu ghi cứng không đổi theo theme -> ở chế độ Tối thành mảng trắng / chữ tối khó đọc / viền chói.
 *
 * 3 nhóm CẦN XỬ LÝ (test bánh cóc `hardcoded-colors.test.ts` chỉ cho GIẢM), phân loại theo ĐỘ SÁNG THẬT của màu
 * (relative luminance WCAG, 0 = đen, 1 = trắng) - không theo ký tự đầu mã hex:
 * (tính trong cả biểu thức giá trị: ternary, chuỗi template...; bỏ qua mã đã bọc themeBg/themeText/themeBorder hoặc var()):
 *   - lightBg     : `background`/`backgroundColor` có màu L ≥ 0.80        (#fff, #fafafa, #f0f7ff, #e6f4ff...)
 *   - darkText    : `color` có màu L ≤ 0.13                                (#000, #262626, #595959, #0f172a...)
 *   - lightBorder : `border*` có màu L ≥ 0.60                              (#f0f0f0, #e8e8e8, #d9d9d9...)
 * Màu trạng thái (#1677ff L≈0.24, #52c41a L≈0.43, #f5222d L≈0.21...) nằm giữa -> đọc được trên cả 2 nền, KHÔNG đếm.
 * Dòng có chú thích `dark-ok` (vd `// dark-ok: logo luôn nền trắng`) được bỏ qua - dùng khi CỐ Ý giữ màu.
 *
 * Dùng:  node scripts/find-hardcoded-colors.mjs            (tổng + top file)
 *        node scripts/find-hardcoded-colors.mjs --files    (liệt kê mọi file)
 *        node scripts/find-hardcoded-colors.mjs --json     (in JSON, cho test/CI)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FRONTEND_SRC = path.resolve(HERE, '../src');
export const SCAN_DIRS = ['app', 'components'];

export const THRESHOLDS = { lightBg: 0.8, darkText: 0.13, lightBorder: 0.6 };

const HEX = /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g;
// Giá trị = cả BIỂU THỨC sau dấu ":" tới dấu "," / "}" (bắt được `isX ? '#f6ffed' : '#fff'`, chuỗi template...).
// Chuỗi trong nháy được đọc TRỌN (vd 'linear-gradient(135deg, #f0f7ff 0%, #fafcff 100%)' có dấu phẩy bên trong).
const VALUE = "('[^'\\n]*'|\"[^\"\\n]*\"|`[^`]*`|[^,}\\n]*)";
const PROP = {
  lightBg: new RegExp(`(?<![A-Za-z])background(?:Color)?\\s*:\\s*${VALUE}`, 'g'),
  darkText: new RegExp(`(?<![A-Za-z])color\\s*:\\s*${VALUE}`, 'g'),
  lightBorder: new RegExp(`(?<![A-Za-z])border[A-Za-z]*\\s*:\\s*${VALUE}`, 'g'),
};
// Nền trắng bán trong suốt (rgba(255,255,255,a) với a ≥ 0.5) cũng là "nền sáng" ở chế độ Tối.
const WHITE_RGBA = /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*(0?\.[5-9]\d*|1(?:\.0+)?)\s*\)/g;
// Mã hex đã đi qua hàm theo theme (lib/user-settings/themed-colors.ts) hoặc làm giá trị dự phòng trong var() -> không tính.
const THEMED = /\b(?:themeBg|themeText|themeBorder)\(\s*['"`](?:#[0-9a-fA-F]{3,8}|rgba?\([^()'"`]*\))['"`]\s*\)|var\([^()]*\)/g;
// Chữ đen bán trong suốt rgba(0,0,0,a) với a ≥ 0.25 (kiểu chữ antd Sáng) - ở Tối thành chữ đen trên nền đen.
const BLACK_RGBA = /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*(0?\.(?:2[5-9]|[3-9])\d*|1(?:\.0+)?)\s*\)/g;

/** Độ sáng tương đối (WCAG 2.x) của 1 mã hex #rgb / #rrggbb / #rrggbbaa. */
export function luminance(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const hit = { lightBg: (l) => l >= THRESHOLDS.lightBg, darkText: (l) => l <= THRESHOLDS.darkText, lightBorder: (l) => l >= THRESHOLDS.lightBorder };

/** Đếm theo nhóm trong 1 đoạn mã (bỏ dòng có `dark-ok`). Mỗi mã hex vi phạm trong giá trị thuộc tính = 1 lần. */
export function scanSource(text) {
  const out = { lightBg: 0, darkText: 0, lightBorder: 0 };
  for (const line of text.split('\n')) {
    if (line.includes('dark-ok')) continue;
    for (const k of Object.keys(PROP)) {
      for (const m of line.matchAll(PROP[k])) {
        const value = m[1].replace(THEMED, '');
        for (const h of value.matchAll(HEX)) if (hit[k](luminance(h[0]))) out[k]++;
        if (k === 'lightBg') out[k] += (value.match(WHITE_RGBA) || []).length;
        if (k === 'darkText') out[k] += (value.match(BLACK_RGBA) || []).length;
      }
    }
  }
  return out;
}

/**
 * File KHÔNG phải giao diện (metadata cho hệ điều hành / trình duyệt) - màu trong đó không hiển thị trên trang nên không
 * liên quan Dark mode. Chỉ thêm vào đây khi chắc chắn file không render UI.
 *   - app/manifest.ts: `theme_color` / `background_color` của Web App Manifest (thanh trạng thái khi cài app, PLAN_PUSH GĐ 0).
 */
export const NON_UI_FILES = new Set(['app/manifest.ts']);

function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) acc.push(p);
  }
  return acc;
}

/** Quét toàn bộ `src/app` + `src/components`. Trả tổng + chi tiết từng file (chỉ file có ít nhất 1 chỗ). */
export function scanProject(root = FRONTEND_SRC) {
  const totals = { lightBg: 0, darkText: 0, lightBorder: 0 };
  const files = [];
  for (const d of SCAN_DIRS) {
    for (const f of walk(path.join(root, d), [])) {
      if (NON_UI_FILES.has(path.relative(root, f).split(path.sep).join('/'))) continue;
      const c = scanSource(fs.readFileSync(f, 'utf8'));
      const sum = c.lightBg + c.darkText + c.lightBorder;
      if (!sum) continue;
      for (const k of Object.keys(totals)) totals[k] += c[k];
      files.push({ file: path.relative(root, f).split(path.sep).join('/'), ...c, sum });
    }
  }
  files.sort((a, b) => b.sum - a.sum || a.file.localeCompare(b.file));
  return { totals, files };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const r = scanProject();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    const t = r.totals;
    console.log(`Nền sáng: ${t.lightBg} · Chữ tối: ${t.darkText} · Viền sáng: ${t.lightBorder} · Số file: ${r.files.length}`);
    const list = process.argv.includes('--files') ? r.files : r.files.slice(0, 15);
    for (const f of list) console.log(`${String(f.sum).padStart(4)}  ${f.file}  (nền ${f.lightBg}, chữ ${f.darkText}, viền ${f.lightBorder})`);
  }
}
