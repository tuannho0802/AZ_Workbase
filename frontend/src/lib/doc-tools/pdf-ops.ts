/**
 * Thao tác PDF bằng pdf-lib (MIT, thuần JS, không cần mạng). Hàm THUẦN trên byte: chạy được trong Web Worker
 * (`pdf-ops.worker.ts`), trên luồng chính (dự phòng) và trong test Node.
 * Không render, không đọc chữ - việc đó là của pdf.js (`pdfjs.ts`).
 */
import { degrees, PDFDocument, PDFName, rgb, StandardFonts, EncryptedPDFError } from 'pdf-lib';
import { DocToolError, throwIfAborted } from './errors';

export interface OpContext {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export interface PdfInput {
  name: string;
  bytes: Uint8Array;
}

/** Ảnh đã chuẩn hoá về PNG/JPEG (WEBP/BMP/JPEG xoay EXIF được vẽ lại qua canvas ở luồng chính - xem `images.ts`). */
export interface ImageInput {
  name: string;
  bytes: Uint8Array;
  type: 'png' | 'jpeg';
}

export type MergeItem = ({ kind: 'pdf' } & PdfInput) | ({ kind: 'image' } & ImageInput);

export type ImagePageSize = 'fit' | 'a4' | 'letter';

export interface ImagePageOptions {
  pageSize: ImagePageSize;
  /** Lề (pt) khi pageSize khác 'fit'. */
  margin: number;
}

const PAGE_SIZES: Record<Exclude<ImagePageSize, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export async function loadPdf(input: PdfInput): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(input.bytes, { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError || /encrypt/i.test(String((e as Error)?.message))) {
      throw new DocToolError(`"${input.name}" có mật khẩu hoặc bị khoá chỉnh sửa. Gỡ mật khẩu rồi thử lại (mở file, chọn In -> Lưu thành PDF).`);
    }
    throw new DocToolError(`"${input.name}" bị hỏng hoặc không đọc được dưới dạng PDF.`);
  }
}

async function newDoc(): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  doc.setProducer('AZ Workbase - Công cụ tài liệu');
  doc.setCreator('AZ Workbase');
  return doc;
}

const save = (doc: PDFDocument) => doc.save({ useObjectStreams: true });

async function addImagePage(doc: PDFDocument, img: ImageInput, opts: ImagePageOptions) {
  let embedded;
  try {
    embedded = img.type === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
  } catch {
    throw new DocToolError(`Không đọc được ảnh "${img.name}".`);
  }
  const { width: iw, height: ih } = embedded;
  if (opts.pageSize === 'fit') {
    const page = doc.addPage([iw, ih]);
    page.drawImage(embedded, { x: 0, y: 0, width: iw, height: ih });
    return;
  }
  let [pw, ph] = PAGE_SIZES[opts.pageSize];
  // Ảnh ngang -> trang ngang, để ảnh không bị thu nhỏ quá mức.
  if (iw > ih) [pw, ph] = [ph, pw];
  const page = doc.addPage([pw, ph]);
  const m = Math.max(0, Math.min(opts.margin, Math.min(pw, ph) / 4));
  const scale = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih, 1e6);
  const w = iw * scale;
  const h = ih * scale;
  page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
}

/** Gộp nhiều PDF và ảnh theo đúng thứ tự danh sách. */
export async function mergeItems(items: MergeItem[], imageOpts: ImagePageOptions, ctx: OpContext = {}): Promise<Uint8Array> {
  if (items.length === 0) throw new DocToolError('Chưa chọn file nào.');
  const out = await newDoc();
  for (let i = 0; i < items.length; i++) {
    throwIfAborted(ctx.signal);
    const item = items[i];
    if (item.kind === 'pdf') {
      const src = await loadPdf(item);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
    } else {
      await addImagePage(out, item, imageOpts);
    }
    ctx.onProgress?.(i + 1, items.length);
  }
  throwIfAborted(ctx.signal);
  return save(out);
}

export async function getPageCount(input: PdfInput): Promise<number> {
  return (await loadPdf(input)).getPageCount();
}

/** Chép các trang chọn (theo đúng thứ tự `pages`) sang 1 PDF mới. */
export async function extractPages(input: PdfInput, pages: number[], ctx: OpContext = {}): Promise<Uint8Array> {
  const src = await loadPdf(input);
  assertPages(pages, src.getPageCount());
  const out = await newDoc();
  const copied = await out.copyPages(src, pages);
  copied.forEach((p) => out.addPage(p));
  throwIfAborted(ctx.signal);
  return save(out);
}

