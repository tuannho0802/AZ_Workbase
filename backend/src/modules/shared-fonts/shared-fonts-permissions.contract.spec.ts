import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { SharedFontsController } from './shared-fonts.controller';

/**
 * Font dùng chung (GĐ E): xem/tải file = mọi người đăng nhập (không gắn quyền); quản lý = `shared_fonts.manage`.
 * Key phải được seed bằng migration và có nhãn ở trang Phân quyền.
 */
describe('Font dùng chung: hợp đồng permission', () => {
  const proto = SharedFontsController.prototype as unknown as Record<string, object>;
  const k = (n: string) => Reflect.getMetadata(PERMISSION_KEY, proto[n]) as string | undefined;

  it('xem danh sách + tải file: không cần quyền; upload/đổi tên/xoá/đếm người dùng: shared_fonts.manage', () => {
    expect(k('list')).toBeUndefined();
    expect(k('file')).toBeUndefined();
    for (const n of ['usage', 'upload', 'rename', 'remove']) expect(k(n)).toBe('shared_fonts.manage');
  });

  it('key đã seed trong migration (role admin) và có nhãn resource ở FE', () => {
    const dir = path.resolve(__dirname, '../../database/migrations');
    const seed = fs
      .readdirSync(dir)
      .filter((f) => /AddFontCoverageAndSharedFonts/.test(f))
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n');
    expect(seed).toContain("'shared_fonts.manage'");
    expect(seed).toMatch(/r\.code = 'admin'/);
    const labels = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/lib/permissions/resource-labels.ts'), 'utf8');
    expect(labels).toMatch(/\bshared_fonts\s*:/);
  });
});
