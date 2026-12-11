'use client';

import { useState } from 'react';
import { App, Button, Checkbox, Empty, Popconfirm, Segmented, Space, Spin, Switch, Card, Typography } from 'antd';
import { BellOutlined, CheckOutlined, DeleteOutlined, EyeInvisibleOutlined, RedoOutlined } from '@ant-design/icons';
import type { NotificationBulkAction } from '@/lib/api/notifications.api';
import { useNotificationList, useNotificationMutations } from '@/lib/hooks/useNotifications';
import { useNotificationActions } from '@/lib/hooks/useNotificationActions';
import { NotificationRow } from '@/components/notifications/NotificationRow';
import type { NotificationCategory } from '@/lib/types/notification.types';
import { themeBorder } from '@/lib/user-settings/themed-colors';

const { Title, Text } = Typography;

const VIEW_LABEL: Record<ViewFilter, string> = { all: 'Tất cả', customer: 'Khách hàng', task: 'Công việc', manual: 'Thông báo', hidden: 'Đã ẩn' };
const BULK_DONE: Record<NotificationBulkAction, string> = {
  read: 'Đã đánh dấu đã đọc',
  hide: 'Đã ẩn',
  restore: 'Đã khôi phục',
  purge: 'Đã xoá vĩnh viễn',
};

type ViewFilter = 'all' | NotificationCategory | 'hidden';

const VIEW_OPTIONS: { label: string; value: ViewFilter }[] = [
  { label: 'Tất cả', value: 'all' },
  { label: 'Khách hàng', value: 'customer' },
  { label: 'Công việc', value: 'task' },
  { label: 'Thông báo', value: 'manual' },
  // Mọi loại (Khách hàng/Công việc/Thông báo thủ công) đều chỉ ẨN khỏi hộp
  // thư khi bấm "Xoá" (set `dismissedAt`, không xoá cứng) nên đều xem lại +
  // khôi phục được ở đây (PLAN 7.1 mở rộng - ĐỔI 2026-09-22: trước đây tự
  // động bị xoá cứng ngay, xem `notifications.service.ts` `remove()`/`restore()`).
  { label: 'Đã ẩn', value: 'hidden' },
];

/**
 * Trang đầy đủ hộp thư (PLAN 7.1): lọc theo loại + chỉ chưa đọc, cursor
 * "Tải thêm", Đọc tất cả (theo loại đang chọn), Xoá/Ẩn từng cái, và tab
 * "Đã ẩn" để xem lại + khôi phục thông báo thủ công đã ẩn trước đó.
 * Chỉ cần đăng nhập - hộp thư luôn là của CHÍNH người dùng (BE lấy từ JWT).
 *
 * ⚠️ ĐIỀU CHỈNH GIAO DIỆN (2026-09-22, phản hồi chủ dự án lần 1): trước đây trang
 * không có tiêu đề/icon (đi thẳng vào hàng bộ lọc), khác với các trang khác
 * trong app đều có header dạng "icon + tên trang" (vd `nghi-phep`,
 * `duyet-phep`). Thêm header đồng bộ + bọc khối bộ lọc/danh sách trong
 * `Card` (thay vì `div` border trần) cho nhất quán style toàn app.
 *
 * ⚠️ ĐIỀU CHỈNH GIAO DIỆN (2026-09-22, phản hồi lần 2): lần 1 vẫn tách 2 khối
 * (Card bộ lọc riêng + `div` viền riêng cho danh sách) → có khoảng trắng lộ
 * ra ở giữa, nhìn rời rạc/"gãy" hơn 1 khối liền mạch. Gộp lại thành DUY NHẤT
 * 1 `Card`: hàng bộ lọc + danh sách + nút "Tải thêm" đều nằm trong cùng thân
 * Card, ngăn cách bằng 1 đường `borderBottom` mảnh thay vì 2 khối tách biệt.
 */
