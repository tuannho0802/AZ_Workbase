import { zipSync, strToU8 } from 'fflate';

/** Tải 1 file về máy người dùng (tạo link tạm, không qua server). */
export function saveBlob(data: Blob | Uint8Array | string, fileName: string, mime = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? data : (data as BlobPart)], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari cần URL sống thêm 1 nhịp sau click mới bắt đầu tải.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const PDF_MIME = 'application/pdf';
export const ZIP_MIME = 'application/zip';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const TXT_MIME = 'text/plain;charset=utf-8';

/**
 * Đóng gói nhiều file thành 1 ZIP (không nén lại PDF/ảnh vốn đã nén - level 0 cho nhanh).
 * Tên trùng được tự đánh số "(2)" để không file nào bị ghi đè trong ZIP.
 */
export function makeZip(files: { name: string; data: Uint8Array | string }[]): Uint8Array {
  const used = new Map<string, number>();
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const f of files) {
    let name = f.name;
    const n = used.get(name.toLowerCase()) ?? 0;
    used.set(name.toLowerCase(), n + 1);
    if (n > 0) {
      const i = name.lastIndexOf('.');
      name = i > 0 ? `${name.slice(0, i)} (${n + 1})${name.slice(i)}` : `${name} (${n + 1})`;
    }
    const data = typeof f.data === 'string' ? strToU8(f.data) : f.data;
    entries[name] = [data, { level: typeof f.data === 'string' ? 6 : 0 }];
  }
  return zipSync(entries);
}

/** Thêm BOM để Notepad/Excel trên Windows đọc đúng tiếng Việt UTF-8. */
export const withBom = (text: string) => `\ufeff${text}`;
