import * as fs from 'fs';
import * as path from 'path';
import { BadRequestException } from '@nestjs/common';
import { checkVietnameseCoverage } from './font-coverage';
import { VIETNAMESE_CHARS } from './user-preferences.constants';

const fx = (n: string) => fs.readFileSync(path.join(__dirname, '__fixtures__', n));

describe('Kiểm tra đủ dấu tiếng Việt (#12)', () => {
  it('bộ ký tự chuẩn = 134 (67 thường + 67 hoa), dạng NFC, không trùng', () => {
    expect(VIETNAMESE_CHARS).toHaveLength(134);
    expect(new Set(VIETNAMESE_CHARS).size).toBe(134);
    for (const c of VIETNAMESE_CHARS) expect(c.normalize('NFC')).toBe(c);
    expect(VIETNAMESE_CHARS).toEqual(expect.arrayContaining(['ặ', 'Ặ', 'đ', 'Đ', 'ữ', 'Ỹ']));
  });
  it('font đủ dấu -> 100%, không thiếu ký tự', () => {
    expect(checkVietnameseCoverage(fx('vi-full.ttf'))).toEqual({ viCoverage: 100, viMissing: '' });
  });
  it('font Latin thuần -> < 100% và liệt kê đúng ký tự thiếu (có à vì font có, không có ặ)', () => {
    const r = checkVietnameseCoverage(fx('latin-only.ttf'));
    expect(r.viCoverage).toBe(Math.floor((32 / 134) * 100));
    expect(r.viMissing).toContain('ặ');
    expect(r.viMissing).not.toContain('à');
    expect([...r.viMissing]).toHaveLength(102);
  });
  it('file hỏng -> 400', () => {
    expect(() => checkVietnameseCoverage(Buffer.from('wOF2-hong-hoan-toan'))).toThrow(BadRequestException);
  });
});
