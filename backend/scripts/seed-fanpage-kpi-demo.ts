/**
 * CHỈ DÙNG CHO MÁY LOCAL - seed dữ liệu để bấm thử trang Báo cáo KPI Fanpage.
 *
 * Tạo (nếu chưa có):
 *  - 1 tài khoản Admin (Root) để đăng nhập:  email kpi-admin@azworkbase.local / mật khẩu KpiDemo@2026
 *  - 4 nhân viên phụ trách Page: Ngọc Anh, Thanh Thảo, Đỗ Thị Quỳnh Anh, Thúy Vy (mật khẩu giống trên)
 *  - 4 Page Facebook trong module Fanpage: GIÁ VÀNG (link thật) + 3 Page mẫu
 * Số liệu KPI KHÔNG ghi thẳng vào DB ở đây: chạy tiếp `npm run kpi:bot-demo` để gửi qua API của bot, đúng đường đi thật.
 *
 * Cách chạy:  npm run seed:fanpage-kpi-demo
 */
import * as bcrypt from 'bcrypt';
import { AppDataSource } from '../src/database/data-source';

export const DEMO_PASSWORD = 'KpiDemo@2026';

const OWNERS = [
  { code: 'KPI001', email: 'ngocanh@azworkbase.local', name: 'Ngọc Anh' },
  { code: 'KPI002', email: 'thanhthao@azworkbase.local', name: 'Thanh Thảo' },
  {
    code: 'KPI003',
    email: 'quynhanh@azworkbase.local',
    name: 'Đỗ Thị Quỳnh Anh',
  },
  { code: 'KPI004', email: 'thuyvy@azworkbase.local', name: 'Thúy Vy' },
];

export const DEMO_PAGES = [
  {
    name: 'GIÁ VÀNG',
    url: 'https://www.facebook.com/profile.php?id=61595827100074',
    ownerEmail: 'ngocanh@azworkbase.local',
  },
  {
    name: 'Page mẫu 1',
    url: 'https://www.facebook.com/page-mau-1-demo',
    ownerEmail: 'thanhthao@azworkbase.local',
  },
  {
    name: 'Page mẫu 2',
    url: 'https://www.facebook.com/page-mau-2-demo',
    ownerEmail: 'quynhanh@azworkbase.local',
  },
  {
    name: 'Page mẫu 3',
    url: 'https://www.facebook.com/page-mau-3-demo',
    ownerEmail: 'thuyvy@azworkbase.local',
  },
];

async function upsertUser(
  code: string,
  email: string,
  name: string,
  role: string,
  root: boolean,
  hash: string,
): Promise<number> {
  const found = await AppDataSource.query(
    'SELECT id FROM users WHERE email = ?',
    [email],
  );
  if (found.length) return found[0].id;
  const r = await AppDataSource.query(
    `INSERT INTO users (employee_code, email, password, name, role, is_root_admin, is_active, approval_status, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?, 1, 'approved', 0)`,
    [code, email, hash, name, role, root ? 1 : 0],
  );
  return r.insertId;
}

async function main() {
  if (
    process.env.DB_CA_CERT ||
    (process.env.DB_HOST &&
      !['localhost', '127.0.0.1'].includes(process.env.DB_HOST))
  ) {
    throw new Error('Từ chối chạy: seed demo chỉ dành cho DB local.');
  }
  await AppDataSource.initialize();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const adminId = await upsertUser(
    'KPIADM',
    'kpi-admin@azworkbase.local',
    'Admin KPI (demo)',
    'admin',
    true,
    hash,
  );
  const ownerIds = new Map<string, number>();
  for (const o of OWNERS)
    ownerIds.set(
      o.email,
      await upsertUser(o.code, o.email, o.name, 'employee', false, hash),
    );

  const [fb] = await AppDataSource.query(
    "SELECT id FROM fanpage_platforms WHERE name = 'Facebook'",
  );
  if (!fb)
    throw new Error('Chưa có nền tảng Facebook - hãy chạy migration trước.');

  for (const p of DEMO_PAGES) {
    const ownerId = ownerIds.get(p.ownerEmail)!;
    const found = await AppDataSource.query(
      'SELECT id FROM fanpages WHERE url = ?',
      [p.url],
    );
    let pageId: number;
    if (found.length) pageId = found[0].id;
    else {
      const r = await AppDataSource.query(
        'INSERT INTO fanpages (platform_id, name, url, owner_id, created_by_id) VALUES (?, ?, ?, ?, ?)',
        [fb.id, p.name, p.url, ownerId, adminId],
      );
      pageId = r.insertId;
    }
    await AppDataSource.query(
      'INSERT IGNORE INTO fanpage_owners (fanpage_id, user_id) VALUES (?, ?)',
      [pageId, ownerId],
    );
  }

  console.log(
    'Xong seed: 1 Admin, 4 nhân viên, 4 Page Facebook. Tiếp theo: npm run start:dev rồi npm run kpi:bot-demo',
  );
  await AppDataSource.destroy();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
