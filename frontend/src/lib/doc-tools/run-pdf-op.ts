import { DocToolAbortError, DocToolError, throwIfAborted } from './errors';
import { transferablesOf } from './transfer';
import type { ImageInput, ImagePageOptions, MergeItem, MetadataEdit, PageNumberOptions, PdfInfo, PdfInput } from './pdf-ops';
import type { PdfOpRequest, PdfOpResult, PdfWorkerMessage } from './pdf-ops-protocol';

export interface RunOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

function createWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./pdf-ops.worker.ts', import.meta.url), { type: 'module', name: 'az-doc-tools-pdf' });
  } catch {
    return null;
  }
}

/**
 * Chạy thao tác PDF trong Web Worker riêng (huỷ được tức thì). Trình duyệt không tạo được worker -> chạy ở luồng chính.
 * ⚠️ Byte đầu vào được TRANSFER sang worker -> sau lời gọi, các Uint8Array trong `req` bị vô hiệu: luôn đọc lại từ File.
 */
export async function runPdfOp(req: PdfOpRequest, opts: RunOptions = {}): Promise<PdfOpResult> {
  throwIfAborted(opts.signal);
  const worker = createWorker();
  if (!worker) {
    const { dispatchPdfOp } = await import('./pdf-ops-dispatch');
    return dispatchPdfOp(req, opts);
  }
  return new Promise<PdfOpResult>((resolve, reject) => {
    const finish = () => {
      worker.terminate();
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      finish();
      reject(new DocToolAbortError());
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = (e: MessageEvent<PdfWorkerMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        opts.onProgress?.(msg.done, msg.total);
        return;
      }
      finish();
      if (msg.type === 'result') resolve(msg.result);
      else reject(msg.userMessage ? new DocToolError(msg.userMessage) : new Error(msg.message));
    };
    worker.onerror = (e) => {
      finish();
      reject(new Error(e.message || 'Worker lỗi'));
    };
    worker.postMessage(req, transferablesOf(req));
  });
}

/** Các hàm gọi gọn có kiểu trả về cụ thể. */
export const pdfOps = {
  info: (input: PdfInput, o?: RunOptions) => runPdfOp({ op: 'info', input }, o) as Promise<PdfInfo>,
  merge: (items: MergeItem[], imageOpts: ImagePageOptions, o?: RunOptions) => runPdfOp({ op: 'merge', items, imageOpts }, o) as Promise<Uint8Array>,
  imagesToPdf: (images: ImageInput[], imageOpts: ImagePageOptions, o?: RunOptions) => runPdfOp({ op: 'imagesToPdf', images, imageOpts }, o) as Promise<Uint8Array>,
  extract: (input: PdfInput, pages: number[], o?: RunOptions) => runPdfOp({ op: 'extract', input, pages }, o) as Promise<Uint8Array>,
  splitEach: (input: PdfInput, pages: number[], o?: RunOptions) => runPdfOp({ op: 'splitEach', input, pages }, o) as Promise<{ page: number; bytes: Uint8Array }[]>,
  splitEvery: (input: PdfInput, size: number, o?: RunOptions) => runPdfOp({ op: 'splitEvery', input, size }, o) as Promise<{ from: number; to: number; bytes: Uint8Array }[]>,
  rotate: (input: PdfInput, pages: number[], angle: 90 | 180 | 270, o?: RunOptions) => runPdfOp({ op: 'rotate', input, pages, angle }, o) as Promise<Uint8Array>,
  remove: (input: PdfInput, pages: number[], o?: RunOptions) => runPdfOp({ op: 'remove', input, pages }, o) as Promise<Uint8Array>,
  pageNumbers: (input: PdfInput, opts: PageNumberOptions, o?: RunOptions) => runPdfOp({ op: 'pageNumbers', input, opts }, o) as Promise<Uint8Array>,
  metadata: (input: PdfInput, edit: MetadataEdit, o?: RunOptions) => runPdfOp({ op: 'metadata', input, edit }, o) as Promise<Uint8Array>,
};

/** Đọc File thành PdfInput MỚI (mỗi lần gọi 1 buffer riêng - an toàn để transfer sang worker). */
export async function pdfInputOf(file: File): Promise<PdfInput> {
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}
