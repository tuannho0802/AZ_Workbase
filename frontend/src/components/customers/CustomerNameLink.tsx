'use client';

import { Typography } from 'antd';

/**
 * CLICK-DRAWER-01: tên khách trong các Modal thống kê (Khách mới, Chốt, Tổng nạp, Đã rút, Nạp thực) bấm được để mở
 * Drawer Chi tiết khách hàng. Không có `onOpen` / id thì hiện chữ thường như cũ.
 */
export function CustomerNameLink({
  id,
  name,
  onOpen,
  plain,
}: {
  id?: number | null;
  name: string;
  onOpen?: (customerId: number) => void;
  /** Không in đậm (bảng phiếu nạp / rút). */
  plain?: boolean;
}) {
  if (!onOpen || !id) {
    return plain ? <span>{name}</span> : <Typography.Text strong style={{ color: '#1890ff' }}>{name}</Typography.Text>;
  }
  return (
    <Typography.Link
      strong={!plain}
      data-testid="stat-customer-link"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(id);
      }}
      title="Xem chi tiết khách hàng"
    >
      {name}
    </Typography.Link>
  );
}
