import * as fs from 'fs';
import * as path from 'path';

/**
 * Công cụ tài liệu (`/cong-cu-tai-lieu`): KHÔNG có API (file xử lý trong trình duyệt), nên `document_tools.use` chỉ
 * gate ở FE. Hợp đồng: key được seed cho MỌI role, có nhãn ở trang Phân quyền, và menu + route guard FE dùng đúng key.
 */
describe('Công cụ tài liệu: hợp đồng permission', () => {
  const repo = path.resolve(__dirname, '../../../..');
  const read = (p: string) => fs.readFileSync(path.join(repo, p), 'utf8');

  it('migration seed document_tools.use cho mọi role (không lọc theo code role)', () => {
    const dir = path.join(repo, 'backend/src/database/migrations');
    const files = fs
      .readdirSync(dir)
      .filter((f) => /SeedDocumentToolsPermission/.test(f));
    expect(files).toHaveLength(1);
    const seed = fs.readFileSync(path.join(dir, files[0]), 'utf8');
    expect(seed).toContain(
      "('document_tools.use', 'document_tools', 'use', FALSE",
    );
    expect(seed).toMatch(
      /FROM roles r, permissions p\s+WHERE p\.key = 'document_tools\.use'/,
    );
    expect(seed).not.toMatch(/r\.code/);
  });

  it('FE: có nhãn resource, menu và trang dùng cùng key', () => {
    expect(read('frontend/src/lib/permissions/resource-labels.ts')).toMatch(
      /\bdocument_tools\s*:/,
    );
    expect(read('frontend/src/lib/nav-config.tsx')).toMatch(
      /key: 'cong-cu-tai-lieu'[\s\S]*?permission: 'document_tools\.use'/,
    );
    expect(read('frontend/src/lib/doc-tools/tools.ts')).toContain(
      "DOC_TOOLS_PERMISSION = 'document_tools.use'",
    );
  });
});
