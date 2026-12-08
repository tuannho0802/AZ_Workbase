import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createdDateIn, parseFbDate } from './page-age.mjs';
import { aboutTabUrl } from './kpi-time.mjs';

const now = new Date('2026-12-08T10:00:00Z');
test('đọc ngày Facebook (Việt / Anh, có hoặc không có năm)', () => {
  assert.equal(parseFbDate('4 December', now), '2026-12-04');
  assert.equal(parseFbDate('4 tháng 12', now), '2026-12-04');
  assert.equal(parseFbDate('4 Tháng 12, 2025', now), '2025-12-04');
  assert.equal(parseFbDate('December 4, 2024', now), '2024-12-04');
  assert.equal(parseFbDate('20 December', now), '2025-12-20', 'chưa tới trong năm nay -> năm trước');
  assert.equal(parseFbDate('31 tháng 2, 2025', now), null);
  assert.equal(parseFbDate('1487440517787606', now), null);
});
test('ngày tạo trong trang Minh bạch Trang', () => {
  assert.equal(createdDateIn('Page transparency\n1487440517787606\nPage ID\n4 December\nCreation date\nAdmin info', now), '2026-12-04');
  assert.equal(createdDateIn('ID Trang\n4 tháng 12\nNgày tạo\nThông tin quản trị viên', now), '2026-12-04');
  assert.equal(createdDateIn('Không có gì', now), null);
});
test('link Minh bạch Trang', () => {
  assert.equal(aboutTabUrl('https://www.facebook.com/people/A/61597204020494'), 'https://www.facebook.com/profile.php?id=61597204020494&sk=about_profile_transparency');
  assert.equal(aboutTabUrl('https://www.facebook.com/giavang/'), 'https://www.facebook.com/giavang/about_profile_transparency');
});