/** Mỗi trang chọn thành 1 file PDF riêng. */
export async function splitEachPage(input: PdfInput, pages: number[], ctx: OpContext = {}): Promise<{ page: number; bytes: Uint8Array }[]> {
  const src = await loadPdf(input);
  assertPages(pages, src.getPageCount());
  const result: { page: number; bytes: Uint8Array }[] = [];
  for (let i = 0; i < pages.length; i++) {
    throwIfAborted(ctx.signal);
    const out = await newDoc();
    const [p] = await out.copyPages(src, [pages[i]]);
    out.addPage(p);
    result.push({ page: pages[i] + 1, bytes: await save(out) });
    ctx.onProgress?.(i + 1, pages.length);
  }
  return result;
}

/** Tách thành từng phần N trang (vd 10 trang/file). */
export async function splitEvery(input: PdfInput, size: number, ctx: OpContext = {}): Promise<{ from: number; to: number; bytes: Uint8Array }[]> {
  if (!Number.isInteger(size) || size < 1) throw new DocToolError('Số trang mỗi phần phải là số nguyên từ 1 trở lên.');
  const src = await loadPdf(input);
  const total = src.getPageCount();
  const parts = Math.ceil(total / size);
  const result: { from: number; to: number; bytes: Uint8Array }[] = [];
  for (let k = 0; k < parts; k++) {
    throwIfAborted(ctx.signal);
    const idx = Array.from({ length: Math.min(size, total - k * size) }, (_, j) => k * size + j);
    const out = await newDoc();
    (await out.copyPages(src, idx)).forEach((p) => out.addPage(p));
    result.push({ from: idx[0] + 1, to: idx[idx.length - 1] + 1, bytes: await save(out) });
    ctx.onProgress?.(k + 1, parts);
  }
  return result;
}

/** Xoay các trang chọn thêm `angle` độ (cộng dồn với góc sẵn có của trang). */
export async function rotatePages(input: PdfInput, pages: number[], angle: 90 | 180 | 270, ctx: OpContext = {}): Promise<Uint8Array> {
  const doc = await loadPdf(input);
  assertPages(pages, doc.getPageCount());
  for (const i of pages) {
    const page = doc.getPage(i);
    page.setRotation(degrees((((page.getRotation().angle + angle) % 360) + 360) % 360));
  }
  throwIfAborted(ctx.signal);
  return save(doc);
}

/** Xoá các trang chọn. Không cho xoá hết (PDF phải còn ít nhất 1 trang). */
export async function removePages(input: PdfInput, pages: number[], ctx: OpContext = {}): Promise<Uint8Array> {
  const doc = await loadPdf(input);
  const total = doc.getPageCount();
  assertPages(pages, total);
  const unique = [...new Set(pages)];
  if (unique.length >= total) throw new DocToolError('Không thể xoá hết mọi trang - PDF phải còn ít nhất 1 trang.');
  unique.sort((a, b) => b - a).forEach((i) => doc.removePage(i));
  throwIfAborted(ctx.signal);
  return save(doc);
}

export type NumberPosition = 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-center' | 'top-right';
export type NumberFormat = 'n' | 'n/total' | 'Trang n' | 'Trang n/total';

export interface PageNumberOptions {
  position: NumberPosition;
  format: NumberFormat;
  /** Số hiển thị ở trang đầu tiên được đánh số. */
  startAt: number;
  fontSize: number;
  /** Trang được đánh số (chỉ số từ 0); trang khác giữ nguyên. */
  pages: number[];
}

export function formatPageNumber(format: NumberFormat, n: number, total: number): string {
  switch (format) {
    case 'n':
      return String(n);
    case 'n/total':
      return `${n} / ${total}`;
    case 'Trang n':
      return `Trang ${n}`;
    case 'Trang n/total':
      return `Trang ${n} / ${total}`;
  }
}

