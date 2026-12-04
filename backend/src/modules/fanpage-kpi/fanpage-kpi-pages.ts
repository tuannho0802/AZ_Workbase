import type { SelectQueryBuilder } from 'typeorm';
import type { Fanpage } from '../../database/entities/fanpage.entity';

/**
 * Chỉ giữ Page "đang theo dõi" cho module Báo cáo KPI Fanpage: tình trạng Page KHÔNG phải loại "Ngưng hoạt động"
 * (`fanpage_health_statuses.is_blocking`, vd "Đã bỏ", "Bị khoá") hoặc chưa có tình trạng. Page ngưng hoạt động:
 *   - KHÔNG gửi cho bot (`GET /fanpage-kpi-bot/pages`, `backfill-targets`) -> bot tự bỏ qua, không cần sửa bot;
 *   - KHÔNG hiện trong Báo cáo KPI / xu hướng / danh sách Page ở Cài đặt KPI (không kéo tỉ lệ "Page đạt").
 * Khớp định nghĩa `isTrackedPage` của module Fanpage (nhắc việc) - phần "chưa lưu trữ" đã lọc sẵn ở query gốc.
 * Chuyển Page về tình trạng thường -> tự hiện lại (dữ liệu + mức KPI riêng vẫn giữ). `BooleanTransformer` không chạy
 * trong QueryBuilder -> so thẳng 0.
 */
export function onlyActiveHealth<T extends SelectQueryBuilder<Fanpage>>(
  qb: T,
  alias = 'f',
): T {
  return qb
    .leftJoin(`${alias}.healthStatus`, 'kpi_health')
    .andWhere(
      '(kpi_health.id IS NULL OR kpi_health.is_blocking = :kpiHealthBlocking)',
      { kpiHealthBlocking: 0 },
    );
}
