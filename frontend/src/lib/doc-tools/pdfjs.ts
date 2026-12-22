/**
 * pdf.js (Apache-2.0) - chỉ tải khi người dùng mở công cụ cần RENDER hoặc ĐỌC CHỮ PDF (PDF -> ảnh, PDF -> Word/TXT,
 * OCR PDF scan). Bộ giải mã ảnh scan (JBIG2/JPEG2000, WebAssembly) tải từ CDN theo nhu cầu - xem `cdn.ts`.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PDFJS_CMAP_URL, PDFJS_ICC_URL, PDFJS_STANDARD_FONT_URL, PDFJS_WASM_URL } from './cdn';
import { DocToolAbortError, DocToolError, throwIfAborted } from './errors';

// Bản "legacy" của PDF.js: kèm polyfill (vd `Map.prototype.getOrInsertComputed` mà bản thường dùng thẳng - Chrome 143
// chưa có) -> chạy được trên trình duyệt phổ biến của nhân viên, không chỉ bản mới nhất. Nặng hơn ~13%.
type PdfjsModule = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfjsModule> | null = null;

export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjsPromise ??= (import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<PdfjsModule>)
    .then((pdfjs) => {
      if (!pdfjs.GlobalWorkerOptions.workerPort && typeof Worker !== 'undefined') {
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL('./pdfjs.worker.ts', import.meta.url), { type: 'module', name: 'az-doc-tools-pdfjs' });
      }
      return pdfjs;
    })
    .catch((e) => {
      pdfjsPromise = null; // cho phép thử lại (vd mất mạng lúc tải chunk)
      throw e;
    });
  return pdfjsPromise;
}

/** Mở PDF để đọc. Nhớ gọi `closePdf(doc)` khi xong (giải phóng bộ nhớ worker). */
export async function openPdf(bytes: Uint8Array, name: string, signal?: AbortSignal): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs();
  throwIfAborted(signal);
  const task = pdfjs.getDocument({
    data: bytes,
    wasmUrl: PDFJS_WASM_URL,
    cMapUrl: PDFJS_CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_STANDARD_FONT_URL,
    iccUrl: PDFJS_ICC_URL,
    // Chỉ đọc/render: không bật XFA. JavaScript nhúng trong PDF không chạy (không dùng pdf.scripting).
    enableXfa: false,
  });
  const onAbort = () => void task.destroy();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return await task.promise;
  } catch (e) {
    if (signal?.aborted) throw new DocToolAbortError();
    const n = (e as { name?: string })?.name;
    if (n === 'PasswordException') throw new DocToolError(`"${name}" có mật khẩu. Gỡ mật khẩu rồi thử lại.`);
    if (n === 'InvalidPDFException') throw new DocToolError(`"${name}" bị hỏng hoặc không phải PDF.`);
    throw e;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Đóng PDF đã mở, giải phóng bộ nhớ ở worker (pdf.js v6: qua loadingTask). Không ném lỗi. */
export function closePdf(doc: PDFDocumentProxy): void {
  void doc.loadingTask.destroy().catch(() => undefined);
}

export interface RenderOptions {
  /** Độ phân giải (điểm ảnh/inch). 150 = đọc tốt, 300 = in/OCR. */
  dpi: number;
  format: 'png' | 'jpeg';
  quality?: number;
}

/** Giới hạn số điểm ảnh 1 trang (≈ 40 MP) để không làm sập tab trên điện thoại. */
const MAX_PIXELS = 40_000_000;

/** Render 1 trang ra canvas (đã giới hạn kích thước). Gọi `releaseCanvas` sau khi dùng. */
export async function renderPageToCanvas(doc: PDFDocumentProxy, pageIndex: number, dpi: number, signal?: AbortSignal): Promise<HTMLCanvasElement> {
  throwIfAborted(signal);
  const page = await doc.getPage(pageIndex + 1);
  try {
    let scale = dpi / 72;
    const base = page.getViewport({ scale: 1 });
    const pixels = base.width * base.height * scale * scale;
    if (pixels > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const task = page.render({ canvas, viewport, background: '#ffffff' });
    const onAbort = () => task.cancel();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await task.promise;
    } catch (e) {
      releaseCanvas(canvas);
      if (signal?.aborted) throw new DocToolAbortError();
      throw e;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
    return canvas;
  } finally {
    page.cleanup();
  }
}

export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

export function canvasToBytes(canvas: HTMLCanvasElement, format: 'png' | 'jpeg', quality = 0.9): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new DocToolError('Không tạo được ảnh (máy hết bộ nhớ?).'));
        blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
      },
      format === 'png' ? 'image/png' : 'image/jpeg',
      quality,
    );
  });
}

interface TextItemLike {
  str: string;
  hasEOL?: boolean;
  transform: number[];
  height: number;
}

/**
 * Gom text item của 1 trang thành các đoạn: xuống dòng theo `hasEOL`, tách đoạn khi khoảng cách dòng lớn (> 1,6 lần
 * cỡ chữ). Thuần - test được không cần pdf.js.
 */
export function itemsToParagraphs(items: TextItemLike[]): string[] {
  const paragraphs: string[] = [];
  let current = '';
  let lastY: number | null = null;
  let lastH = 0;
  for (const it of items) {
    const y = it.transform?.[5] ?? 0;
    const h = Math.abs(it.height || it.transform?.[3] || 0);
    if (lastY !== null && it.str.trim() && Math.abs(lastY - y) > Math.max(h, lastH, 1) * 1.6 && current.trim()) {
      paragraphs.push(current.trim());
      current = '';
    }
    current += it.str;
    if (it.hasEOL) current += '\n';
    if (it.str.trim()) {
      lastY = y;
      lastH = h;
    }
  }
  if (current.trim()) paragraphs.push(current.trim());
  // Dòng trong 1 đoạn: nối lại bằng khoảng trắng (PDF ngắt dòng theo khổ giấy, không phải ngắt đoạn thật).
  return paragraphs.map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join(' ').replace(/\s{2,}/g, ' '));
}

/** Đọc chữ các trang chọn. Trang không có lớp chữ (ảnh scan) trả mảng rỗng - gợi ý dùng OCR. */
export async function extractParagraphs(
  doc: PDFDocumentProxy,
  pages: number[],
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<{ page: number; paragraphs: string[] }[]> {
  const out: { page: number; paragraphs: string[] }[] = [];
  for (let k = 0; k < pages.length; k++) {
    throwIfAborted(signal);
    const page = await doc.getPage(pages[k] + 1);
    const content = await page.getTextContent();
    out.push({ page: pages[k] + 1, paragraphs: itemsToParagraphs(content.items.filter((i): i is (typeof i & TextItemLike) => 'str' in i)) });
    page.cleanup();
    onProgress?.(k + 1, pages.length);
  }
  return out;
}