/** Đánh số trang (font Helvetica chuẩn - chỉ dùng chữ không dấu nên không cần nhúng font tiếng Việt). */
export async function addPageNumbers(input: PdfInput, opts: PageNumberOptions, ctx: OpContext = {}): Promise<Uint8Array> {
  const doc = await loadPdf(input);
  assertPages(opts.pages, doc.getPageCount());
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = Math.min(Math.max(opts.fontSize, 6), 36);
  const total = opts.startAt + opts.pages.length - 1;
  const sorted = [...new Set(opts.pages)].sort((a, b) => a - b);
  sorted.forEach((pageIndex, k) => {
    const page = doc.getPage(pageIndex);
    const text = formatPageNumber(opts.format, opts.startAt + k, total);
    const textWidth = font.widthOfTextAtSize(text, size);
    // Toạ độ theo khung NHÌN THẤY (CropBox); trang có /Rotate thì quy đổi để số luôn nằm đúng chiều đọc.
    const box = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const viewW = rot === 90 || rot === 270 ? box.height : box.width;
    const viewH = rot === 90 || rot === 270 ? box.width : box.height;
    const margin = Math.max(18, size * 1.5);
    const vx = opts.position.endsWith('right') ? viewW - margin - textWidth : opts.position.endsWith('left') ? margin : (viewW - textWidth) / 2;
    const vy = opts.position.startsWith('top') ? viewH - margin - size : margin;
    // Đổi toạ độ khung nhìn -> toạ độ trang gốc theo góc xoay.
    let x = box.x + vx;
    let y = box.y + vy;
    if (rot === 90) {
      x = box.x + box.width - vy;
      y = box.y + vx;
    } else if (rot === 180) {
      x = box.x + box.width - vx;
      y = box.y + box.height - vy;
    } else if (rot === 270) {
      x = box.x + vy;
      y = box.y + box.height - vx;
    }
    page.drawText(text, { x, y, size, font, color: rgb(0.2, 0.2, 0.2), rotate: degrees(rot) });
  });
  throwIfAborted(ctx.signal);
  return save(doc);
}

export async function imagesToPdf(images: ImageInput[], opts: ImagePageOptions, ctx: OpContext = {}): Promise<Uint8Array> {
  if (images.length === 0) throw new DocToolError('Chưa chọn ảnh nào.');
  return mergeItems(
    images.map((img) => ({ kind: 'image' as const, ...img })),
    opts,
    ctx,
  );
}

export interface PdfInfo {
  pageCount: number;
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
  hasXmpMetadata: boolean;
}

const safeGet = <T>(fn: () => T): T | undefined => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};

export async function readPdfInfo(input: PdfInput): Promise<PdfInfo> {
  const doc = await loadPdf(input);
  return {
    pageCount: doc.getPageCount(),
    title: safeGet(() => doc.getTitle()),
    author: safeGet(() => doc.getAuthor()),
    subject: safeGet(() => doc.getSubject()),
    keywords: safeGet(() => doc.getKeywords()),
    creator: safeGet(() => doc.getCreator()),
    producer: safeGet(() => doc.getProducer()),
    creationDate: safeGet(() => doc.getCreationDate()?.toISOString()),
    modificationDate: safeGet(() => doc.getModificationDate()?.toISOString()),
    hasXmpMetadata: doc.catalog.has(PDFName.of('Metadata')),
  };
}

export interface MetadataEdit {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

/**
 * Xoá thông tin ẩn (tác giả, phần mềm tạo, ngày giờ, XMP) và đặt lại các trường người dùng nhập.
 * Trường để trống = xoá. Không đụng nội dung trang.
 */
export async function rewriteMetadata(input: PdfInput, edit: MetadataEdit, ctx: OpContext = {}): Promise<Uint8Array> {
  const doc = await loadPdf(input);
  const infoRef = doc.context.trailerInfo.Info;
  if (infoRef) doc.context.trailerInfo.Info = undefined;
  doc.catalog.delete(PDFName.of('Metadata'));
  // pdf-lib tự tạo lại Info khi gọi setX; trường rỗng thì không đặt.
  if (edit.title.trim()) doc.setTitle(edit.title.trim());
  if (edit.author.trim()) doc.setAuthor(edit.author.trim());
  if (edit.subject.trim()) doc.setSubject(edit.subject.trim());
  if (edit.keywords.trim()) doc.setKeywords(edit.keywords.split(',').map((k) => k.trim()).filter(Boolean));
  throwIfAborted(ctx.signal);
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function assertPages(pages: number[], total: number) {
  if (pages.length === 0) throw new DocToolError('Chưa chọn trang nào.');
  const bad = pages.find((p) => !Number.isInteger(p) || p < 0 || p >= total);
  if (bad !== undefined) throw new DocToolError(`Trang ${bad + 1} không tồn tại (file có ${total} trang).`);
}
