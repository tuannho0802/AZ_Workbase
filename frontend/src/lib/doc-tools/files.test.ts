import { describe, expect, it } from 'vitest';
import { baseName, checkFile, checkFiles, extOf, kindFromName, MB, outputName, sniffMatches } from './files';
import { fileOf, PNG_1PX } from './test-fixtures';

const PDF_HEAD = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n');
const ZIP_HEAD = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
const OLE_HEAD = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

describe('nhận loại file', () => {
  it('đuôi -> loại (không phân biệt hoa thường)', () => {
    expect(kindFromName('Báo cáo.PDF')).toBe('pdf');
    expect(kindFromName('a.jpeg')).toBe('image');
    expect(kindFromName('a.docx')).toBe('docx');
    expect(kindFromName('a.doc')).toBeNull();
    expect(extOf('khong-duoi')).toBe('');
  });

  it('chữ ký đầu file', () => {
    expect(sniffMatches('pdf', PDF_HEAD)).toBe(true);
    // Rác trước %PDF- (một số máy scan) vẫn nhận
    expect(sniffMatches('pdf', new TextEncoder().encode('\n\n  %PDF-1.4'))).toBe(true);
    expect(sniffMatches('pdf', ZIP_HEAD)).toBe(false);
    expect(sniffMatches('image', PNG_1PX, 'a.png')).toBe(true);
    expect(sniffMatches('image', PNG_1PX, 'a.jpg')).toBe(false);
    expect(sniffMatches('docx', ZIP_HEAD)).toBe(true);
    expect(sniffMatches('csv', new TextEncoder().encode('a,b\n1,2'))).toBe(true);
    expect(sniffMatches('csv', Uint8Array.from([1, 0, 2]))).toBe(false);
  });
});

describe('checkFile', () => {
  it('nhận file đúng loại', async () => {
    expect(await checkFile(fileOf(PDF_HEAD, 'a.pdf'), ['pdf'])).toEqual({ ok: true, kind: 'pdf' });
  });

  it('báo rõ khi sai loại / Office đời cũ / đổi đuôi / rỗng / quá cỡ', async () => {
    expect((await checkFile(fileOf(PDF_HEAD, 'a.pdf'), ['docx'])).error).toMatch(/không đúng loại.*Word/);
    expect((await checkFile(fileOf(OLE_HEAD, 'cu.doc'), ['docx'])).error).toMatch(/đời cũ \(\.doc\)/);
    expect((await checkFile(fileOf(OLE_HEAD, 'doi-duoi.xlsx'), ['xlsx'])).error).toMatch(/đã đổi đuôi/);
    expect((await checkFile(fileOf(ZIP_HEAD, 'gia.pdf'), ['pdf'])).error).toMatch(/hỏng hoặc không phải file PDF/);
    expect((await checkFile(fileOf(new Uint8Array(), 'rong.pdf'), ['pdf'])).error).toMatch(/rỗng/);
    const big = fileOf(PDF_HEAD, 'to.pdf');
    Object.defineProperty(big, 'size', { value: 60 * MB });
    expect((await checkFile(big, ['pdf'])).error).toMatch(/vượt giới hạn 50 MB/);
  });
});

describe('checkFiles', () => {
  it('giới hạn số file và tổng dung lượng, giữ file hợp lệ', async () => {
    const limits = { maxFileSize: 10 * MB, maxTotalSize: 40, maxFiles: 3 };
    const files = [fileOf(PDF_HEAD, '1.pdf'), fileOf(PDF_HEAD, '2.pdf'), fileOf(ZIP_HEAD, 'x.pdf'), fileOf(PDF_HEAD, '3.pdf'), fileOf(PDF_HEAD, '4.pdf')];
    const r = await checkFiles(files, ['pdf'], [], limits);
    // PDF_HEAD dài 15 byte -> file thứ 3 hợp lệ vượt tổng 40 byte
    expect(r.accepted.map((a) => a.file.name)).toEqual(['1.pdf', '2.pdf']);
    expect(r.errors.join('\n')).toMatch(/x\.pdf/);
    expect(r.errors.join('\n')).toMatch(/Tổng dung lượng vượt/);
  });

  it('tính cả file đã chọn trước đó vào giới hạn số lượng', async () => {
    const r = await checkFiles([fileOf(PDF_HEAD, 'moi.pdf')], ['pdf'], [{ size: 1 }, { size: 1 }], { maxFileSize: MB, maxTotalSize: MB, maxFiles: 2 });
    expect(r.accepted).toEqual([]);
    expect(r.errors[0]).toMatch(/Tối đa 2 file/);
  });
});

describe('tên file kết quả', () => {
  it('giữ tiếng Việt, bỏ ký tự cấm', () => {
    expect(baseName('Hợp đồng: bản "cuối".pdf')).toBe('Hợp đồng_ bản _cuối_');
    expect(baseName('.pdf')).toBe('.pdf');
    expect(outputName('a.pdf', 'trich', 'pdf')).toBe('a-trich.pdf');
    expect(outputName('a.pdf', '', 'docx')).toBe('a.docx');
  });
});
