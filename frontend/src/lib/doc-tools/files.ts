/**
 * Kiểm tra file đầu vào của Công cụ tài liệu - chạy hoàn toàn trên trình duyệt, không gửi file đi đâu.
 * Kiểm tra theo ĐUÔI + CHỮ KÝ ĐẦU FILE (magic bytes), không tin MIME do trình duyệt đoán (Windows hay báo sai/để trống).
 */

export type DocFileKind = 'pdf' | 'image' | 'docx' | 'xlsx' | 'csv';

export const MB = 1024 * 1024;

/** Giới hạn mặc định: đủ cho giấy tờ văn phòng, tránh treo tab trên máy yếu/điện thoại. */
export const DEFAULT_LIMITS = {
  maxFileSize: 50 * MB,
  maxTotalSize: 150 * MB,
  maxFiles: 30,
} as const;

export interface FileLimits {
  maxFileSize: number;
  maxTotalSize: number;
  maxFiles: number;
}

const EXT_KIND: Record<string, DocFileKind> = {
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  bmp: 'image',
  docx: 'docx',
  xlsx: 'xlsx',
  csv: 'csv',
};

export const KIND_LABEL: Record<DocFileKind, string> = {
  pdf: 'PDF',
  image: 'ảnh (PNG, JPG, WEBP, BMP)',
  docx: 'Word (.docx)',
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV',
};

/** Thuộc tính `accept` của ô chọn file cho từng loại. */
export const KIND_ACCEPT: Record<DocFileKind, string> = {
  pdf: '.pdf,application/pdf',
  image: '.png,.jpg,.jpeg,.webp,.bmp,image/png,image/jpeg,image/webp,image/bmp',
  docx: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: '.csv,text/csv',
};

export const acceptFor = (kinds: readonly DocFileKind[]) => kinds.map((k) => KIND_ACCEPT[k]).join(',');

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function kindFromName(name: string): DocFileKind | null {
  return EXT_KIND[extOf(name)] ?? null;
}

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

/** Đối chiếu chữ ký đầu file với loại đoán từ đuôi. */
export function sniffMatches(kind: DocFileKind, head: Uint8Array, name = ''): boolean {
  switch (kind) {
    case 'pdf': {
      // "%PDF-" có thể không nằm đúng byte 0 (một số máy scan chèn rác đầu file) - pdf.js/pdf-lib chấp nhận trong 1 KB đầu.
      const text = new TextDecoder('latin1').decode(head.subarray(0, 1024));
      return text.includes('%PDF-');
    }
    case 'image': {
      const ext = extOf(name);
      if (ext === 'png') return startsWith(head, [0x89, 0x50, 0x4e, 0x47]);
      if (ext === 'jpg' || ext === 'jpeg') return startsWith(head, [0xff, 0xd8, 0xff]);
      if (ext === 'webp') return startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8);
      if (ext === 'bmp') return startsWith(head, [0x42, 0x4d]);
      return false;
    }
    case 'docx':
    case 'xlsx':
      // OOXML = file ZIP ("PK\x03\x04"). File .doc/.xls đời cũ là OLE ("\xD0\xCF\x11\xE0") -> báo riêng.
      return startsWith(head, [0x50, 0x4b, 0x03, 0x04]);
    case 'csv':
      // CSV là văn bản: chỉ chặn file nhị phân rõ ràng (có byte 0 trong 1 KB đầu).
      return !head.subarray(0, 1024).includes(0);
  }
}

const isOleFile = (head: Uint8Array) => startsWith(head, [0xd0, 0xcf, 0x11, 0xe0]);

export const formatBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < MB) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB`;
};

export interface FileCheckResult {
  ok: boolean;
  kind?: DocFileKind;
  error?: string;
}

async function readHead(file: Blob, n = 1024): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, n).arrayBuffer());
}

/** Kiểm tra 1 file: đuôi được phép, không rỗng, không vượt cỡ, chữ ký khớp. */
export async function checkFile(file: File, allowed: readonly DocFileKind[], limits: FileLimits = DEFAULT_LIMITS): Promise<FileCheckResult> {
  const kind = kindFromName(file.name);
  const allowedText = allowed.map((k) => KIND_LABEL[k]).join(', ');
  if (!kind || !allowed.includes(kind)) {
    const ext = extOf(file.name);
    if ((ext === 'doc' && allowed.includes('docx')) || (ext === 'xls' && allowed.includes('xlsx'))) {
      return { ok: false, error: `"${file.name}" là định dạng Office đời cũ (.${ext}). Mở bằng Word/Excel rồi "Lưu thành" .${ext}x trước.` };
    }
    return { ok: false, error: `"${file.name}" không đúng loại. Công cụ này nhận: ${allowedText}.` };
  }
  if (file.size === 0) return { ok: false, error: `"${file.name}" rỗng (0 byte).` };
  if (file.size > limits.maxFileSize) {
    return { ok: false, error: `"${file.name}" nặng ${formatBytes(file.size)}, vượt giới hạn ${formatBytes(limits.maxFileSize)} mỗi file.` };
  }
  const head = await readHead(file);
  if (!sniffMatches(kind, head, file.name)) {
    if ((kind === 'docx' || kind === 'xlsx') && isOleFile(head)) {
      return { ok: false, error: `"${file.name}" thực chất là file Office đời cũ (.doc/.xls) đã đổi đuôi. Mở bằng Word/Excel rồi lưu lại dạng .${kind}.` };
    }
    return { ok: false, error: `"${file.name}" bị hỏng hoặc không phải file ${KIND_LABEL[kind]} thật (đuôi file không khớp nội dung).` };
  }
  return { ok: true, kind };
}

/** Kiểm tra cả danh sách (đã chọn + mới thêm): số lượng, tổng dung lượng. Trả về file hợp lệ + lỗi từng file. */
export async function checkFiles(
  incoming: File[],
  allowed: readonly DocFileKind[],
  existing: { size: number }[] = [],
  limits: FileLimits = DEFAULT_LIMITS,
): Promise<{ accepted: { file: File; kind: DocFileKind }[]; errors: string[] }> {
  const accepted: { file: File; kind: DocFileKind }[] = [];
  const errors: string[] = [];
  let count = existing.length;
  let total = existing.reduce((s, f) => s + f.size, 0);
  for (const file of incoming) {
    if (count >= limits.maxFiles) {
      errors.push(`Tối đa ${limits.maxFiles} file mỗi lần. Bỏ qua "${file.name}" và các file sau.`);
      break;
    }
    const r = await checkFile(file, allowed, limits);
    if (!r.ok || !r.kind) {
      errors.push(r.error ?? `"${file.name}" không hợp lệ.`);
      continue;
    }
    if (total + file.size > limits.maxTotalSize) {
      errors.push(`Tổng dung lượng vượt ${formatBytes(limits.maxTotalSize)}. Bỏ qua "${file.name}".`);
      continue;
    }
    accepted.push({ file, kind: r.kind });
    count += 1;
    total += file.size;
  }
  return { accepted, errors };
}

/** Bỏ đuôi + ký tự không hợp lệ trong tên file (giữ tiếng Việt có dấu). */
export function baseName(name: string): string {
  const i = name.lastIndexOf('.');
  const stem = (i > 0 ? name.slice(0, i) : name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();
  return stem || 'tai-lieu';
}

export function outputName(input: string, suffix: string, ext: string): string {
  return `${baseName(input)}${suffix ? `-${suffix}` : ''}.${ext}`;
}
