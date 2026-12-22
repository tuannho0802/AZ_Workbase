/**
 * Chuẩn hoá ảnh trước khi đưa vào PDF: pdf-lib chỉ nhúng được PNG/JPEG và BỎ QUA hướng xoay EXIF (ảnh chụp điện
 * thoại sẽ bị nằm ngang). Ảnh cần sửa được vẽ lại qua canvas của trình duyệt - không thư viện, không gửi đi đâu.
 */
import { DocToolError } from './errors';
import { extOf } from './files';
import type { ImageInput } from './pdf-ops';

/** Đọc thẻ Orientation (1..8) trong EXIF của JPEG. Không có/không đọc được -> 1. */
export function readJpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (view.getUint8(offset) !== 0xff) return 1;
    const marker = view.getUint8(offset + 1);
    const len = view.getUint16(offset + 2);
    if (marker === 0xda || marker === 0xd9) return 1; // tới dữ liệu ảnh mà chưa thấy EXIF
    if (marker === 0xe1 && offset + 10 <= bytes.length && view.getUint32(offset + 4) === 0x45786966) {
      const tiff = offset + 10;
      if (tiff + 8 > bytes.length) return 1;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      if (ifd + 2 > bytes.length) return 1;
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > bytes.length) return 1;
        if (view.getUint16(e, little) === 0x0112) {
          const v = view.getUint16(e + 8, little);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    offset += 2 + len;
  }
  return 1;
}

/** Ảnh lớn hơn ngưỡng này (cạnh dài) sẽ thu nhỏ khi phải vẽ lại, tránh tràn bộ nhớ canvas trên điện thoại. */
const MAX_CANVAS_EDGE = 8000;

async function redraw(file: Blob, name: string, asJpeg: boolean): Promise<ImageInput> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new DocToolError(`Trình duyệt không đọc được ảnh "${name}".`);
  }
  const scale = Math.min(1, MAX_CANVAS_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new DocToolError('Trình duyệt không hỗ trợ vẽ ảnh (canvas).');
  if (asJpeg) {
    g.fillStyle = '#fff'; // JPEG không có nền trong suốt
    g.fillRect(0, 0, w, h);
  }
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, asJpeg ? 'image/jpeg' : 'image/png', 0.92));
  canvas.width = canvas.height = 0;
  if (!blob) throw new DocToolError(`Không chuyển được ảnh "${name}".`);
  return { name, bytes: new Uint8Array(await blob.arrayBuffer()), type: asJpeg ? 'jpeg' : 'png' };
}

export async function normalizeImage(file: File): Promise<ImageInput> {
  const ext = extOf(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === 'png') return { name: file.name, bytes, type: 'png' };
  if (ext === 'jpg' || ext === 'jpeg') {
    return readJpegOrientation(bytes) === 1 ? { name: file.name, bytes, type: 'jpeg' } : redraw(file, file.name, true);
  }
  // WEBP/BMP: ảnh chụp -> JPEG cho nhẹ; BMP (thường là ảnh chụp màn hình, nét chữ) -> PNG để không nhoè.
  return redraw(file, file.name, ext === 'webp');
}
