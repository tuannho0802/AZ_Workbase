import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import {
  addPageNumbers,
  extractPages,
  formatPageNumber,
  imagesToPdf,
  mergeItems,
  readPdfInfo,
  removePages,
  rewriteMetadata,
  rotatePages,
  splitEachPage,
  splitEvery,
} from './pdf-ops';
import { DocToolError } from './errors';
import { makePdf, pageWidths, PNG_1PX } from './test-fixtures';

const input = async (n: number, name = 'a.pdf') => ({ name, bytes: await makePdf(n) });
const A4 = { pageSize: 'a4' as const, margin: 24 };

describe('gộp', () => {
  it('ghép PDF + ảnh đúng thứ tự', async () => {
    const out = await mergeItems(
      [
        { kind: 'pdf', ...(await input(2)) },
        { kind: 'image', name: 'x.png', bytes: PNG_1PX, type: 'png' },
        { kind: 'pdf', ...(await input(1)) },
      ],
      A4,
    );
    // 2 trang đầu rộng 201/202, ảnh -> trang A4 (595), cuối là trang 201 của file 2
    expect(await pageWidths(out)).toEqual([201, 202, 595, 201]);
  });

  it('báo tiến độ từng file và dừng khi huỷ', async () => {
    const seen: number[] = [];
    await mergeItems([{ kind: 'pdf', ...(await input(1)) }, { kind: 'pdf', ...(await input(1)) }], A4, { onProgress: (d) => seen.push(d) });
    expect(seen).toEqual([1, 2]);
    const c = new AbortController();
    c.abort();
    await expect(mergeItems([{ kind: 'pdf', ...(await input(1)) }], A4, { signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('file hỏng -> lỗi tiếng Việt nêu tên file', async () => {
    await expect(mergeItems([{ kind: 'pdf', name: 'hong.pdf', bytes: new TextEncoder().encode('%PDF-1.4 rác') }], A4)).rejects.toThrow(/"hong\.pdf" bị hỏng/);
  });

  it('PDF có mật khẩu (/Encrypt) -> từ chối rõ ràng', async () => {
    const doc = await PDFDocument.load(await makePdf(1));
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard' }) as PDFDict;
    const bytes = await doc.save();
    await expect(extractPages({ name: 'khoa.pdf', bytes }, [0])).rejects.toThrow(/"khoa\.pdf" có mật khẩu/);
  });
});

describe('tách / trích', () => {
  it('trích theo thứ tự gõ', async () => {
    expect(await pageWidths(await extractPages(await input(4), [2, 0]))).toEqual([203, 201]);
  });
  it('mỗi trang 1 file', async () => {
    const parts = await splitEachPage(await input(3), [0, 2]);
    expect(parts.map((p) => p.page)).toEqual([1, 3]);
    expect(await pageWidths(parts[1].bytes)).toEqual([203]);
  });
  it('chia đều N trang', async () => {
    const parts = await splitEvery(await input(5), 2);
    expect(parts.map((p) => [p.from, p.to])).toEqual([[1, 2], [3, 4], [5, 5]]);
    await expect(splitEvery(await input(2), 0)).rejects.toBeInstanceOf(DocToolError);
  });
  it('trang không tồn tại -> lỗi', async () => {
    await expect(extractPages(await input(2), [5])).rejects.toThrow(/Trang 6 không tồn tại/);
  });
});

describe('xoay / xoá', () => {
  it('xoay cộng dồn góc có sẵn', async () => {
    const once = await rotatePages(await input(2), [1], 90);
    const twice = await rotatePages({ name: 'a.pdf', bytes: once }, [1], 270);
    const d1 = await PDFDocument.load(once);
    const d2 = await PDFDocument.load(twice);
    expect(d1.getPages().map((p) => p.getRotation().angle)).toEqual([0, 90]);
    expect(d2.getPage(1).getRotation().angle).toBe(0);
  });
  it('xoá trang, không cho xoá hết', async () => {
    expect(await pageWidths(await removePages(await input(4), [3, 1]))).toEqual([201, 203]);
    await expect(removePages(await input(2), [0, 1])).rejects.toThrow(/ít nhất 1 trang/);
  });
});

describe('đánh số trang', () => {
  it('định dạng', () => {
    expect(formatPageNumber('n', 3, 9)).toBe('3');
    expect(formatPageNumber('n/total', 3, 9)).toBe('3 / 9');
    expect(formatPageNumber('Trang n/total', 1, 2)).toBe('Trang 1 / 2');
  });
  it('vẽ được trên trang thường và trang xoay, không đổi số trang', async () => {
    const rotated = await rotatePages(await input(3), [1], 90);
    const out = await addPageNumbers({ name: 'a.pdf', bytes: rotated }, { position: 'bottom-right', format: 'Trang n/total', startAt: 1, fontSize: 10, pages: [1, 2] });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(3);
    // Trang 1 không được chọn -> không thêm font mới; trang 2, 3 có thêm font Helvetica để vẽ số
    const fontCount = (i: number) => (doc.getPage(i).node.Resources()?.lookup(PDFName.of('Font'), PDFDict)?.keys().length ?? 0);
    expect(fontCount(0)).toBe(1);
    expect(fontCount(1)).toBe(2);
    expect(fontCount(2)).toBe(2);
  });
});

describe('ảnh -> PDF', () => {
  it('khổ vừa ảnh và A4', async () => {
    expect(await pageWidths(await imagesToPdf([{ name: 'a.png', bytes: PNG_1PX, type: 'png' }], { pageSize: 'fit', margin: 0 }))).toEqual([1]);
    expect(await pageWidths(await imagesToPdf([{ name: 'a.png', bytes: PNG_1PX, type: 'png' }], A4))).toEqual([595]);
  });
  it('ảnh hỏng -> lỗi nêu tên', async () => {
    await expect(imagesToPdf([{ name: 'hong.png', bytes: new Uint8Array([1, 2, 3]), type: 'png' }], A4)).rejects.toThrow(/"hong\.png"/);
    await expect(imagesToPdf([], A4)).rejects.toThrow(/Chưa chọn ảnh/);
  });
});

describe('thông tin ẩn', () => {
  it('đọc rồi xoá: tác giả/phần mềm biến mất, tiêu đề mới được ghi', async () => {
    const bytes = await makePdf(1, { title: 'Cũ', author: 'Nguyễn Văn A' });
    const before = await readPdfInfo({ name: 'a.pdf', bytes });
    expect(before).toMatchObject({ pageCount: 1, title: 'Cũ', author: 'Nguyễn Văn A' });
    expect(before.producer).toBeTruthy();
    const out = await rewriteMetadata({ name: 'a.pdf', bytes }, { title: 'Mới', author: '', subject: '', keywords: '' });
    const after = await readPdfInfo({ name: 'b.pdf', bytes: out });
    expect(after.title).toBe('Mới');
    expect(after.author).toBeUndefined();
    expect(after.producer).toBeUndefined();
    expect(after.creationDate).toBeUndefined();
    expect(after.pageCount).toBe(1);
  });
});
