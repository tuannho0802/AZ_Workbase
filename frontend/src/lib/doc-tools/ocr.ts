/**
 * OCR bằng Tesseract.js (Apache-2.0): chạy WebAssembly trong Web Worker của trình duyệt. Thư viện (~60 KB) chỉ tải
 * khi mở công cụ OCR; lõi wasm (~3 MB) + model ngôn ngữ (~1,4 MB tiếng Việt) tải từ CDN ở lần dùng đầu rồi lưu cache.
 * Ảnh của người dùng KHÔNG rời khỏi máy.
 */
import { TESSERACT_CORE_URL, TESSERACT_WORKER_URL } from './cdn';
import { DocToolAbortError, DocToolError, throwIfAborted } from './errors';

export type OcrLang = 'vie' | 'eng' | 'vie+eng';

export const OCR_LANG_LABEL: Record<OcrLang, string> = {
  vie: 'Tiếng Việt',
  eng: 'Tiếng Anh',
  'vie+eng': 'Việt + Anh (chậm hơn)',
};

export interface OcrProgress {
  /** Mô tả bước hiện tại (tiếng Việt). */
  label: string;
  /** 0..1 của bước hiện tại. */
  progress: number;
}

const STATUS_LABEL: Record<string, string> = {
  'loading tesseract core': 'Đang tải bộ nhận dạng',
  'initializing tesseract': 'Đang khởi động bộ nhận dạng',
  'initialized tesseract': 'Đang khởi động bộ nhận dạng',
  'loading language traineddata': 'Đang tải dữ liệu ngôn ngữ',
  'loading language traineddata (from cache)': 'Đang nạp dữ liệu ngôn ngữ',
  'loaded language traineddata': 'Đang nạp dữ liệu ngôn ngữ',
  'initializing api': 'Đang chuẩn bị',
  'initialized api': 'Đang chuẩn bị',
  'recognizing text': 'Đang nhận dạng chữ',
};

export const ocrStatusLabel = (status: string) => STATUS_LABEL[status] ?? 'Đang xử lý';

export interface OcrSession {
  recognize(image: Blob | HTMLCanvasElement, signal?: AbortSignal): Promise<string>;
  terminate(): Promise<void>;
}

/** Lần đầu tải lõi + model qua mạng chậm vẫn đủ; quá thời gian này coi như mạng chặn CDN. */
export const OCR_LOAD_TIMEOUT_MS = 120_000;

export async function createOcrSession(lang: OcrLang, onProgress?: (p: OcrProgress) => void, signal?: AbortSignal): Promise<OcrSession> {
  const Tesseract = await import('tesseract.js');
  throwIfAborted(signal);
  // Tesseract.js KHÔNG reject khi worker không tải được script/lõi (vd mạng chặn CDN) - lỗi chỉ đi qua errorHandler,
  // còn createWorker treo mãi. Tự gom lỗi + hẹn giờ để người dùng nhận thông báo rõ ràng thay vì quay vô hạn.
  let failLoad: (e: Error) => void = () => undefined;
  const loadFailed = new Promise<never>((_, reject) => (failLoad = reject));
  loadFailed.catch(() => undefined); // lỗi đến SAU khi đã khởi động xong không được thành unhandled rejection
  const loadError = () => new DocToolError('Không tải được bộ nhận dạng chữ. Cần mạng ở lần dùng đầu; nếu mạng công ty chặn trang cdn.jsdelivr.net thì nhờ IT mở.');
  const workerPromise = Tesseract.createWorker(lang, Tesseract.OEM.LSTM_ONLY, {
    workerPath: TESSERACT_WORKER_URL,
    corePath: TESSERACT_CORE_URL,
    logger: (m: { status: string; progress: number }) => onProgress?.({ label: ocrStatusLabel(m.status), progress: m.progress ?? 0 }),
    errorHandler: () => failLoad(loadError()),
  });
  const timer = setTimeout(() => failLoad(loadError()), OCR_LOAD_TIMEOUT_MS);
  const onAbort = () => failLoad(new DocToolAbortError());
  signal?.addEventListener('abort', onAbort, { once: true });
  let worker: Awaited<typeof workerPromise>;
  try {
    worker = await Promise.race([workerPromise, loadFailed]);
  } catch (e) {
    // Worker có thể vẫn khởi động xong muộn -> đóng ngay khi đó để không rò bộ nhớ.
    void workerPromise.then((w) => w.terminate()).catch(() => undefined);
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  if (signal?.aborted) {
    await worker.terminate();
    throw new DocToolAbortError();
  }
  let terminated = false;
  const terminate = async () => {
    if (terminated) return;
    terminated = true;
    await worker.terminate();
  };
  return {
    async recognize(image, sig) {
      throwIfAborted(sig);
      // Huỷ giữa chừng: terminate worker (Tesseract không có lệnh dừng 1 ảnh) -> phiên này không dùng lại được nữa.
      const onAbort = () => void terminate();
      sig?.addEventListener('abort', onAbort, { once: true });
      try {
        const { data } = await worker.recognize(image);
        throwIfAborted(sig);
        return data.text ?? '';
      } catch (e) {
        if (sig?.aborted) throw new DocToolAbortError();
        throw e;
      } finally {
        sig?.removeEventListener('abort', onAbort);
      }
    },
    terminate,
  };
}

/** Văn bản OCR -> các đoạn (tách theo dòng trống), dòng trong đoạn nối bằng khoảng trắng. */
export function ocrTextToParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join(' '))
    .filter(Boolean);
}
