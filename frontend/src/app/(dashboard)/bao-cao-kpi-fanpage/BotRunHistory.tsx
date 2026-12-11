'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Collapse, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { DeleteOutlined, FileSearchOutlined, SettingOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { fanpageKpiApi, type BotRun, type RunLogSettings } from '@/lib/api/fanpage-kpi.api';
import { getApiErrorMessage, hasGlobalErrorToast } from '@/lib/utils/error-message.util';
import { botRunTypeLabel, dmy, sourceLabel, vnClock } from './kpi-format';
import { groupRuns, groupSummary, type HistoryRow, type RunGroup } from './run-groups';
import { useIsMobile } from '@/lib/hooks/useIsMobile';

const { Text } = Typography;

export const RUN_HISTORY_PAGE_SIZE = 20;
const KEEP_MIN = 1;
const KEEP_MAX = 365;

const vn = (iso?: string) => (iso ? vnClock(iso, true) : '—');
/** Ghi chú của bot có ngày dạng 2026-11-30 -> 30/11/2026 cho dễ đọc. */
const prettyDates = (m?: string) => (m ?? '').replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1');


/** Cài đặt log lịch sử: số ngày giữ + bật/tắt cron tự dọn (mặc định tắt), kèm nút dọn ngay / xoá tất cả. */
function RunLogSettingsModal({ open, onClose, settings }: { open: boolean; onClose: () => void; settings?: RunLogSettings }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RunLogSettings | null>(null);
  const cur = draft ?? settings ?? { cleanupEnabled: false, keepDays: 30 };
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot-runs'] });
    void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
  };
  const onError = (e: unknown, fallback: string) => {
    if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, fallback));
  };
  const close = () => {
    setDraft(null);
    onClose();
  };
  const save = useMutation({
    mutationFn: () => fanpageKpiApi.updateRunLogSettings(cur),
    onSuccess: () => {
      message.success('Đã lưu cài đặt log lịch sử');
      invalidate();
      close();
    },
    onError: (e) => onError(e, 'Không lưu được cài đặt'),
  });
  const purge = useMutation({
    mutationFn: (p: { olderThanDays: number } | { all: true }) => fanpageKpiApi.deleteBotRuns(p),
    onSuccess: (r) => {
      message.success(`Đã xoá ${r.deleted} lượt`);
      invalidate();
    },
    onError: (e) => onError(e, 'Không xoá được log'),
  });

  return (
    <Modal title="Cài đặt log lịch sử chạy" open={open} onCancel={close} onOk={() => save.mutate()} okText="Lưu" cancelText="Đóng" confirmLoading={save.isPending} destroyOnHidden>
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <div>
          <Text strong>Giữ lịch sử trong</Text>
          <div style={{ marginTop: 6 }}>
            <InputNumber
              min={KEEP_MIN}
              max={KEEP_MAX}
              precision={0}
              value={cur.keepDays}
              onChange={(v) => setDraft({ ...cur, keepDays: v ?? 30 })}
              suffix="ngày gần nhất"
              style={{ width: 200 }}
            />
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>Mặc định 30 ngày (1 tháng). Từ {KEEP_MIN} đến {KEEP_MAX} ngày.</Text>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Switch checked={cur.cleanupEnabled} onChange={(v) => setDraft({ ...cur, cleanupEnabled: v })} />
          <div>
            <Text strong>Cron tự xoá log cũ</Text>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Mỗi ngày lúc 03:30 (giờ VN) tự xoá các lượt cũ hơn số ngày giữ, kèm Chi tiết của lượt đó. Mặc định TẮT: lịch sử được giữ
                tới khi bạn xoá.
              </Text>
            </div>
          </div>
        </div>
        <div>
          <Text strong>Dọn ngay</Text>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <Popconfirm
              title={`Xoá các lượt cũ hơn ${cur.keepDays} ngày?`}
              description="Xoá cả Chi tiết của các lượt đó. Lượt đang chạy được giữ."
              okText="Xoá"
              okButtonProps={{ danger: true }}
              cancelText="Không"
              onConfirm={() => purge.mutate({ olderThanDays: cur.keepDays })}
            >
              <Button loading={purge.isPending}>Xoá log cũ hơn {cur.keepDays} ngày</Button>
            </Popconfirm>
            <Popconfirm
              title="Xoá TOÀN BỘ log lịch sử chạy?"
              description="Không khôi phục được. Lượt đang chạy được giữ."
              okText="Xoá tất cả"
              okButtonProps={{ danger: true }}
              cancelText="Không"
              onConfirm={() => purge.mutate({ all: true })}
            >
              <Button danger loading={purge.isPending}>Xoá tất cả</Button>
            </Popconfirm>
          </div>
        </div>
      </Space>
    </Modal>
  );
}

