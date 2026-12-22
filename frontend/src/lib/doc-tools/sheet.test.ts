import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { cellRef, csvToSheet, decodeText, excelSerialToText, isDateFormat, parseCsv, readXlsx } from './sheet';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function makeXlsx(sheetXml: string, extra: Record<string, string> = {}): Uint8Array {
  const files: Record<string, string> = {
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Doanh số" sheetId="1" r:id="rId1"/><sheet name="Ẩn" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<sst ${NS}><si><t>Họ tên</t></si><si><r><t>Ngày </t></r><r><t>ký</t></r></si><si><t>Nguyễn &lt;A&gt;</t><rPh><t>phiên âm</t></rPh></si></sst>`,
    'xl/styles.xml': `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy;@"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="10"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': sheetXml,
    'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData/></worksheet>`,
    ...extra,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

describe('readXlsx', () => {
  it('đọc chuỗi chung, ngày, %, bool, công thức đã lưu, ô gộp, cột/dòng ẩn', () => {
    const sheet = `<worksheet ${NS}>
      <cols><col min="3" max="3" hidden="1" width="20"/><col min="1" max="1" width="30"/></cols>
      <sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>999</v></c></row>
        <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="1"><v>45658</v></c><c r="D2" s="2"><v>0.125</v></c></row>
        <row r="3" hidden="1"><c r="A3" t="inlineStr"><is><t>dòng ẩn</t></is></c></row>
        <row r="4"><c r="A4" t="b"><v>1</v></c><c r="B4" t="str"><f>A1&amp;"x"</f><v>Họ tênx</v></c><c r="D4"><v>1234.5000000001</v></c></row>
      </sheetData>
      <mergeCells count="1"><mergeCell ref="A4:B4"/></mergeCells>
    </worksheet>`;
    const [s, hidden] = readXlsx(makeXlsx(sheet));
    expect(s.name).toBe('Doanh số');
    expect(s.rows).toEqual([
      ['Họ tên', 'Ngày ký', ''],
      ['Nguyễn <A>', '01/01/2025', '12.5%'],
      ['TRUE', 'Họ tênx', '1234.5'],
    ]);
    expect(s.merges).toEqual([{ r: 2, c: 0, rowSpan: 1, colSpan: 2 }]);
    expect(s.colWidths[0]).toBe(30);
    expect(hidden).toMatchObject({ name: 'Ẩn', hidden: true, rows: [] });
  });

  it('file hỏng / thiếu workbook -> lỗi tiếng Việt', () => {
    expect(() => readXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2]))).toThrow(/hỏng hoặc có mật khẩu/);
    expect(() => readXlsx(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/thiếu workbook/);
  });
});

describe('hàm phụ', () => {
  it('cellRef', () => {
    expect(cellRef('A1')).toEqual({ r: 0, c: 0 });
    expect(cellRef('$AB$12')).toEqual({ r: 11, c: 27 });
    expect(cellRef('1A')).toBeNull();
  });
  it('isDateFormat bỏ qua chuỗi trong ngoặc kép và màu', () => {
    expect(isDateFormat('dd/mm/yyyy')).toBe(true);
    expect(isDateFormat('[Red]#,##0')).toBe(false);
    expect(isDateFormat('#,##0" đ"')).toBe(false);
    expect(isDateFormat('h:mm AM/PM')).toBe(true);
  });
  it('excelSerialToText: lỗi năm nhuận 1900, giờ, hệ 1904', () => {
    expect(excelSerialToText(1)).toBe('01/01/1900');
    expect(excelSerialToText(61)).toBe('01/03/1900');
    expect(excelSerialToText(45658.5)).toBe('01/01/2025 12:00');
    expect(excelSerialToText(0.75)).toBe('18:00');
    expect(excelSerialToText(0, true)).toBe('00:00');
    expect(excelSerialToText(1, true)).toBe('02/01/1904');
  });
  it('parseCsv: ngoặc kép, xuống dòng trong ô, đoán dấu phân cách, BOM', () => {
    expect(parseCsv('\ufeffa;b;c\n1;"x;y";"có ""nháy"""\r\n2;"dòng\nmới"')).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x;y', 'có "nháy"'],
      ['2', 'dòng\nmới', ''],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('decodeText: UTF-8 trước, Windows-1258 khi không phải UTF-8', () => {
    expect(decodeText(new TextEncoder().encode('Việt'))).toBe('Việt');
    // "Tê" trong Windows-1258: T=0x54, ê=0xEA
    expect(decodeText(Uint8Array.from([0x54, 0xea]))).toBe('Tê');
    expect(csvToSheet('a', new TextEncoder().encode('x,y\n1,2')).rows).toEqual([['x', 'y'], ['1', '2']]);
  });
});
