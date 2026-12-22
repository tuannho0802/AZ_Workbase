/** Dữ liệu mẫu cho test Công cụ tài liệu (không phải file test - không bị vitest nhặt). */
import { PDFDocument, StandardFonts } from 'pdf-lib';

/** PNG 1x1 hợp lệ. */
export const PNG_1PX = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** PDF n trang, mỗi trang có chữ "P<i>" để kiểm tra thứ tự; trang i rộng 200+i pt để phân biệt. */
export async function makePdf(n: number, opts: { title?: string; author?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) {
    const page = doc.addPage([200 + i, 300]);
    page.drawText(`P${i}`, { x: 20, y: 150, size: 24, font });
  }
  if (opts.title) doc.setTitle(opts.title);
  if (opts.author) doc.setAuthor(opts.author);
  return doc.save();
}

export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

export function fileOf(bytes: Uint8Array | string, name: string, type = ''): File {
  return new File([bytes as BlobPart], name, { type });
}
