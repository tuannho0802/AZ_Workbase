'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Badge, Button, Card, Collapse, DatePicker, Popconfirm, Segmented, Space, Table, Tag, Typography } from 'antd';
import { CloudSyncOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import { fanpageKpiApi, type BotRun, type BotScanMode } from '@/lib/api/fanpage-kpi.api';
import { hasGlobalErrorToast, getApiErrorMessage } from '@/lib/utils/error-message.util';

const { Text } = Typography;

/** "09:41 27/11" theo giờ VN (UTC+7). */
const vn = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`;
};
const ago = (iso: string | undefined, now: number) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} giây trước`;
  if (s < 3600) return `${Math.round(s / 60)} phút trước`;
  if (s < 86400) return `${Math.round(s / 3600)} giờ trước`;
  return `${Math.round(s / 86400)} ngày trước`;
};
const dmy = (d: string) => d.split('-').reverse().join('/');
const modeLabel = (m: BotScanMode, date?: string) =>
  m === 'today' ? 'Tạm tính hôm nay' : m === 'date' ? `Quét lại ngày ${date ? dmy(date) : ''}` : 'Ngày đã chốt còn thiếu';
const sourceLabel: Record<BotRun['source'], string> = { web: 'Bấm trên web', schedule: 'Theo lịch', manual: 'Chạy tay trên máy bot' };

const runColumns: ColumnsType<BotRun> = [
  { title: 'Bắt đầu', dataIndex: 'startedAt', width: 110, render: (v: string) => vn(v) },
  { title: 'Nguồn', dataIndex: 'source', width: 150, render: (s: BotRun['source'], r) => `${sourceLabel[s]}${r.requestedBy?.name ? ` (${r.requestedBy.name})` : ''}` },
  { title: 'Loại', width: 170, render: (_, r) => modeLabel(r.mode, r.date) },
  {
    title: 'Kết quả',
    dataIndex: 'status',
    width: 110,
    render: (s: BotRun['status']) =>
      s === 'running' ? <Tag color="processing">Đang chạy</Tag> : s === 'success' ? <Tag color="success">Thành công</Tag> : <Tag color="error">Lỗi</Tag>,
  },
  { title: 'Chi tiết', dataIndex: 'message', render: (m?: string) => <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{m ?? ''}</Text> },
];

/**
 * Thẻ "Bot quét Facebook": bot chạy ở máy văn phòng (không chạy được trên Vercel) và gửi heartbeat lên backend.
 * Admin thấy Online/Offline, bấm "Quét ngay" (bot nhận ở heartbeat kế tiếp), xem lịch sử chạy.
 */
/** `canManage` = quyền fanpage_kpi.manage: có mới hiện Quét ngay / Huỷ yêu cầu (BE cũng chặn 403). Chỉ có view thì xem trạng thái bot. */
export default function BotPanel({ canManage = false }: { canManage?: boolean }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<BotScanMode>('catchup');
  const [date, setDate] = useState<Dayjs | null>(null);

  const statusQuery = useQuery({
    queryKey: ['fanpage-kpi', 'bot'],
    queryFn: fanpageKpiApi.getBotStatus,
    // Đang có việc -> cập nhật nhanh; rảnh -> thưa (đỡ gọi backend Vercel). Tab ẩn thì react-query tự dừng.
    refetchInterval: (q) => (q.state.data?.request || q.state.data?.status === 'running' ? 10_000 : 60_000),
  });
  const bot = statusQuery.data;
  const now = bot ? new Date(bot.serverTime).getTime() : Date.now();

  // Lượt chạy vừa xong -> làm mới bảng báo cáo.
  const lastFinished = bot?.runs.find((r) => r.finishedAt)?.id;
  const seenFinished = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!lastFinished) return;
    if (seenFinished.current && seenFinished.current !== lastFinished) {
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'report'] });
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'dates'] });
    }
    seenFinished.current = lastFinished;
  }, [lastFinished, queryClient]);

  const onError = (e: unknown, fallback: string) => {
    if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, fallback));
  };
  const scan = useMutation({
    mutationFn: () => fanpageKpiApi.requestBotScan({ mode, ...(mode === 'date' && date ? { date: date.format('YYYY-MM-DD') } : {}) }),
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

  const hb = bot?.heartbeat;
  const badge = !bot ? (
    <Badge status="default" text="Đang tải..." />
  ) : bot.status === 'offline' ? (
    <Badge status="error" text={<Text strong>Bot: Offline</Text>} />
  ) : bot.status === 'running' ? (
    <Badge status="processing" text={<Text strong>Bot: Đang quét</Text>} />
  ) : (
    <Badge status="success" text={<Text strong>Bot: Online</Text>} />
  );
  const neverConnected = bot && !hb;
  const latestRun = bot?.runs[0];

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
      extra={
        canManage ? (
        <Space wrap>
          <Segmented<BotScanMode>
            size="small"
            value={mode}
            onChange={setMode}
            options={[
              { label: 'Ngày đã chốt còn thiếu', value: 'catchup' },
              { label: 'Tạm tính hôm nay', value: 'today' },
              { label: 'Quét lại 1 ngày', value: 'date' },
            ]}
          />
          {mode === 'date' && (
            <DatePicker
              size="small"
              value={date}
              onChange={setDate}
              format="DD/MM/YYYY"
              placeholder="Ngày KPI"
              disabledDate={(d) => d.isAfter(dayjs(), 'day') || d.isBefore(dayjs().subtract(60, 'day'), 'day')}
            />
          )}
          <Button
            type="primary"
            size="small"
            icon={<ThunderboltOutlined />}
            loading={scan.isPending}
            disabled={!!bot?.request || (mode === 'date' && !date)}
            onClick={() => scan.mutate()}
          >
            Quét ngay
          </Button>
        </Space>
        ) : undefined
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
      {bot && hb && !bot.online && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Bot mất liên lạc từ ${vn(hb.at)}`}
          description="VPS chạy bot đang tắt, mất mạng hoặc bot bị gỡ. Bot cài bằng bộ cài tự chạy lại khi VPS khởi động; kiểm tra trên VPS: Start Menu > AZ Bot KPI Fanpage > Kiem tra ket noi. Yêu cầu Quét ngay vẫn được giữ tối đa 24 giờ."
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
          title={`Đang chờ bot nhận: ${modeLabel(bot.request.mode, bot.request.date)}`}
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

      <Space wrap size={16}>
        <Text type="secondary">
          Lần chạy gần nhất:{' '}
          {latestRun ? (
            <>
              {vn(latestRun.startedAt)} · {modeLabel(latestRun.mode, latestRun.date)} ·{' '}
              {latestRun.status === 'running' ? 'đang chạy' : latestRun.status === 'success' ? 'thành công' : 'lỗi'}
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
          style={{ marginTop: 8 }}
          items={[
            {
              key: 'runs',
              label: `Lịch sử chạy (${bot.runs.length} lượt gần nhất)`,
              children: <Table<BotRun> size="small" rowKey="id" columns={runColumns} dataSource={bot.runs} pagination={false} scroll={{ x: 760 }} />,
            },
          ]}
        />
      )}
    </Card>
  );
}
