import { describe, expect, it } from 'vitest';
import { docxPrintHtml, sanitizeRenderedDocx, sheetsToHtml } from './print';
import type { SheetData } from './sheet';

const opts = { orientation: 'landscape' as const, repeatHeader: true, gridlines: true, fontSize: 10, showSheetName: true };

describe('sheetsToHtml', () => {
  it('escape nội dung ô (không thể chèn script), số căn phải, gộp ô, lặp tiêu đề', () => {
    const sheet: SheetData = {
      name: 'S<1>',
      rows: [
        ['Tên', 'Số'],
        ['<script>alert(1)</script>', '1.234'],
        ['gộp', ''],
      ],
      merges: [{ r: 2, c: 0, rowSpan: 1, colSpan: 2 }],
      colWidths: [10, 30],
      hidden: false,
    };
    const html = sheetsToHtml([sheet], 'Báo cáo', opts);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<h2>S&lt;1&gt;</h2>');
    expect(html).toContain('<thead><tr><th>Tên</th><th>Số</th></tr></thead>');
    expect(html).toContain('<td class="n">1.234</td>');
    expect(html).toContain('<td colspan="2">gộp</td></tr>');
    expect(html).toContain('size:A4 landscape');
    expect(html).toContain('width:25.00%');
  });

  it('không lặp tiêu đề khi dòng 1 có ô gộp xuống dòng 2', () => {
    const sheet: SheetData = { name: 'x', rows: [['a', 'b'], ['', 'c']], merges: [{ r: 0, c: 0, rowSpan: 2, colSpan: 1 }], colWidths: [1, 1], hidden: false };
    const html = sheetsToHtml([sheet], 't', opts);
    expect(html).not.toContain('<thead>');
    expect(html).toContain('<td rowspan="2">a</td>');
  });
});

describe('sanitizeRenderedDocx', () => {
  it('bỏ link javascript:, script, thuộc tính on*; link http mở tab mới', () => {
    const root = document.createElement('div');
    root.innerHTML = `<p onclick="x()">a</p><a href="javascript:alert(1)">x</a><a href=" JaVaScRiPt:alert(2)">y</a><a href="https://az.vn">z</a><a href="#muc-1">n</a><script>1</script><iframe></iframe>`;
    sanitizeRenderedDocx(root);
    expect(root.querySelector('script, iframe')).toBeNull();
    expect(root.querySelector('[onclick]')).toBeNull();
    const links = Array.from(root.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([null, null, 'https://az.vn', '#muc-1']);
    expect(links[2].getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('docxPrintHtml', () => {
  it('escape tiêu đề', () => {
    expect(docxPrintHtml('<b>', '<style>.a{}</style>', '<p>x</p>')).toContain('<title>&lt;b&gt;</title>');
  });
});
