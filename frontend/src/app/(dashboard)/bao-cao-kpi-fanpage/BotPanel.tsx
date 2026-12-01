'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Badge, Button, Card, Collapse, Popconfirm, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { CloudSyncOutlined, FileSearchOutlined, HistoryOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { fanpageKpiApi, type BotRun, type BotScanMode } from '@/lib/api/fanpage-kpi.api';
import { hasGlobalErrorToast, getApiErrorMessage } from '@/lib/utils/error-message.util';
import { botRunTypeLabel, dmy, sourceLabel, vnClock } from './kpi-format';
import RunDetailModal from './RunDetailModal';

const { Text } = Typography;

const vn = (iso?: string) => (iso ? vnClock(iso, true) : '—');
const ago = (iso: string | undefined, now: number) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} giây trước`;
  if (s < 3600) return `${Math.round(s / 60)} phút trước`;
  if (s < 86400) return `${Math.round(s / 3600)} giờ trước`;
  return `${Math.round(s / 86400)} ngày trước`;
};
/** Ghi chú của bot có ngày dạng 2026-11-30 -> 30/11/2026 cho dễ đọc. */
const prettyDates = (m?: string) => (m ?? '').replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1');
const nextDay = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10);
};
/** "09:00 30/11 → 09:00 01/12" - khung giờ của 1 ngày KPI. */
const windowText = (d: string) => `09:00 ${dmy(d)} → 09:00 ${dmy(nextDay(d))}`;

/**
 * Thẻ "Bot quét Facebook": bot chạy ở máy văn phòng/VPS (không chạy được trên Vercel) và gửi heartbeat lên backend.
 * Nút quét GẮN VỚI NGÀY ĐANG XEM ở bộ chọn ngày phía trên (không còn chọn chế độ mơ hồ):
 *  - ngày đang xem là ngày KPI hiện tại -> "Quét tạm tính ngày dd/mm" (số tới lúc quét);
 *  - ngày đã chốt -> "Quét lại ngày dd/mm" (ghi đè số liệu ngày đó);
 *  - "Quét bù ngày còn thiếu": như lịch tự chạy 9:00, bot tự tìm các ngày đã chốt chưa gửi.
 * Lịch sử chạy hiện NGÀY THẬT đã quét, mỗi lượt có nút "Chi tiết" (từng Page, số liệu trước → sau, nhật ký).
 * `canManage` = quyền fanpage_kpi.manage: có mới hiện nút quét / Huỷ yêu cầu (BE cũng chặn 403).
 */
export default function BotPanel({
  canManage = false,
  selectedDate,
  currentKpiDate,
}: {
  canManage?: boolean;
  /** Ngày KPI đang xem ở bộ chọn ngày của trang (YYYY-MM-DD). */
  selectedDate?: string;
  /** Ngày KPI hiện tại theo server (sau 09:00 hôm nay = hôm nay, trước 09:00 = hôm qua). */
  currentKpiDate?: string;
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [detailRun, setDetailRun] = useState<BotRun | null>(null);

  const statusQuery = useQuery({
    queryKey: ['fanpage-kpi', 'bot'],
    queryFn: fanpageKpiApi.getBotStatus,
    // Đang có việc -> cập nhật nhanh; rảnh -> thưa (đỡ gọi backend Vercel). Tab ẩn thì react-query tự dừng.
    refetchInterval: (q) => (q.state.data?.request || q.state.data?.status === 'running' ? 10_000 : 60_000),
  });
  const bot = statusQuery.data;
  const now = bot ? new Date(bot.serverTime).getTime() : 0; // chỉ dùng khi đã có heartbeat (tức đã có `bot`)

  // Lượt chạy vừa xong -> làm mới bảng báo cáo + thống kê.
  const lastFinished = bot?.runs.find((r) => r.finishedAt)?.id;
  const seenFinished = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!lastFinished) return;
    if (seenFinished.current && seenFinished.current !== lastFinished) {
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'report'] });
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'dates'] });
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'trend'] });
    }
    seenFinished.current = lastFinished;
  }, [lastFinished, queryClient]);

  const onError = (e: unknown, fallback: string) => {
    if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, fallback));
  };
  const scan = useMutation({
    mutationFn: (payload: { mode: BotScanMode; date?: string }) => fanpageKpiApi.requestBotScan(payload),
    onSuccess: () => {
      message.success(bot?.online ? 'Đã gửi yêu cầu. Bot sẽ bắt đầu trong khoảng 1 phút.' : 'Đã gửi yêu cầu. Bot đang Offline, sẽ chạy khi máy bot bật lại (tối đa 24 giờ).');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
    },
    onError: (e) => onError(e, 'Không gửi được yêu cầu quét'),
  });
  const cancel = useMutation({
    mutationFn: fanpageKpiApi.cancelBotScan,
    onSuccess: () => {
      message.success('Đã huỷ yêu cầu');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
    },
    onError: (e) => onError(e, 'Không huỷ được yêu cầu'),
  });

  // Nút quét theo NGÀY ĐANG XEM.
  const isCurrent = !!selectedDate && selectedDate === currentKpiDate;
  const isFuture = !!selectedDate && !!currentKpiDate && selectedDate > currentKpiDate;
  const dayScan: { mode: BotScanMode; date?: string } | null = !selectedDate || isFuture
    ? null
    : isCurrent
      ? { mode: 'today' }
      : { mode: 'date', date: selectedDate };
  const dayScanLabel = !selectedDate ? 'Quét ngày đang xem' : isCurrent ? `Quét tạm tính ngày ${dmy(selectedDate)}` : `Quét lại ngày ${dmy(selectedDate)}`;
  const dayScanConfirm = !selectedDate
    ? ''
    : isCurrent
      ? `Bot quét ngày KPI ${dmy(selectedDate, true)} (${windowText(selectedDate)}), lấy số liệu TỪ 09:00 TỚI LÚC QUÉT (tạm tính, chưa chốt).`
      : `Bot quét lại ngày KPI ${dmy(selectedDate, true)} (${windowText(selectedDate)}) và GHI ĐÈ số liệu cũ của ngày này.`;

  const hb = bot?.heartbeat;
  const badge = !bot ? (
    <Badge status="default" text="Đang tải..." />
  ) : bot.status === 'stopped' ? (
    <Badge status="default" text={<Text strong>Bot: Đã tắt</Text>} />
  ) : bot.status === 'offline' ? (
    <Badge status="error" text={<Text strong>Bot: Offline</Text>} />
  ) : bot.status === 'running' ? (
    <Badge status="processing" text={<Text strong>Bot: Đang quét</Text>} />
  ) : (
    <Badge status="success" text={<Text strong>Bot: Online</Text>} />
  );
  const neverConnected = bot && !hb;
  const latestRun = bot?.runs[0];
  const busy = !!bot?.request;

  const runColumns: ColumnsType<BotRun> = [
    { title: 'Bắt đầu', dataIndex: 'startedAt', width: 105, render: (v: string) => vn(v) },
    {
      title: 'Nguồn',
      dataIndex: 'source',
      width: 160,
      render: (s: BotRun['source'], r) => `${sourceLabel[s]}${r.requestedBy?.name ? ` (${r.requestedBy.name})` : ''}`,
    },
    { title: 'Loại / Ngày KPI', width: 220, render: (_, r) => botRunTypeLabel(r) },
    {
      title: 'Kết quả',
      dataIndex: 'status',
      width: 100,
      render: (s: BotRun['status']) =>
        s === 'running' ? <Tag color="processing">Đang chạy</Tag> : s === 'success' ? <Tag color="success">Thành công</Tag> : <Tag color="error">Lỗi</Tag>,
    },
    {
      title: 'Tóm tắt',
      render: (_, r) => (
        <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {r.pagesOk != null ? `${r.pagesOk} Page OK${r.pagesFailed?.length ? `, ${r.pagesFailed.length} lỗi` : ''} · ` : ''}
          {prettyDates(r.message)}
        </Text>
      ),
    },
    {
      title: 'Chi tiết',
      width: 100,
      fixed: 'right',
      render: (_, r) => (
        <Button size="small" icon={<FileSearchOutlined />} onClick={(e) => { e.stopPropagation(); setDetailRun(r); }}>
          Chi tiết
        </Button>
      ),
    },
  ];

  return (
    <Card
      size="small"
      style={{ marginBottom: 16 }}
      title={
        <Space size={12} wrap>
          <CloudSyncOutlined />
          <span>Bot quét Facebook</span>
          {badge}
          {hb && (
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 'normal' }}>
              {hb.host ? `máy ${hb.host}` : ''}{hb.version ? ` · v${hb.version}` : ''} · liên lạc {ago(hb.at, now)}
            </Text>
          )}
        </Space>
      }
    >
      {neverConnected && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Chưa có bot nào kết nối"
          description="Cài bot lên VPS Windows bằng AZBotKpiFanpage-Setup.exe (GitHub Releases, tag bot-v...): nhập địa chỉ API backend + mã bí mật bot (FANPAGE_KPI_BOT_SECRET), rồi đăng nhập Facebook 1 lần. Bot chạy nền 24/7, chỗ này sẽ hiện Online."
        />
      )}
      {bot?.status === 'stopped' && hb && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Bot đã được TẮT bằng nút nguồn trên máy bot lúc ${vn(hb.at)}`}
          description="Bot không tự chạy lại (kể cả khi khởi động máy). Bật lại trên máy chạy bot: Start Menu > AZ Bot KPI Fanpage > Bat bot (hoặc mở shortcut AZ Bot KPI Fanpage trên Desktop và chọn bật). Yêu cầu quét gửi lúc này sẽ được giữ tối đa 24 giờ."
        />
      )}
      {bot && hb && !bot.online && bot.status !== 'stopped' && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Bot mất liên lạc từ ${vn(hb.at)}`}
          description="VPS chạy bot đang tắt, mất mạng hoặc bot bị gỡ. Bot cài bằng bộ cài tự chạy lại khi VPS khởi động; kiểm tra trên VPS: Start Menu > AZ Bot KPI Fanpage > Kiem tra ket noi. Yêu cầu quét vẫn được giữ tối đa 24 giờ."
        />
      )}
      {bot?.online && hb?.message && (
        <Alert type={bot.status === 'running' ? 'info' : 'warning'} showIcon style={{ marginBottom: 12 }} title={hb.message} />
      )}
      {bot?.request && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Đang chờ bot nhận: ${botRunTypeLabel(bot.request)}`}
          description={`Yêu cầu lúc ${vn(bot.request.requestedAt)}${bot.request.requestedBy ? ` bởi ${bot.request.requestedBy.name}` : ''}.`}
          action={
            canManage ? (
              <Popconfirm title="Huỷ yêu cầu quét này?" onConfirm={() => cancel.mutate()} okText="Huỷ yêu cầu" cancelText="Không">
                <Button size="small" loading={cancel.isPending}>Huỷ</Button>
              </Popconfirm>
            ) : undefined
          }
        />
      )}

      {canManage && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 10, padding: '8px 12px', background: 'rgba(22,119,255,0.04)', borderRadius: 6 }}>
          <Text>
            Ngày đang xem:{' '}
            {selectedDate ? (
              <>
                <Text strong>{dmy(selectedDate, true)}</Text>{' '}
                <Text type="secondary">({windowText(selectedDate)}{isCurrent ? ', đang diễn ra' : ''})</Text>
              </>
            ) : '—'}
          </Text>
          <div style={{ flex: 1 }} />
          <Popconfirm
            title={dayScanLabel}
            description={<div style={{ maxWidth: 320 }}>{dayScanConfirm}</div>}
            okText="Quét"
            cancelText="Không"
            disabled={!dayScan || busy}
            onConfirm={() => dayScan && scan.mutate(dayScan)}
          >
            <Button type="primary" size="small" icon={<ThunderboltOutlined />} loading={scan.isPending} disabled={!dayScan || busy}>
              {dayScanLabel}
            </Button>
          </Popconfirm>
          <Tooltip title="Giống lịch tự chạy lúc 09:00: bot tự tìm các ngày KPI ĐÃ CHỐT chưa gửi (tối đa 7 ngày gần nhất) và quét bù. Không quét ngày đang diễn ra.">
            <Button size="small" icon={<HistoryOutlined />} disabled={busy} loading={scan.isPending} onClick={() => scan.mutate({ mode: 'catchup' })}>
              Quét bù ngày còn thiếu
            </Button>
          </Tooltip>
        </div>
      )}

      <Space wrap size={16}>
        <Text type="secondary">
          Lần chạy gần nhất:{' '}
          {latestRun ? (
            <>
              {vn(latestRun.startedAt)} · {botRunTypeLabel(latestRun)} ·{' '}
              {latestRun.status === 'running' ? 'đang chạy' : latestRun.status === 'success' ? 'thành công' : 'lỗi'}{' '}
              <a onClick={() => setDetailRun(latestRun)}>Chi tiết</a>
            </>
          ) : (
            'chưa có'
          )}
        </Text>
        {hb?.nextScheduledAt && bot?.online && <Text type="secondary">Lịch tự quét kế tiếp: {vn(hb.nextScheduledAt)}</Text>}
      </Space>

      {!!bot?.runs.length && (
        <Collapse
          ghost
          size="small"
          defaultActiveKey={['runs']}
          style={{ marginTop: 8 }}
          items={[
            {
              key: 'runs',
              label: `Lịch sử chạy (${bot.runs.length} lượt gần nhất) - bấm "Chi tiết" để xem từng Page, số liệu trước → sau và nhật ký`,
              children: (
                <Table<BotRun>
                  size="small"
                  rowKey="id"
                  columns={runColumns}
                  dataSource={bot.runs}
                  pagination={bot.runs.length > 10 ? { pageSize: 10, size: 'small' } : false}
                  scroll={{ x: 900 }}
                  onRow={(r) => ({ onClick: () => setDetailRun(r), style: { cursor: 'pointer' } })}
                />
              ),
            },
          ]}
        />
      )}

      <RunDetailModal run={detailRun} onClose={() => setDetailRun(null)} />
    </Card>
  );
}