export default function NotificationsPage() {
  const [view, setViewRaw] = useState<ViewFilter>('all');
  const [unreadOnly, setUnreadOnlyRaw] = useState(false);
  // v1.2.1 - chọn nhiều: id các thông báo đang chọn (đổi tab / bộ lọc thì bỏ chọn).
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const setView = (v: ViewFilter) => {
    setViewRaw(v);
    setSelected(new Set());
  };
  const setUnreadOnly = (v: boolean) => {
    setUnreadOnlyRaw(v);
    setSelected(new Set());
  };
  const { message } = App.useApp();

  const hiddenView = view === 'hidden';
  const category = hiddenView || view === 'all' ? undefined : view;

  const list = useNotificationList({
    limit: 20,
    // "Chỉ chưa đọc" không có ý nghĩa ở tab "Đã ẩn" (ẩn rồi thì không còn
    // hiện badge chưa đọc) - luôn bỏ qua để tránh danh sách trống gây hiểu nhầm.
    unreadOnly: !hiddenView && unreadOnly ? true : undefined,
    dismissed: hiddenView || undefined,
    category,
  });
  const { markAllRead, remove, restore, purge, bulk } = useNotificationMutations();
  const { open } = useNotificationActions();

  const items = list.data?.pages.flatMap((p) => p.data) ?? [];
  const chosen = items.filter((n) => selected.has(n.id)).map((n) => n.id);
  const allChecked = items.length > 0 && chosen.length === items.length;
  const toggle = (id: number, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  /** Thao tác hàng loạt: theo mục đang chọn, hoặc `all` = cả tab đang xem. */
  const runBulk = (action: NotificationBulkAction, all = false) =>
    bulk.mutate(
      { action, ...(all ? { all: true } : { ids: chosen }), ...(category ? { category } : {}) },
      {
        onSuccess: (r) => {
          message.success(`${BULK_DONE[action]} ${r.affected} thông báo`);
          setSelected(new Set());
        },
        onError: () => message.error('Không thực hiện được, thử lại sau'),
      },
    );
  const tabName = VIEW_LABEL[view];

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
        <BellOutlined style={{ fontSize: 22, color: '#1890ff' }} />
        <Title level={4} style={{ margin: 0 }}>
          Thông báo
        </Title>
      </div>

      <Card styles={{ body: { padding: 0 } }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '16px 16px',
            borderBottom: `1px solid ${themeBorder('#f0f0f0')}`,
          }}
        >
          {/* Mobile: 5 lựa chọn không vừa 1 hàng -> cho cuộn ngang trong khung, không bị cắt mất "Thông báo"/"Đã ẩn". */}
          <div className="m-hscroll">
            <Segmented<ViewFilter> value={view} onChange={setView} options={VIEW_OPTIONS} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {!hiddenView && (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <Switch size="small" checked={unreadOnly} onChange={setUnreadOnly} />
                  Chỉ chưa đọc
                </label>
                <Button
                  loading={markAllRead.isPending}
                  disabled={markAllRead.isPending}
                  onClick={() => markAllRead.mutate(category)}
                >
                  Đọc tất cả
                </Button>
              </>
            )}
          </div>
        </div>

        {/* v1.2.1 - THAO TÁC HÀNG LOẠT: chọn nhiều / chọn tất cả + Đọc / Ẩn / Khôi phục / Xoá vĩnh viễn + Xoá tất cả. */}
        {items.length > 0 && (
          <div
            data-testid="bulk-bar"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 8,
              padding: '8px 16px',
              borderBottom: `1px solid ${themeBorder('#f0f0f0')}`,
              background: chosen.length ? 'rgba(22,119,255,0.05)' : undefined,
            }}
          >
            <Checkbox
              checked={allChecked}
              indeterminate={chosen.length > 0 && !allChecked}
              onChange={(e) => setSelected(e.target.checked ? new Set(items.map((n) => n.id)) : new Set())}
            >
              <Text style={{ fontSize: 13 }}>{chosen.length ? `Đã chọn ${chosen.length}` : 'Chọn tất cả'}</Text>
            </Checkbox>
            <div style={{ flex: 1 }} />
            <Space wrap size={6}>
              {!hiddenView ? (
                <>
                  <Button size="small" icon={<CheckOutlined />} disabled={!chosen.length} loading={bulk.isPending && bulk.variables?.action === 'read'} onClick={() => runBulk('read')}>
                    Đánh dấu đã đọc
                  </Button>
                  <Button size="small" icon={<EyeInvisibleOutlined />} disabled={!chosen.length} loading={bulk.isPending && bulk.variables?.action === 'hide' && !bulk.variables?.all} onClick={() => runBulk('hide')}>
                    Ẩn mục đã chọn
                  </Button>
                  <Popconfirm
                    title={`Xoá tất cả thông báo ở tab "${tabName}"?`}
                    description="Thông báo được chuyển sang tab Đã ẩn (xem lại / khôi phục được, xoá vĩnh viễn ở đó)."
                    okText="Xoá tất cả"
                    okButtonProps={{ danger: true }}
                    cancelText="Huỷ"
                    onConfirm={() => runBulk('hide', true)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} loading={bulk.isPending && bulk.variables?.action === 'hide' && !!bulk.variables?.all}>
                      Xoá tất cả
                    </Button>
                  </Popconfirm>
                </>
              ) : (
                <>
                  <Button size="small" icon={<RedoOutlined />} disabled={!chosen.length} onClick={() => runBulk('restore')}>
                    Khôi phục mục đã chọn
                  </Button>
                  <Popconfirm
                    title={`Xoá vĩnh viễn ${chosen.length} thông báo đã chọn?`}
                    description="Không thể khôi phục sau khi xoá."
                    okText="Xoá vĩnh viễn"
                    okButtonProps={{ danger: true }}
                    cancelText="Huỷ"
                    disabled={!chosen.length}
                    onConfirm={() => runBulk('purge')}
                  >
                    <Button size="small" danger disabled={!chosen.length}>
                      Xoá vĩnh viễn mục đã chọn
                    </Button>
                  </Popconfirm>
                  <Button size="small" onClick={() => runBulk('restore', true)}>
                    Khôi phục tất cả
                  </Button>
                  <Popconfirm
                    title="Xoá vĩnh viễn TẤT CẢ thông báo đã ẩn?"
                    description="Không thể khôi phục sau khi xoá."
                    okText="Xoá vĩnh viễn tất cả"
                    okButtonProps={{ danger: true }}
                    cancelText="Huỷ"
                    onConfirm={() => runBulk('purge', true)}
                  >
                    <Button size="small" danger type="primary" icon={<DeleteOutlined />}>
                      Xoá tất cả
                    </Button>
                  </Popconfirm>
                </>
              )}
            </Space>
          </div>
        )}

        {list.isLoading ? (
          <div style={{ padding: 48, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : items.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                hiddenView
                  ? 'Chưa ẩn thông báo nào'
                  : unreadOnly
                    ? 'Không có thông báo chưa đọc'
                    : 'Chưa có thông báo nào'
              }
            style={{ padding: '48px 0' }}
          />
        ) : (
          items.map((item) => (
            <NotificationRow
              key={item.id}
              item={item}
              onOpen={open}
              onRemove={(n) => remove.mutate(n.id)}
              mode={hiddenView ? 'hidden' : 'active'}
              onRestore={(n) => restore.mutate(n.id)}
              onPurge={(n) => purge.mutate(n.id)}
              selected={selected.has(item.id)}
              onSelect={(n, on) => toggle(n.id, on)}
            />
          ))
        )}

        {list.hasNextPage && (
          <div style={{ padding: 12, textAlign: 'center' }}>
            <Button loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
              Tải thêm
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}