/**
 * Web Worker cho thao tác pdf-lib: gộp/tách/xoay file lớn không làm đơ giao diện, và "Huỷ" = terminate worker
 * (dừng ngay, kể cả khi pdf-lib đang chạy giữa chừng). Mỗi việc 1 worker, xong là đóng.
 */
import { DocToolError } from './errors';
import { dispatchPdfOp } from './pdf-ops-dispatch';
import { transferablesOf } from './transfer';
import type { PdfOpRequest, PdfWorkerMessage } from './pdf-ops-protocol';

// Không dùng `/// <reference lib="webworker" />`: nó làm bẩn kiểu global của cả dự án (window/self).
interface WorkerScope {
  postMessage(msg: unknown, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<PdfOpRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;
const post = (msg: PdfWorkerMessage, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

scope.onmessage = async (e) => {
  try {
    const result = await dispatchPdfOp(e.data, { onProgress: (done, total) => post({ type: 'progress', done, total }) });
    post({ type: 'result', result }, transferablesOf(result));
  } catch (err) {
    post({
      type: 'error',
      userMessage: err instanceof DocToolError ? err.userMessage : undefined,
      message: String((err as Error)?.message ?? err),
    });
  }
};
