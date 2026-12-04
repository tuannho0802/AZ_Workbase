import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { fontStackFor, parseUploadedFontKey, sharedFontFamilyName } from './fonts';
import { ViCoverageTag } from '@/components/user-settings/FontSettings';

describe('khoá font dùng chung (GĐ E #10)', () => {
  it('shared:<id> -> font-family riêng, có font dự phòng', () => {
    expect(parseUploadedFontKey('shared:3')).toEqual({ kind: 'shared', id: 3 });
    expect(parseUploadedFontKey('custom:7')).toEqual({ kind: 'custom', id: 7 });
    expect(parseUploadedFontKey('inter')).toBeNull();
    expect(parseUploadedFontKey('shared:abc')).toBeNull();
    expect(fontStackFor('shared:3')).toContain(`'${sharedFontFamilyName(3)}'`);
    expect(fontStackFor('shared:3')).toContain('Arial');
  });
});

describe('nhãn kiểm tra tiếng Việt (GĐ E #12)', () => {
  it('đủ dấu -> nhãn xanh', () => {
    render(<ViCoverageTag coverage={100} missing="" />);
    expect(screen.getByText('Đủ dấu tiếng Việt')).toBeTruthy();
  });
  it('thiếu -> đếm đúng số ký tự (theo ký tự Unicode, không theo byte)', () => {
    render(<ViCoverageTag coverage={76} missing="ặẫợ" />);
    expect(screen.getByText('Thiếu 3 ký tự tiếng Việt')).toBeTruthy();
  });
  it('font cũ chưa kiểm tra -> "Chưa kiểm tra" + nút Kiểm tra lại (khi có onCheck)', () => {
    const { rerender } = render(<ViCoverageTag coverage={null} />);
    expect(screen.getByText('Chưa kiểm tra tiếng Việt')).toBeTruthy();
    expect(screen.queryByText('Kiểm tra lại')).toBeNull();
    rerender(<ViCoverageTag coverage={null} onCheck={() => {}} />);
    expect(screen.getByText('Kiểm tra lại')).toBeTruthy();
  });
});
