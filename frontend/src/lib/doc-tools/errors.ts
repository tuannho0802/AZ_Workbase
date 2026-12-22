/** Lỗi đã có thông điệp tiếng Việt cho người dùng (hiện nguyên văn). Lỗi khác -> thông điệp chung. */
export class DocToolError extends Error {
  readonly userMessage: string;
  constructor(userMessage: string) {
    super(userMessage);
    this.name = 'DocToolError';
    this.userMessage = userMessage;
  }
}

/** Người dùng bấm Huỷ / đổi file giữa chừng - không coi là lỗi, không hiện thông báo đỏ. */
export class DocToolAbortError extends Error {
  constructor() {
    super('Đã huỷ');
    this.name = 'AbortError';
  }
}

export const isAbortError = (e: unknown) =>
  e instanceof DocToolAbortError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AbortError');

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DocToolAbortError();
}

/** Thông điệp hiển thị cho 1 lỗi bất kỳ (kể cả lỗi chuyển qua Web Worker chỉ còn `message`). */
export function toUserMessage(e: unknown): string {
  if (e instanceof DocToolError) return e.userMessage;
  const msg = typeof e === 'object' && e !== null ? String((e as { message?: unknown }).message ?? '') : String(e ?? '');
  if (/encrypt/i.test(msg)) return 'File PDF có mật khẩu hoặc bị khoá chỉnh sửa. Gỡ mật khẩu (mở bằng trình xem PDF, in ra PDF mới) rồi thử lại.';
  if (/Failed to parse|Invalid PDF|No PDF header|InvalidPDF/i.test(msg)) return 'File PDF bị hỏng hoặc không đọc được.';
  if (/out of memory|allocation failed|Array buffer allocation/i.test(msg)) return 'Máy không đủ bộ nhớ cho file này. Thử file nhỏ hơn hoặc ít trang hơn.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Không tải được thành phần xử lý (cần mạng ở lần dùng đầu). Kiểm tra kết nối; nếu mạng công ty chặn trang cdn.jsdelivr.net thì nhờ IT mở.';
  return 'Xử lý không thành công. Thử lại, hoặc thử với file khác.';
}
