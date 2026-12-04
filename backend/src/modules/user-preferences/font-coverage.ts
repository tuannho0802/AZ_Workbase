import { BadRequestException, Logger } from '@nestjs/common';
import * as fontkit from 'fontkit';
import { VIETNAMESE_CHARS } from './user-preferences.constants';

const logger = new Logger('FontCoverage');

export interface FontCoverage {
  /** % ký tự tiếng Việt có dấu (134 ký tự) có trong font, 0-100 (làm tròn xuống - 100 nghĩa là đủ hết). */
  viCoverage: number;
  /** Các ký tự thiếu (nối liền, cắt ≤ 255 ký tự) - rỗng khi đủ. */
  viMissing: string;
}

/**
 * Kiểm font có đủ dấu tiếng Việt (#12) bằng `fontkit` (đọc TTF/OTF/WOFF/WOFF2). File đã giới hạn 2MB trước khi gọi.
 * File đúng "magic bytes" nhưng hỏng (không parse được) -> 400 như mọi file không hợp lệ khác.
 */
export function checkVietnameseCoverage(buf: Buffer): FontCoverage {
  const started = Date.now();
  let font: { hasGlyphForCodePoint(cp: number): boolean };
  try {
    const parsed = fontkit.create(buf) as unknown as { fonts?: unknown[]; hasGlyphForCodePoint?: unknown };
    // File .ttc (bộ nhiều font) -> lấy font đầu tiên.
    const first = Array.isArray(parsed.fonts) ? parsed.fonts[0] : parsed;
    if (!first || typeof (first as { hasGlyphForCodePoint?: unknown }).hasGlyphForCodePoint !== 'function') throw new Error('no font');
    font = first as typeof font;
  } catch {
    throw new BadRequestException('File font bị hỏng hoặc không đọc được');
  }
  const missing = VIETNAMESE_CHARS.filter((c) => !font.hasGlyphForCodePoint(c.codePointAt(0)!));
  const ms = Date.now() - started;
  if (ms > 500) logger.warn(`Kiểm tra tiếng Việt cho font mất ${ms}ms`);
  return {
    viCoverage: Math.floor(((VIETNAMESE_CHARS.length - missing.length) / VIETNAMESE_CHARS.length) * 100),
    viMissing: missing.join('').slice(0, 255),
  };
}
