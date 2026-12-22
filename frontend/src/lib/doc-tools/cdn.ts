/**
 * Tài nguyên NẶNG của Công cụ tài liệu (model OCR, lõi WebAssembly, bộ giải mã ảnh trong PDF) tải từ CDN jsDelivr,
 * KHÔNG phục vụ từ server AZ Workbase và KHÔNG nằm trong bundle. Chỉ tải khi người dùng mở đúng công cụ cần.
 * File của người dùng KHÔNG bao giờ gửi đi đâu: CDN chỉ trả file tĩnh về trình duyệt.
 *
 * ⚠️ Phiên bản PHẢI trùng đúng bản trong package.json (test `cdn.test.ts` kiểm tra) - lệch bản thì worker/lõi wasm
 * không khớp API của thư viện. Nâng `pdfjs-dist`/`tesseract.js` -> sửa hằng số ở đây cùng lúc.
 * CSP (next.config.js) cho phép `https://cdn.jsdelivr.net` ở `script-src` + `connect-src` và `'wasm-unsafe-eval'`.
 */
export const PDFJS_VERSION = '6.5.438';
export const TESSERACT_VERSION = '7.0.0';
export const TESSERACT_CORE_VERSION = '7.0.0';

export const CDN_ORIGIN = 'https://cdn.jsdelivr.net';

const PDFJS_BASE = `${CDN_ORIGIN}/npm/pdfjs-dist@${PDFJS_VERSION}`;
/** Bộ giải mã JBIG2/JPEG2000 (ảnh scan trong PDF) + màu ICC - pdf.js tự tải khi trang có loại ảnh đó. */
export const PDFJS_WASM_URL = `${PDFJS_BASE}/wasm/`;
export const PDFJS_CMAP_URL = `${PDFJS_BASE}/cmaps/`;
export const PDFJS_STANDARD_FONT_URL = `${PDFJS_BASE}/standard_fonts/`;
export const PDFJS_ICC_URL = `${PDFJS_BASE}/iccs/`;

export const TESSERACT_WORKER_URL = `${CDN_ORIGIN}/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`;
export const TESSERACT_CORE_URL = `${CDN_ORIGIN}/npm/tesseract.js-core@${TESSERACT_CORE_VERSION}`;
/**
 * Model ngôn ngữ: để Tesseract.js tự lấy bản "best_int" của gói `@tesseract.js-data/<lang>` trên jsDelivr (chế độ LSTM),
 * tức `${CDN_ORIGIN}/npm/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz` (~1,4 MB). Lưu cache IndexedDB của
 * trình duyệt sau lần tải đầu.
 */
export const TESSERACT_LANG_EXAMPLE_URL = `${CDN_ORIGIN}/npm/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz`;
