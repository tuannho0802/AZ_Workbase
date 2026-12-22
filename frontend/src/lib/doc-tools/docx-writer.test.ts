import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx, escapeXml } from './docx-writer';

describe('buildDocx', () => {
  it('tạo đủ phần bắt buộc của .docx, XML hợp lệ, giữ tiếng Việt + escape', () => {
    const bytes = buildDocx(
      [
        { text: 'Tiêu đề', style: 'Heading1' },
        { text: 'A < B & "C"\ndòng 2\tcột' },
        { text: 'Trang sau', pageBreakBefore: true },
      ],
      'Hợp đồng',
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
    const xml = strFromU8(files['word/document.xml']);
    for (const part of Object.values(files)) {
      const doc = new DOMParser().parseFromString(strFromU8(part), 'application/xml');
      expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    }
    expect(xml).toContain('Tiêu đề');
    expect(xml).toContain('A &lt; B &amp; &quot;C&quot;');
    expect(xml).toContain('<w:br/><w:t xml:space="preserve">dòng 2</w:t><w:tab/>');
    expect(xml).toContain('<w:pageBreakBefore/>');
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(strFromU8(files['docProps/core.xml'])).toContain('<dc:title>Hợp đồng</dc:title>');
  });

  it('bỏ ký tự điều khiển không hợp lệ trong XML (PDF hay có)', () => {
    expect(escapeXml('a\u0000b\u000cc\u0007')).toBe('abc');
    expect(escapeXml('x\ny\tz')).toBe('x\ny\tz');
  });

  it('danh sách rỗng vẫn ra file mở được', () => {
    const xml = strFromU8(unzipSync(buildDocx([]))['word/document.xml']);
    expect(xml).toContain('<w:body><w:p>');
  });
});
