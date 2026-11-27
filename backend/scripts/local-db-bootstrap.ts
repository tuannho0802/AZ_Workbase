/**
 * CHỈ DÙNG CHO MÁY LOCAL (DB trống) - KHÔNG chạy lên production.
 *
 * Chuỗi migration hiện tại không chạy lại được từ DB trống (vd `AddAssignedDateColumn1776053695502` DROP 1 index
 * không tồn tại trên DB mới), vì DB thật được tạo dần qua nhiều đời. Script này dựng DB local như sau:
 *   1. Chạy lần lượt từng migration cũ; migration nào lỗi trên DB trống thì bỏ qua. Mọi migration được ghi là "đã chạy".
 *   2. Bù phần schema còn thiếu theo entity hiện tại (TypeORM synchronize).
 * Sau đó `npm run migration:run` chỉ còn chạy các migration MỚI.
 *
 * Cách chạy:  npm run db:local-bootstrap -- --skip=CreateFanpageKpiTables1786500000000
 * (`--skip` = để lại migration đó cho `migration:run` chạy thật, đúng như trên production.)
 */
import { DataSource } from 'typeorm';
import { AppDataSource } from '../src/database/data-source';

async function main() {
  const skip = new Set(
    process.argv
      .filter((a) => a.startsWith('--skip='))
      .flatMap((a) => a.slice('--skip='.length).split(','))
      .filter(Boolean),
  );
  if (
    process.env.DB_CA_CERT ||
    (process.env.DB_HOST &&
      !['localhost', '127.0.0.1'].includes(process.env.DB_HOST))
  ) {
    throw new Error(
      'Từ chối chạy: script này chỉ dành cho DB local (DB_HOST=localhost).',
    );
  }
  const ds = new DataSource({
    ...(AppDataSource.options as object),
    synchronize: false,
    logging: false,
  } as never);
  await ds.initialize();
  const existing = await ds.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()',
  );
  if (Number(existing[0].n) > 0)
    throw new Error('DB không trống - script chỉ chạy trên DB local mới tạo.');

  console.log(
    '1/2 Chạy lần lượt các migration cũ (bỏ qua migration lỗi trên DB trống)...',
  );
  await ds.query(
    'CREATE TABLE IF NOT EXISTS `migrations` (`id` int NOT NULL AUTO_INCREMENT, `timestamp` bigint NOT NULL, `name` varchar(255) NOT NULL, PRIMARY KEY (`id`)) ENGINE=InnoDB',
  );
  let ok = 0;
  const failed: string[] = [];
  const tsOf = (n: string) => Number(n.match(/(\d{13})$/)?.[1] ?? 0);
  const ordered = [...ds.migrations].sort(
    (a, b) =>
      tsOf(a.name ?? a.constructor.name) - tsOf(b.name ?? b.constructor.name),
  );
  for (const m of ordered) {
    const name = m.name ?? m.constructor.name;
    if (skip.has(name)) continue;
    const qr = ds.createQueryRunner();
    try {
      await m.up(qr);
      ok++;
    } catch {
      failed.push(name);
    } finally {
      await qr.release();
    }
    await ds.query(
      'INSERT INTO `migrations` (`timestamp`, `name`) VALUES (?, ?)',
      [tsOf(name), name],
    );
  }

  console.log(
    '2/2 Bù phần schema còn thiếu theo entity hiện tại (synchronize)...',
  );
  await ds.query(
    'CREATE TABLE IF NOT EXISTS `typeorm_metadata` (`type` varchar(255) NOT NULL, `database` varchar(255) NULL, `schema` varchar(255) NULL, `table` varchar(255) NULL, `name` varchar(255) NULL, `value` text NULL) ENGINE=InnoDB',
  );
  try {
    await ds.synchronize();
  } catch (e) {
    console.warn(
      'synchronize báo lỗi (thường vô hại ở local):',
      e instanceof Error ? e.message : e,
    );
  }
  for (const m of ds.migrations) {
    if (skip.has(m.name ?? m.constructor.name)) {
      const qr = ds.createQueryRunner();
      await m.down(qr);
      await qr.release();
    }
  }
  const skipped = failed.length;
  if (failed.length)
    console.log('Migration lỗi trên DB trống (đã bỏ qua):', failed.join(', '));
  console.log(
    `Xong: ${ok} migration chạy được, ${skipped} bỏ qua (schema đã có). Giờ chạy: npm run migration:run`,
  );
  await ds.destroy();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
