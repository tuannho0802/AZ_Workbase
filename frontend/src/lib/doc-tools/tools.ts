import type { DocFileKind } from './files';

export const DOC_TOOLS_PATH = '/cong-cu-tai-lieu';
export const DOC_TOOLS_PERMISSION = 'document_tools.use';

export type DocToolId =
  | 'gop-pdf'
  | 'tach-pdf'
  | 'xoay-xoa-trang'
  | 'danh-so-trang'
  | 'anh-sang-pdf'
  | 'pdf-sang-anh'
  | 'pdf-sang-word'
  | 'word-sang-pdf'
  | 'excel-sang-pdf'
  | 'ocr'
  | 'thong-tin-pdf';

export type DocToolCategory = 'pdf' | 'convert' | 'ocr';

export interface DocToolDef {
  id: DocToolId;
  title: string;
  description: string;
  category: DocToolCategory;
  accepts: readonly DocFileKind[];
  multiple: boolean;
  /** Ghi chú giới hạn hiện ngay trong công cụ. */
  note?: string;
  /** Lần đầu cần tải thêm thành phần từ mạng (vd model OCR) - hiện cảnh báo dung lượng. */
  downloadHint?: string;
  beta?: boolean;
}

export const CATEGORY_LABEL: Record<DocToolCategory, string> = {
  pdf: 'Sắp xếp & chỉnh PDF',
  convert: 'Chuyển đổi định dạng',
  ocr: 'Nhận dạng chữ & thông tin',
};

export const DOC_TOOLS: readonly DocToolDef[] = [
  {
    id: 'gop-pdf',
    title: 'Gộp PDF',
    description: 'Ghép nhiều PDF và ảnh thành 1 file, kéo sắp xếp thứ tự.',
    category: 'pdf',
    accepts: ['pdf', 'image'],
    multiple: true,
  },
  {
    id: 'tach-pdf',
    title: 'Tách / trích trang PDF',
    description: 'Lấy ra các trang cần, tách mỗi trang 1 file, hoặc chia đều N trang/file.',
    category: 'pdf',
    accepts: ['pdf'],
    multiple: false,
  },
  {
    id: 'xoay-xoa-trang',
    title: 'Xoay / xoá trang PDF',
    description: 'Xoay trang bị ngược, xoá trang thừa hoặc trang trắng.',
    category: 'pdf',
    accepts: ['pdf'],
    multiple: false,
  },
  {
    id: 'danh-so-trang',
    title: 'Đánh số trang',
    description: 'Thêm số trang (1, 1/10, Trang 1...) vào góc trên hoặc dưới.',
    category: 'pdf',
    accepts: ['pdf'],
    multiple: false,
  },
  {
    id: 'anh-sang-pdf',
    title: 'Ảnh → PDF',
    description: 'Gom ảnh chụp/scan (JPG, PNG, WEBP) thành 1 file PDF khổ A4 hoặc vừa ảnh.',
    category: 'convert',
    accepts: ['image'],
    multiple: true,
  },
  {
    id: 'pdf-sang-anh',
    title: 'PDF → Ảnh',
    description: 'Xuất từng trang PDF thành ảnh PNG/JPG (tải 1 ảnh hoặc file ZIP).',
    category: 'convert',
    accepts: ['pdf'],
    multiple: false,
  },
  {
    id: 'pdf-sang-word',
    title: 'PDF → Word / văn bản',
    description: 'Lấy chữ trong PDF ra file Word (.docx) hoặc .txt để sửa tiếp.',
    category: 'convert',
    accepts: ['pdf'],
    multiple: false,
    beta: true,
    note: 'Chỉ lấy CHỮ và ngắt đoạn; không giữ bảng, ảnh, cột, font. PDF scan (ảnh) không có chữ - dùng công cụ OCR.',
  },
  {
    id: 'word-sang-pdf',
    title: 'Word → PDF',
    description: 'Xem trước file .docx rồi lưu thành PDF bằng bộ in của trình duyệt.',
    category: 'convert',
    accepts: ['docx'],
    multiple: false,
    note: 'Bố cục gần giống Word nhưng không tuyệt đối (font máy bạn thiếu sẽ được thay, SmartArt/biểu đồ có thể không hiện).',
  },
  {
    id: 'excel-sang-pdf',
    title: 'Excel / CSV → PDF',
    description: 'In bảng tính ra PDF: chọn sheet, khổ ngang/dọc, lặp dòng tiêu đề mỗi trang.',
    category: 'convert',
    accepts: ['xlsx', 'csv'],
    multiple: false,
    note: 'Lấy giá trị đã lưu trong file (không tính lại công thức), không giữ màu ô/biểu đồ/ảnh.',
  },
  {
    id: 'ocr',
    title: 'Nhận dạng chữ (OCR)',
    description: 'Đọc chữ từ ảnh chụp hoặc PDF scan (tiếng Việt, tiếng Anh) ra văn bản sửa được.',
    category: 'ocr',
    accepts: ['image', 'pdf'],
    multiple: true,
    downloadHint: 'Lần đầu dùng sẽ tải khoảng 4-7 MB (bộ nhận dạng + dữ liệu ngôn ngữ) rồi lưu sẵn trên trình duyệt.',
    note: 'Độ chính xác tốt với ảnh rõ, thẳng, chữ in. Chữ viết tay, ảnh mờ/nghiêng sẽ sai nhiều. Mỗi trang mất vài giây.',
  },
  {
    id: 'thong-tin-pdf',
    title: 'Xem & xoá thông tin ẩn PDF',
    description: 'Xem tác giả, phần mềm, ngày tạo ẩn trong PDF; xoá hoặc sửa trước khi gửi ra ngoài.',
    category: 'ocr',
    accepts: ['pdf'],
    multiple: false,
  },
];

export const DOC_TOOL_IDS = DOC_TOOLS.map((t) => t.id);

export const findTool = (id: string | null | undefined): DocToolDef | undefined => DOC_TOOLS.find((t) => t.id === id);