/**
 * Lịch sử lượt bot quét: PHÂN TRANG phía server (20 lượt/trang, mới nhất trước), mỗi lượt có "Chi tiết" và (quyền
 * manage) nút xoá; "Cài đặt log" chỉnh số ngày giữ + cron tự dọn (mặc định tắt) + dọn ngay.
 * `refreshKey` đổi (có lượt mới / lượt vừa xong) -> tải lại trang đang xem.
 */
export default function BotRunHistory({
  canManage,
  refreshKey,
  onOpenDetail,
  agentNames,
}: {
  canManage: boolean;
  refreshKey?: string;
  onOpenDetail: (run: BotRun) => void;
  /** v1.1.9 nhiều máy: mã máy -> tên hiển thị (chỉ truyền khi có từ 2 máy). */
  agentNames?: Record<string, string>;
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [page, setPage] = useState(1);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const query = useQuery({
    queryKey: ['fanpage-kpi', 'bot-runs', page],
    queryFn: () => fanpageKpiApi.getBotRuns({ page, limit: RUN_HISTORY_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  useEffect(() => {
    if (refreshKey) void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot-runs'] });
  }, [refreshKey, queryClient]);

  const remove = useMutation({
    mutationFn: (id: string) => fanpageKpiApi.deleteBotRun(id),
    onSuccess: () => {
      // Vừa xoá dòng cuối cùng của trang (không phải trang 1) -> lùi về trang trước.
      if (page > 1 && (data?.items.length ?? 0) <= 1) setPage(page - 1);
      message.success('Đã xoá log lượt quét');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot-runs'] });
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
    },
    onError: (e) => {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Không xoá được'));
    },
  });

  const statusTag = (s: BotRun['status'], failed = 0) =>
    s === 'running' ? <Tag color="processing">Đang chạy</Tag> : s === 'success' ? <Tag color="success">Thành công</Tag> : <Tag color="error">{failed ? `${failed} lỗi` : 'Lỗi'}</Tag>;
  // Dòng nhóm (nhiều lượt bù từng Page liền nhau) dùng chung cột với dòng thường.
  const isGroup = (r: HistoryRow): r is RunGroup => r.group === true;
  const groupDates = (g: RunGroup) => {
    const all = [...new Set(g.runs.flatMap((r) => r.dates ?? []))].sort();
    return all.length ? `${dmy(all[0])}${all.length > 1 ? ` → ${dmy(all[all.length - 1])}` : ''}` : '';
  };
  const columns: ColumnsType<HistoryRow> = [
    {
      title: 'Bắt đầu',
      dataIndex: 'startedAt',
      width: 105,
      render: (v: string, r) => (isGroup(r) ? `${vn(v)}${r.finishedAt ? ` → ${vnClock(r.finishedAt)}` : ''}` : vn(v)),
    },
    {
      title: 'Nguồn',
      width: 160,
      render: (_, r) => {
        const x = isGroup(r) ? r.runs[0] : r;
        const agent = x.agentId && agentNames ? agentNames[x.agentId] : undefined;
        // v1.2.1: tên máy thành nhãn riêng (gọn, không xuống dòng lẫn với nguồn).
        return (
          <>
            {`${sourceLabel[x.source]}${x.requestedBy?.name ? ` (${x.requestedBy.name})` : ''}`}
            {agent ? (
              <div>
                <Tag style={{ marginTop: 2, fontSize: 11 }}>{agent}</Tag>
              </div>
            ) : null}
          </>
        );
      },
    },
    {
      title: 'Loại / Ngày KPI',
      width: 220,
      render: (_, r) => (isGroup(r) ? `Kéo số liệu Page mới · ${r.runs.length} Page${groupDates(r) ? ` (${groupDates(r)})` : ''}` : botRunTypeLabel(r)),
    },
    { title: 'Kết quả', width: 100, render: (_, r) => (isGroup(r) ? statusTag(r.status, r.failed) : statusTag(r.status)) },
    {
      title: 'Tóm tắt',
      render: (_, r) => (
        <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {isGroup(r) ? groupSummary(r) : prettyDates(r.message)}
        </Text>
      ),
    },
    {
      title: 'Chi tiết',
      width: canManage ? 140 : 100,
      // Mobile: khung bảng chỉ ~300px, cột ghim phải 140px che gần hết các cột khác -> chỉ ghim trên desktop.
      fixed: isMobile ? undefined : 'right',
      render: (_, r) =>
        isGroup(r) ? (
          <Text type="secondary" style={{ fontSize: 12 }}>Bấm để xem {r.runs.length} lượt</Text>
        ) : (
        <Space size={4} onClick={(e) => e.stopPropagation()}>
          <Button size="small" icon={<FileSearchOutlined />} onClick={() => onOpenDetail(r)}>
            Chi tiết
          </Button>
          {canManage && r.status !== 'running' && (
            <Popconfirm title="Xoá log lượt quét này?" description="Xoá cả Chi tiết của lượt." okText="Xoá" okButtonProps={{ danger: true }} cancelText="Không" onConfirm={() => remove.mutate(r.id)}>
              <Tooltip title="Xoá log">
                <Button size="small" danger type="text" icon={<DeleteOutlined />} aria-label="Xoá log" loading={remove.isPending && remove.variables === r.id} />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
        ),
    },
  ];
  const rows = groupRuns(data?.items ?? []);

  const settings = data?.settings;
  const keepText = settings
    ? settings.cleanupEnabled
      ? `tự xoá log cũ hơn ${settings.keepDays} ngày`
      : `giữ ${settings.keepDays} ngày, cron dọn log đang tắt`
    : '';

  return (
    <>
      <Collapse
        ghost
        size="small"
        defaultActiveKey={['runs']}
        style={{ marginTop: 8 }}
        items={[
          {
            key: 'runs',
            label: `Lịch sử chạy (${data?.total ?? 0} lượt${keepText ? ` · ${keepText}` : ''}) - bấm "Chi tiết" để xem từng Page, số liệu trước → sau và nhật ký`,
            extra: canManage ? (
              <Button
                size="small"
                type="text"
                icon={<SettingOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  setSettingsOpen(true);
                }}
              >
                Cài đặt log
              </Button>
            ) : undefined,
            children: (
              <Table<HistoryRow>
                size="small"
                rowKey="id"
                loading={query.isLoading}
                columns={columns}
                dataSource={rows}
                expandable={{
                  rowExpandable: (r) => isGroup(r),
                  expandRowByClick: true,
                  expandedRowRender: (r) =>
                    isGroup(r) ? (
                      <Table<HistoryRow>
                        size="small"
                        rowKey="id"
                        columns={columns}
                        dataSource={r.runs}
                        pagination={false}
                        showHeader={false}
                        onRow={(x) => ({ onClick: () => !isGroup(x) && onOpenDetail(x), style: { cursor: 'pointer' } })}
                      />
                    ) : null,
                }}
                pagination={{
                  current: page,
                  pageSize: RUN_HISTORY_PAGE_SIZE,
                  total: data?.total ?? 0,
                  onChange: setPage,
                  showSizeChanger: false,
                  size: 'small',
                  hideOnSinglePage: true,
                  showTotal: (t, [a, b]) => `${a}-${b} / ${t} lượt`,
                }}
                scroll={{ x: 940 }}
                locale={{ emptyText: 'Chưa có lượt quét nào' }}
                onRow={(r) => ({ onClick: () => !isGroup(r) && onOpenDetail(r), style: { cursor: 'pointer' } })}
              />
            ),
          },
        ]}
      />
      {canManage && <RunLogSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} />}
    </>
  );
}
