'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Badge, Button, Card, Popconfirm, Progress, Space, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { BellOutlined, CloudSyncOutlined, FacebookOutlined, HistoryOutlined, SaveOutlined, SyncOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { fanpageKpiApi, type BotFacebookStatus, type BotRun, type BotScanMode, type BotScanWrite } from '@/lib/api/fanpage-kpi.api';
import { hasGlobalErrorToast, getApiErrorMessage } from '@/lib/utils/error-message.util';
import { botRunTypeLabel, dmy, vnClock, WEEKDAY_LABEL } from './kpi-format';
import BotRunHistory from './BotRunHistory';
import RunDetailModal from './RunDetailModal';
import KpiBackupsModal from './KpiBackupsModal';
import AlertRecipientsModal from './AlertRecipientsModal';
import PagesMissingModal from './PagesMissingModal';
import BotAgentsSection, { agentLabel } from './BotAgentsSection';
import RescanDayModal from './RescanDayModal';
import { KpiPageLink } from './KpiPageLink';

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
const nextDay = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString().slice(0, 10);
};
/** "09:00 30/11 → 09:00 01/12" - khung giờ của 1 ngày KPI. */
const windowText = (d: string) => `09:00 ${dmy(d)} → 09:00 ${dmy(nextDay(d))}`;

const FB_TEXT: Record<BotFacebookStatus['status'], string> = {
  ok: 'đăng nhập tốt',
  logged_out: 'bị đăng xuất',
  checkpoint: 'bị Facebook bắt xác minh',
  error: 'không kiểm tra được',
  missing: 'chưa đăng nhập',
  unknown: 'chưa kiểm tra',
};
const FB_BAD = new Set(['logged_out', 'checkpoint', 'missing']);

/**
 * Thẻ "Bot quét Facebook": bot chạy ở máy văn phòng/VPS (không chạy được trên Vercel) và gửi heartbeat lên backend.
 * Nút quét GẮN VỚI NGÀY ĐANG XEM ở bộ chọn ngày phía trên (không còn chọn chế độ mơ hồ):
 *  - ngày đang xem là ngày KPI hiện tại -> "Quét tạm tính ngày dd/mm" (số tới lúc quét);
 *  - ngày đã chốt -> "Quét lại ngày dd/mm" (ghi đè số liệu ngày đó);
 *  - "Quét bù ngày còn thiếu": như lượt quét sáng, bot tự tìm các ngày đã chốt chưa gửi.
 *  - "Quét bù số liệu ngày dd/mm": bot mở lại từng reel của ngày đang xem, đọc lượt xem + cảm xúc + bình luận + chia sẻ
 *    (cập nhật cả reel đã đổi số). Web PHÁT HIỆN ngày có clip / bài đăng thiếu số liệu (`missing`) -> hiện cảnh báo + nút.
 * Lịch sử chạy hiện NGÀY THẬT đã quét, mỗi lượt có nút "Chi tiết" (từng Page, số liệu trước → sau, nhật ký).
 * `canManage` = quyền fanpage_kpi.manage: có mới hiện nút quét / Huỷ yêu cầu (BE cũng chặn 403).
 */
