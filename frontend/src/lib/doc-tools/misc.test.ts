import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { makeZip, withBom } from './download';
import { readJpegOrientation } from './images';
import { itemsToParagraphs } from './pdfjs';
import { ocrStatusLabel, ocrTextToParagraphs } from './ocr';
import { PDFJS_VERSION, PDFJS_WASM_URL, TESSERACT_CORE_VERSION, TESSERACT_VERSION, TESSERACT_WORKER_URL } from './cdn';
import { toUserMessage, DocToolError } from './errors';
import { DOC_TOOLS, DOC_TOOL_IDS, findTool } from './tools';
import { runPdfOp } from './run-pdf-op';
import { makePdf } from './test-fixtures';

/** JPEG tối thiểu có APP1 EXIF với Orientation = `o` (big hoặc little endian). */
function jpegWithOrientation(o: number, little = false): Uint8Array {
  const u16 = (v: number) => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) => (little ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(o), 0, 0, ...u32(0)];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, ...[(app1.length + 2) >> 8, (app1.length + 2) & 0xff], ...app1, 0xff, 0xda, 0, 2]);
}

describe('EXIF orientation', () => {
  it('đọc được cả big/little endian; không có EXIF -> 1', () => {
    expect(readJpegOrientation(jpegWithOrientation(6))).toBe(6);
    expect(readJpegOrientation(jpegWithOrientation(3, true))).toBe(3);
    expect(readJpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    expect(readJpegOrientation(Uint8Array.from([0x89, 0x50]))).toBe(1);
    // File cụt giữa chừng không được ném lỗi
    expect(readJpegOrientation(jpegWithOrientation(6).subarray(0, 20))).toBe(1);
  });
});

describe('gom chữ PDF thành đoạn', () => {
  const it_ = (str: string, y: number, hasEOL = false) => ({ str, hasEOL, transform: [10, 0, 0, 10, 0, y], height: 10 });
  it('nối dòng trong đoạn, tách đoạn khi cách xa', () => {
    expect(itemsToParagraphs([it_('Dòng một', 700, true), it_('dòng hai.', 688, true), it_('Đoạn mới', 640, true), it_(' ', 640)])).toEqual(['Dòng một dòng hai.', 'Đoạn mới']);
    expect(itemsToParagraphs([])).toEqual([]);
  });
});

describe('OCR', () => {
  it('tách đoạn theo dòng trống, nhãn trạng thái tiếng Việt', () => {
    expect(ocrTextToParagraphs('a\nb\r\n\r\nc  \n\n\n')).toEqual(['a b', 'c']);
    expect(ocrStatusLabel('recognizing text')).toBe('Đang nhận dạng chữ');
    expect(ocrStatusLabel('lạ')).toBe('Đang xử lý');
  });
});

describe('ZIP và tải về', () => {
  it('tên trùng tự đánh số, không ghi đè', () => {
    const files = unzipSync(makeZip([{ name: 'a.pdf', data: new Uint8Array([1]) }, { name: 'A.pdf', data: new Uint8Array([2]) }, { name: 'ghi-chu.txt', data: 'xin chào' }]));
    expect(Object.keys(files).sort()).toEqual(['A (2).pdf', 'a.pdf', 'ghi-chu.txt']);
    expect(strFromU8(files['ghi-chu.txt'])).toBe('xin chào');
    expect(withBom('x').charCodeAt(0)).toBe(0xfeff);
  });
});

describe('phiên bản CDN khớp package.json (lệch bản = worker/lõi wasm không khớp API)', () => {
  const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as { dependencies: Record<string, string> };
  const installed = (name: string) => JSON.parse(readFileSync(path.resolve(__dirname, `../../../node_modules/${name}/package.json`), 'utf8')).version as string;
  it('ghim đúng bản (không dùng ^) và trùng bản đã cài', () => {
    expect(pkg.dependencies['pdfjs-dist']).toBe(PDFJS_VERSION);
    expect(pkg.dependencies['tesseract.js']).toBe(TESSERACT_VERSION);
    expect(installed('pdfjs-dist')).toBe(PDFJS_VERSION);
    expect(installed('tesseract.js')).toBe(TESSERACT_VERSION);
    expect(installed('tesseract.js-core')).toBe(TESSERACT_CORE_VERSION);
    expect(PDFJS_WASM_URL).toBe(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/wasm/`);
    expect(TESSERACT_WORKER_URL).toContain(`tesseract.js@${TESSERACT_VERSION}/`);
  });
});

describe('thông điệp lỗi', () => {
  it('lỗi có sẵn thông điệp giữ nguyên; lỗi lạ -> câu chung tiếng Việt', () => {
    expect(toUserMessage(new DocToolError('abc'))).toBe('abc');
    expect(toUserMessage(new Error('Encrypted PDF'))).toMatch(/mật khẩu/);
    expect(toUserMessage(new TypeError('Failed to fetch'))).toMatch(/cần mạng/);
    expect(toUserMessage('???')).toMatch(/Xử lý không thành công/);
  });
});

describe('danh mục công cụ', () => {
  it('id duy nhất, dạng slug, tra được', () => {
    expect(new Set(DOC_TOOL_IDS).size).toBe(DOC_TOOLS.length);
    expect(DOC_TOOL_IDS.every((id) => /^[a-z0-9-]+$/.test(id))).toBe(true);
    expect(findTool('gop-pdf')?.title).toBe('Gộp PDF');
    expect(findTool('khong-co')).toBeUndefined();
    expect(findTool(null)).toBeUndefined();
  });
});

describe('runPdfOp (không có Worker -> chạy luồng chính)', () => {
  it('trả kết quả và tôn trọng huỷ', async () => {
    expect(typeof Worker).toBe('undefined');
    const info = await runPdfOp({ op: 'info', input: { name: 'a.pdf', bytes: await makePdf(3) } });
    expect(info).toMatchObject({ pageCount: 3 });
    const c = new AbortController();
    c.abort();
    await expect(runPdfOp({ op: 'info', input: { name: 'a.pdf', bytes: await makePdf(1) } }, { signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
