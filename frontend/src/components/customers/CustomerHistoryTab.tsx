'use client';

import { useMemo, useState } from 'react';
import { Alert, Button, Empty, Pagination, Select, Space, Spin, Timeline, Typography, theme } from 'antd';
import { DownOutlined, ReloadOutlined, UpOutlined, UserOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Tag } from '@/components/common/ThemedTag';
import { AuditDiffViewer, FIELD_LABELS } from '@/components/audit/AuditDiffViewer';
import { getActionMeta } from '@/lib/api/audit-meta';
import { customersApi } from '@/lib/api/customers.api';
import type { CustomerHistoryItem } from '@/lib/types/customer.types';

const { Text } = Typography;

const PAGE_SIZE = 15;

/** Đối tượng con của khách mà 1 dòng log nói tới (log của chính khách thì không ghi). */
const ENTITY_LABELS: Record<string, string> = {
  customer_note: 'Ghi chú',
  deposit: 'Phiếu nạp',
  withdrawal: 'Phiếu rút',
  customer_assignment: 'Lượt chia data',
};

/** Các trường thật sự đổi giữa dữ liệu trước / sau (chỉ với thao tác sửa). */
export function changedFieldLabels(item: Pick<CustomerHistoryItem, 'oldData' | 'newData'>): string[] {
  const before = item.oldData && typeof item.oldData === 'object' ? (item.oldData as Record<string, unknown>) : null;
  const after = item.newData && typeof item.newData === 'object' ? (item.newData as Record<string, unknown>) : null;
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) {
      changed.push(FIELD_LABELS[key] ?? key);
    }
  }
  return changed;
}

interface Props {
  customerId: number;
}

/**
 * Tab "Lịch sử cập nhật" trong Chi tiết khách hàng: mọi thao tác trên RIÊNG khách này lấy từ Nhật ký hệ thống
 * (sửa thông tin, ghi chú, nạp / rút tiền, chia data, nhóm liên kết...), ai làm, lúc nào, dữ liệu trước / sau.
 * Lọc theo người thực hiện / loại thao tác. BE đã lọc sẵn theo phạm vi xem khách và các tab / field bị ẩn.
 * Drawer chỉ render tab này khi đang mở -> mỗi lần mở tab là tải lại dữ liệu mới nhất.
 */
export function CustomerHistoryTab({ customerId }: Props) {
  const { token } = theme.useToken();
  const [page, setPage] = useState(1);
  const [userId, setUserId] = useState<number | undefined>();
  const [action, setAction] = useState<string | undefined>();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['customer-history', customerId, page, userId ?? null, action ?? null],
    queryFn: () => customersApi.getCustomerHistory(customerId, { page, limit: PAGE_SIZE, userId, action }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  const performerOptions = useMemo(
    () => (data?.performers ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.count})` })),
    [data?.performers],
  );
  const actionOptions = useMemo(
    () => (data?.actions ?? []).map((a) => ({ value: a.action, label: `${getActionMeta(a.action).label} (${a.count})` })),
    [data?.actions],
  );

  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không tải được lịch sử cập nhật."
        action={<Button size="small" onClick={() => refetch()}>Thử lại</Button>}
      />
    );
  }

  const items = data?.data ?? [];

  return (
    <div>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Người thực hiện"
          style={{ minWidth: 200 }}
          options={performerOptions}
          value={userId}
          onChange={(v) => {
            setUserId(v);
            setPage(1);
          }}
          aria-label="Lọc theo người thực hiện"
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Loại thao tác"
          style={{ minWidth: 220 }}
          options={actionOptions}
          value={action}
          onChange={(v) => {
            setAction(v);
            setPage(1);
          }}
          aria-label="Lọc theo loại thao tác"
        />
        <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching && !isLoading}>
          Tải lại
        </Button>
        {data && (
          <Text type="secondary">
            {data.total} thao tác
          </Text>
        )}
      </Space>

      {isLoading ? (
        <div style={{ textAlign: 'center', padding: 32 }}>
          <Spin />
        </div>
      ) : items.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={userId || action ? 'Không có thao tác nào khớp bộ lọc' : 'Chưa có lịch sử cập nhật'}
        />
      ) : (
        <Spin spinning={isFetching}>
          <Timeline
            items={items.map((item) => {
              const meta = getActionMeta(item.action);
              const changed = changedFieldLabels(item);
              const entityLabel = ENTITY_LABELS[item.entityType];
              const open = expanded.has(item.id);
              return {
                // Màu chấm theo nhãn thao tác (preset antd: blue / volcano / geekblue...) - token có sẵn mã màu.
                color: ((token as unknown as Record<string, string>)[meta.color] ?? token.colorTextQuaternary),
                content: (
                  <div
                    data-testid="customer-history-item"
                    style={{
                      border: `1px solid ${token.colorBorderSecondary}`,
                      borderRadius: token.borderRadius,
                      padding: '8px 12px',
                    }}
                  >
                    <Space wrap size={6} style={{ width: '100%', justifyContent: 'space-between' }}>
                      <Space wrap size={6}>
                        <Tag color={meta.color}>{meta.label}</Tag>
                        {entityLabel && <Text type="secondary">{entityLabel} #{item.entityId}</Text>}
                      </Space>
                      <Text type="secondary" title={dayjs(item.createdAt).format('DD/MM/YYYY HH:mm:ss')}>
                        {dayjs(item.createdAt).format('HH:mm DD/MM/YYYY')}
                      </Text>
                    </Space>
                    <div style={{ marginTop: 4 }}>
                      <UserOutlined style={{ marginRight: 6, color: token.colorTextSecondary }} />
                      {item.user ? (
                        <Text strong>
                          {item.user.name}
                          {item.user.deleted && <Text type="secondary"> (đã xoá)</Text>}
                        </Text>
                      ) : (
                        <Text type="secondary">Tài khoản không còn tồn tại</Text>
                      )}
                    </div>
                    {changed.length > 0 && (
                      <div style={{ marginTop: 4 }}>
                        <Text type="secondary">Đổi: {changed.join(', ')}</Text>
                      </div>
                    )}
                    <Button
                      type="link"
                      size="small"
                      style={{ paddingInline: 0 }}
                      icon={open ? <UpOutlined /> : <DownOutlined />}
                      onClick={() => toggle(item.id)}
                    >
                      {open ? 'Ẩn chi tiết' : 'Xem chi tiết'}
                    </Button>
                    {open && (
                      <div style={{ marginTop: 8 }}>
                        <AuditDiffViewer oldData={item.oldData} newData={item.newData} action={item.action} />
                      </div>
                    )}
                  </div>
                ),
              };
            })}
          />
          {data && data.total > PAGE_SIZE && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Pagination
                size="small"
                current={page}
                pageSize={PAGE_SIZE}
                total={data.total}
                showSizeChanger={false}
                onChange={(p) => {
                  setPage(p);
                  setExpanded(new Set());
                }}
              />
            </div>
          )}
        </Spin>
      )}
    </div>
  );
}