export default function BotPanel({
  canManage = false,
  selectedDate,
  currentKpiDate,
  missing,
}: {
  canManage?: boolean;
  /** Ngày KPI đang xem ở bộ chọn ngày của trang (YYYY-MM-DD). */
  selectedDate?: string;
  /** Ngày KPI hiện tại theo server (sau 09:00 hôm nay = hôm nay, trước 09:00 = hôm qua). */
  currentKpiDate?: string;
  /** Số clip / bài đăng của NGÀY ĐANG XEM còn thiếu số tương tác (báo cáo ngày đó). */
  missing?: { clips: number; posts: number; pages: number };
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [detailRun, setDetailRun] = useState<BotRun | null>(null);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [recipientsOpen, setRecipientsOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  // v1.2.1: "Quét lại ngày" đã có số liệu -> hỏi Ghi đè / Bổ sung / Chỉ Page còn thiếu.
  const [rescanOpen, setRescanOpen] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['fanpage-kpi', 'bot'],
    queryFn: fanpageKpiApi.getBotStatus,
    // Đang có việc -> cập nhật nhanh; rảnh -> thưa (đỡ gọi backend Vercel). Tab ẩn thì react-query tự dừng.
    refetchInterval: (q) => (q.state.data?.request || q.state.data?.status === 'running' ? 10_000 : 60_000),
  });
  const bot = statusQuery.data;
  // v1.1.9: nhiều máy (VPS) - cách chia Page + tên máy cho Lịch sử chạy.
  const fleet = bot?.fleet;
  const splitCount = fleet?.split ? Object.keys(fleet.assignments).length : 0;
  const splitCovered = !!fleet?.split && splitCount === bot?.pagesTotal;
  const agentNames =
    fleet && fleet.agents.length > 1 ? Object.fromEntries(fleet.agents.map((a) => [a.id, agentLabel(a)])) : undefined;
  // Page mới thêm / còn thiếu ngày so với các Page khác -> nhắc + nút kéo số liệu (bot v1.0.5+ xử lý `newpages`).
  const missingPagesQuery = useQuery({
    queryKey: ['fanpage-kpi', 'pages-missing'],
    queryFn: fanpageKpiApi.getPagesMissing,
    refetchInterval: 5 * 60_000,
  });
  const missingPages = missingPagesQuery.data;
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
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'pages-missing'] });
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'weekly'] });
    }
    seenFinished.current = lastFinished;
  }, [lastFinished, queryClient]);

  const onError = (e: unknown, fallback: string) => {
    if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, fallback));
  };
  const scan = useMutation({
    mutationFn: (payload: { mode: BotScanMode; date?: string; write?: BotScanWrite }) => fanpageKpiApi.requestBotScan(payload),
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

  // Quét bù số liệu reel của ngày đang xem (không áp cho ngày chưa bắt đầu).
  const backfill: { mode: BotScanMode; date: string } | null = selectedDate && !isFuture ? { mode: 'backfill', date: selectedDate } : null;
  const missingCount = (missing?.clips ?? 0) + (missing?.posts ?? 0);
  const backfillLabel = selectedDate ? `Quét bù số liệu ngày ${dmy(selectedDate)}` : 'Quét bù số liệu';
  const backfillConfirm = selectedDate
    ? `Bot mở lại TỪNG REEL của ngày KPI ${dmy(selectedDate, true)} (clip đã quét + bài đăng có link reel), đọc lượt xem, cảm xúc, bình luận, chia sẻ và cập nhật nếu reel đã thay đổi. Không xoá clip, không đổi follower.`
    : '';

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
  const fb = hb?.facebook;
  const fbBad = !!fb && FB_BAD.has(fb.status);
  const latestRun = bot?.runs[0];
  // Đang quét / đang chờ bot nhận lệnh -> số liệu đang thay đổi: ẩn cảnh báo Page thiếu (vẫn xem được trong modal).
  const scanning = bot?.status === 'running' || !!bot?.request;
  const missingSummary = (() => {
    const all = missingPages?.missing ?? [];
    // Backend cũ chưa phân loại -> coi như thiếu thật.
    const real = all.filter((p) => p.status === 'stuck' || (p.category ?? 'gap') === 'gap');
    const stuck = real.filter((p) => p.status === 'stuck').length;
    const gaps = real.length - stuck;
    const hidden = missingPages?.suspectHidden?.length ?? 0;
    const parts = [
      hidden ? `${hidden} Page nghi bị ẩn` : '',
      gaps ? `${gaps} Page thiếu ngày đã chốt` : '',
      stuck ? `${stuck} Page kẹt (bot báo lỗi trong 24 giờ qua)` : '',
    ].filter(Boolean);
    return {
      alert: real.length > 0 || hidden > 0,
      stuck: stuck + hidden,
      hidden: missingPages?.suspectHidden ?? [],
      title: `${parts.join(', ')}${missingPages?.anchor && missingPages.reference ? ` - khung ${dmy(missingPages.anchor)} → ${dmy(missingPages.reference)}` : ''}`,
      pages: real.slice(0, 10),
      more: Math.max(0, real.length - 10),
      // Đếm cho nút "Kiểm tra Page thiếu số liệu".
      total: all.length + (missingPages?.noReels?.length ?? 0) + hidden,
    };
  })();
  // Tiến độ lượt đang chạy (bot v1.0.7 gửi X/Y Page qua heartbeat) + ước lượng thời gian còn lại theo tốc độ đã chạy.
  const runningRun = bot?.runs.find((r) => r.status === 'running');
  const runningProgress =
    runningRun && hb?.progress?.total
      ? (() => {
          const { done, total } = hb.progress!;
          const doneN = Math.min(Math.max(done - 1, 0), total); // "(3/12)" = đang quét Page thứ 3 -> xong 2
          const elapsed = now - new Date(runningRun.startedAt).getTime();
          const etaMin = doneN > 0 && elapsed > 0 ? Math.round(((elapsed / doneN) * (total - doneN)) / 60000) : null;
          return { run: runningRun, done: Math.min(done, total), total, percent: Math.round((doneN / total) * 100), etaMin };
        })()
      : null;
  const busy = !!bot?.request;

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
          {hb?.schedule && (
            <Tooltip title="Lịch 2 lượt chính của bot: sáng chốt ngày KPI hôm qua, tối tạm tính hôm nay; Tổng kết tuần quét lại T2-T7 (cập nhật, không ghi đè). Đổi giờ trong giao diện bot.">
              <Text type="secondary" style={{ fontSize: 12, fontWeight: 'normal' }}>
                {hb.schedule.enabled && (hb.schedule.morning || hb.schedule.evening || hb.schedule.weekly)
                  ? `Lịch: ${[
                      hb.schedule.morning && `sáng ${hb.schedule.morning}`,
                      hb.schedule.evening && `tối ${hb.schedule.evening}`,
                      hb.schedule.weekly && `tổng kết tuần ${WEEKDAY_LABEL[hb.schedule.weeklyDay ?? 0]} ${hb.schedule.weekly}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}`
                  : 'Lịch: tắt'}
              </Text>
            </Tooltip>
          )}
          {fleet?.split && bot?.pagesTotal != null && (
            <Tooltip title="Web đang chia Page cho nhiều máy (VPS): mỗi máy chỉ quét phần của mình. Xem khung Máy quét (VPS) bên dưới.">
              <Badge
                status={splitCovered ? 'success' : 'warning'}
                text={<Text style={{ fontSize: 12, fontWeight: 'normal' }}>Page: chia {fleet.agents.filter((a) => a.active && !a.legacy).length} máy · {splitCount}/{bot.pagesTotal}</Text>}
              />
            </Tooltip>
          )}
          {!fleet?.split && hb?.pageCount != null && bot?.pagesTotal != null && (
            <Tooltip title="Số Page bot đang biết / số Page Facebook cần quét trên web. Bot đồng bộ mỗi lần liên lạc; Page mới thêm được bot tự kéo số liệu các ngày gần nhất.">
              <Badge
                status={hb.pageCount === bot.pagesTotal ? 'success' : 'warning'}
                text={<Text style={{ fontSize: 12, fontWeight: 'normal' }}>Page: bot {hb.pageCount}/{bot.pagesTotal}</Text>}
              />
            </Tooltip>
          )}
          {fb && (
            <Tooltip title={`${fb.checkedAt ? `Kiểm tra thật lúc ${vn(fb.checkedAt)}` : 'Chưa kiểm tra'}${fb.account ? ` · tài khoản ${fb.account}` : ''} · ${fb.backups ?? 0} phiên dự phòng (${fb.healthyBackups ?? 0} còn tốt)`}>
              <Badge
                status={fb.status === 'ok' ? 'success' : fbBad ? 'error' : 'warning'}
                text={
                  <Text style={{ fontSize: 12, fontWeight: 'normal' }}>
                    <FacebookOutlined /> Facebook: {FB_TEXT[fb.status] ?? fb.status}
                  </Text>
                }
              />
            </Tooltip>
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
      {fbBad && fb && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Tài khoản Facebook của bot ${FB_TEXT[fb.status]}${fb.checkedAt ? ` (kiểm tra lúc ${vn(fb.checkedAt)})` : ''} - bot DỪNG QUÉT để giữ nguyên số liệu`}
          description={
            <>
              {fb.detail ? <div>{fb.detail}</div> : null}
              <div>
                Đăng nhập VPS {hb?.host ?? ''} qua RDP, mở giao diện bot &gt; <b>Mở Chromium - phiên đang dùng</b> (cửa sổ Chromium hiện trên màn hình RDP).
                Facebook báo &quot;Invalid request&quot; hoặc kẹt ở bước xác minh thì bấm <b>Đăng nhập lại từ đầu</b>. Hoặc <b>Dùng phiên này</b> ở 1 phiên dự phòng.
                {fb.backups ? ` Hiện có ${fb.backups} phiên dự phòng (${fb.healthyBackups ?? 0} còn tốt).` : ' Chưa có phiên dự phòng nào - nên thêm 1 tài khoản dự phòng.'}
              </div>
            </>
          }
        />
      )}
      {bot?.online && hb?.message && !fbBad && (
        <Alert
          type={bot.status === 'running' ? 'info' : 'warning'}
          showIcon
          style={{ marginBottom: 12 }}
          title={
            bot.status === 'running' && hb.progress?.total && !runningProgress
              ? `${hb.message} (${Math.min(hb.progress.done, hb.progress.total)}/${hb.progress.total} Page)`
              : hb.message
          }
        />
      )}
      {bot?.status === 'running' && runningProgress && (
        <div style={{ marginBottom: 12 }}>
          <Progress percent={runningProgress.percent} size="small" status="active" format={() => `${runningProgress.done}/${runningProgress.total} Page`} />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {botRunTypeLabel(runningProgress.run)} · bắt đầu {vn(runningProgress.run.startedAt)}
            {runningProgress.etaMin != null ? ` · còn khoảng ${runningProgress.etaMin < 1 ? 'dưới 1' : runningProgress.etaMin} phút` : ''}
          </Text>
        </div>
      )}
      {fleet && fleet.agents.some((a) => !a.legacy) && <BotAgentsSection fleet={fleet} pagesTotal={bot?.pagesTotal} canManage={!!canManage} />}
      {bot?.request && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Đang chờ bot nhận: ${botRunTypeLabel(bot.request)}${(bot.requests?.length ?? 0) > 1 ? ` (gửi ${bot.requests!.length} máy, mỗi máy quét phần Page của mình)` : ''}`}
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

      {/* Page thiếu số liệu: CHỈ cảnh báo khi có ngày thiếu thật / Page kẹt và bot KHÔNG đang quét (số liệu đang đổi -> dễ nhiễu).
          Page mới / chưa có reel không cảnh báo - xem trong "Kiểm tra Page thiếu số liệu". */}
      {!scanning && missingSummary.alert && (
        <Alert
          type={missingSummary.stuck ? 'error' : 'warning'}
          showIcon
          style={{ marginBottom: 12 }}
          title={missingSummary.title}
          description={
            <Space size={[4, 4]} wrap>
              {missingSummary.hidden.map((p) => (
                <Tooltip key={`h${p.id}`} title="Có clip gần đây nhưng bot không thấy video nào nhiều lượt liền - mở Page kiểm tra link / Page bị ẩn, khoá.">
                  <Tag color="error" style={{ marginInlineEnd: 0 }}>
                    Nghi bị ẩn: <KpiPageLink id={p.id} name={p.name} />
                  </Tag>
                </Tooltip>
              ))}
              {missingSummary.pages.map((p) => (
                <Tooltip key={p.id} title={p.status === 'stuck' ? `Bot báo lỗi: ${p.reason ?? ''}` : 'Bot tự bù khi rảnh, lần lượt từng Page.'}>
                  <Tag color={p.status === 'stuck' ? 'error' : 'warning'} style={{ marginInlineEnd: 0 }}>
                    {p.status === 'stuck' ? 'Kẹt: ' : ''}
                    <KpiPageLink id={p.id} name={p.name} /> (thiếu {p.missingDays} ngày)
                  </Tag>
                </Tooltip>
              ))}
              {missingSummary.more > 0 && <Text type="secondary">… +{missingSummary.more} Page</Text>}
            </Space>
          }
          action={
            <Space orientation="vertical" size={4}>
              <Button size="small" onClick={() => setMissingOpen(true)}>Xem chi tiết</Button>
              {canManage && (
                <Popconfirm
                  title="Kéo số liệu Page còn thiếu?"
                  description={<div style={{ maxWidth: 320 }}>Bot quét lần lượt TỪNG Page còn thiếu, đúng các ngày đã chốt nó thiếu, để khớp khung ngày với các Page khác.</div>}
                  okText="Kéo số liệu"
                  cancelText="Không"
                  disabled={busy}
                  onConfirm={() => scan.mutate({ mode: 'newpages' })}
                >
                  <Button size="small" type="primary" icon={<SyncOutlined />} loading={scan.isPending} disabled={busy}>
                    Kéo số liệu Page mới
                  </Button>
                </Popconfirm>
              )}
            </Space>
          }
        />
      )}
      {missingCount > 0 && selectedDate && !scanning && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          // Gọn 1 dòng; lý do ở tooltip.
          title={
            <Tooltip title="Reel quét bằng bot bản cũ (chưa đọc số chia sẻ) hoặc bài nhập tay chưa có số. Quét bù để bot mở lại từng reel và cập nhật.">
              <span>
                Ngày {dmy(selectedDate)}: {missing!.clips + (missing!.posts ?? 0)} mục ở {missing!.pages} Page thiếu số cảm xúc / bình luận / chia sẻ
              </span>
            </Tooltip>
          }
          action={
            canManage && backfill ? (
              <Popconfirm
                title={backfillLabel}
                description={<div style={{ maxWidth: 320 }}>{backfillConfirm}</div>}
                okText="Quét bù"
                cancelText="Không"
                disabled={busy}
                onConfirm={() => scan.mutate(backfill)}
              >
                <Button size="small" type="primary" icon={<SyncOutlined />} loading={scan.isPending} disabled={busy}>
                  Quét bù {missingCount} mục
                </Button>
              </Popconfirm>
            ) : undefined
          }
        />
      )}

      {missingSummary.total > 0 && !missingSummary.alert && (
        <div style={{ marginBottom: 10 }}>
          <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => setMissingOpen(true)}>
            Kiểm tra Page thiếu số liệu ({missingSummary.total} Page mới / chưa có reel{scanning ? ', bot đang quét' : ''})
          </Button>
        </div>
      )}
      {missingSummary.alert && scanning && (
        <div style={{ marginBottom: 10 }}>
          <Button size="small" type="link" style={{ paddingInline: 0 }} onClick={() => setMissingOpen(true)}>
            Kiểm tra Page thiếu số liệu (ẩn cảnh báo trong lúc bot đang quét)
          </Button>
        </div>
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
          {dayScan?.mode === 'date' ? (
            <Button type="primary" size="small" icon={<ThunderboltOutlined />} loading={scan.isPending} disabled={busy} onClick={() => setRescanOpen(true)}>
              {dayScanLabel}
            </Button>
          ) : (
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
          )}
          {dayScan?.mode === 'date' && dayScan.date && (
            <RescanDayModal
              date={dayScan.date}
              open={rescanOpen}
              loading={scan.isPending}
              onCancel={() => setRescanOpen(false)}
              onConfirm={(write) =>
                scan.mutate(
                  { ...dayScan, ...(write !== 'replace' ? { write } : {}) },
                  { onSettled: () => setRescanOpen(false) },
                )
              }
            />
          )}
          <Popconfirm
            title={backfillLabel}
            description={<div style={{ maxWidth: 320 }}>{backfillConfirm}</div>}
            okText="Quét bù"
            cancelText="Không"
            disabled={!backfill || busy}
            onConfirm={() => backfill && scan.mutate(backfill)}
          >
            <Tooltip title="Mở lại từng reel của ngày đang xem để lấy đủ lượt xem, cảm xúc, bình luận, chia sẻ (cập nhật reel đã thay đổi số).">
              <Button size="small" icon={<SyncOutlined />} loading={scan.isPending} disabled={!backfill || busy} danger={missingCount > 0}>
                {backfillLabel}
                {missingCount > 0 ? ` (${missingCount} thiếu)` : ''}
              </Button>
            </Tooltip>
          </Popconfirm>
          <Tooltip title="Chỉ định ai nhận thông báo của bot (tài khoản Facebook, lượt lỗi, lỡ lịch, mất liên lạc). Chưa chọn = chỉ Admin gốc.">
            <Button size="small" icon={<BellOutlined />} onClick={() => setRecipientsOpen(true)}>
              Người nhận thông báo
            </Button>
          </Tooltip>
          <Tooltip title="Số liệu ngày đang xem được sao lưu tự động trước mỗi lần bot ghi đè - khôi phục nếu lượt quét lại đọc sai.">
            <Button size="small" icon={<SaveOutlined />} disabled={!selectedDate} onClick={() => setBackupsOpen(true)}>
              Bản sao lưu
            </Button>
          </Tooltip>
          <Tooltip title="Giống lượt quét sáng: bot tự tìm các ngày KPI ĐÃ CHỐT chưa gửi (mặc định tối đa 7 ngày gần nhất) và quét bù. Không quét ngày đang diễn ra. Page mới thêm: dùng Kéo số liệu Page mới.">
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

      {!!bot && (
        <BotRunHistory
          agentNames={agentNames}
          canManage={canManage}
          refreshKey={latestRun ? `${latestRun.id}:${latestRun.status}` : undefined}
          onOpenDetail={setDetailRun}
        />
      )}

      <RunDetailModal run={detailRun} onClose={() => setDetailRun(null)} />
      <KpiBackupsModal open={backupsOpen} date={selectedDate} canManage={canManage} onClose={() => setBackupsOpen(false)} />
      {canManage && <AlertRecipientsModal open={recipientsOpen} onClose={() => setRecipientsOpen(false)} />}
      <PagesMissingModal open={missingOpen} onClose={() => setMissingOpen(false)} data={missingPages} />
    </Card>
  );
}
