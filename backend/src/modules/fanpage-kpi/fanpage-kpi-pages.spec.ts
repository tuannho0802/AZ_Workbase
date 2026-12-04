import { DataSource } from 'typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { onlyActiveHealth } from './fanpage-kpi-pages';

/**
 * Page "Ngưng hoạt động" (vd "Đã bỏ") không được gửi cho bot / hiện trong Báo cáo KPI. Dựng metadata THẬT của entity
 * (không cần kết nối DB) để chắc phép join + tên bảng/cột đúng.
 */
describe('onlyActiveHealth (Báo cáo KPI Fanpage bỏ qua Page ngưng hoạt động)', () => {
  let ds: DataSource;
  beforeAll(async () => {
    ds = new DataSource({
      type: 'mysql',
      database: 'x',
      entities: [__dirname + '/../../database/entities/*.entity{.ts,.js}'],
    });
    await (
      ds as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas();
  });

  it('LEFT JOIN tình trạng Page + chỉ giữ chưa có tình trạng hoặc tình trạng không chặn', () => {
    const qb = onlyActiveHealth(
      ds
        .getRepository(Fanpage)
        .createQueryBuilder('f')
        .where('f.archived_at IS NULL'),
    );
    const sql = qb.getQuery();
    expect(sql).toMatch(
      /LEFT JOIN `fanpage_health_statuses` `kpi_health` ON `kpi_health`.`id`\s*=\s*`f`.`health_status_id`/,
    );
    expect(sql).toContain(
      'WHERE `f`.`archived_at` IS NULL AND (`kpi_health`.`id` IS NULL OR `kpi_health`.`is_blocking` = :kpiHealthBlocking)',
    );
    expect(qb.getParameters()).toMatchObject({ kpiHealthBlocking: 0 });
  });

  it('không làm hỏng các join khác của báo cáo (owner / owners)', () => {
    const qb = onlyActiveHealth(
      ds.getRepository(Fanpage).createQueryBuilder('f'),
    )
      .leftJoinAndSelect('f.owner', 'owner')
      .leftJoinAndSelect('f.owners', 'owners');
    expect(() => qb.getQuery()).not.toThrow();
    expect(qb.getQuery()).toContain('`kpi_health`');
  });
});
