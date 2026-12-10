'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Empty, Popconfirm, Row, Space, Statistic, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LeftOutlined, ReloadOutlined, RightOutlined, SyncOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { fanpageKpiApi, type FanpageKpiWeeklyDay, type FanpageKpiWeeklyRow, type KpiKindTotals } from '@/lib/api/fanpage-kpi.api';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';
import { hasGlobalErrorToast, getApiErrorMessage } from '@/lib/utils/error-message.util';
import { addDaysKpi, dmy, fmtNum, updatesText, vnClock, WEEKDAY_LABEL } from './kpi-format';
import { scrollXOf } from '@/lib/utils/table-scroll';

const { Text } = Typography;

const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** 1 dòng tổng (reel / bài viết) cho thẻ thống kê. */
function KindLine({ t, withViews }: { t: KpiKindTotals; withViews: boolean }) {
  return (
    <Text type="secondary" style={{ fontSize: 12 }}>
      {withViews ? `≈ ${fmtNum(t.views)} lượt xem · ` : ''}
      {fmtNum(t.likes)} cảm xúc · {fmtNum(t.comments)} bình luận · {fmtNum(t.shares)} chia sẻ
    </Text>
  );
}

/**
 * TỔNG KẾT TUẦN (bot v1.2.0): số liệu T2 -> T7, tách reel/video và bài viết, kèm kết quả lượt "Tổng kết tuần" (mặc định
 * bot tự chạy 23:59 Chủ nhật, quét lại từng Page T2 -> T7 ở chế độ cập nhật - không ghi đè) cho biết reel / bài viết có
 * được cập nhật hay không.
 */
export default function WeeklySection({ canManage, currentKpiDate, selectedDate }: { canManage: boolean; currentKpiDate?: string; selectedDate?: string }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  // Mặc định tuần của ngày đang xem ở tab "Báo cáo theo ngày" (hoặc tuần hiện tại).
  const [anchor, setAnchor] = useState<string | undefined>(selectedDate);
  const q = useQuery({
    queryKey: ['fanpage-kpi', 'weekly', anchor ?? 'current'],
    queryFn: () => fanpageKpiApi.getWeekly(anchor),
  });
  const w = q.data;
  const scan = useMutation({
    mutationFn: () => fanpageKpiApi.requestBotScan({ mode: 'weekly', ...(w ? { date: w.weekEnd } : {}) }),
    onSuccess: () => {
      message.success('Đã gửi yêu cầu Tổng kết tuần. Bot quét lại T2 -> T7 lần lượt từng Page (cập nhật, không ghi đè).');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
    },
    onError: (e) => {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Không gửi được yêu cầu Tổng kết tuần'));
    },
  });

  const today = currentKpiDate ?? w?.currentKpiDate;
  const canNext = !!w && !!today && addDaysKpi(w.weekStart, 7) <= today;
  const weekStarted = !!w && !!today && w.weekStart < today;
  const updates = w?.summary.updates;

  const dayCol = (date: string, i: number): ColumnsType<FanpageKpiWeeklyRow>[number] => ({
    key: `d${i}`,
    title: (
      <span>
        {WEEKDAY_LABEL[weekdayOf(date)]}
        <br />
        <Text type="secondary" style={{ fontSize: 11 }}>{dmy(date)}</Text>
      </span>
    ),
    align: 'center',
    width: 74,
    render: (_: unknown, r) => {
      const c: FanpageKpiWeeklyDay | undefined = r.days[i];
      if (!c?.scanned) return <Text type="secondary">—</Text>;
      return (
        <Tooltip title={`${c.clips} reel/video (≈ ${fmtNum(c.views)} lượt xem) · ${c.posts} bài viết${c.isFinal ? '' : ' · tạm tính'}`}>
          <span style={{ opacity: c.isFinal ? 1 : 0.7 }}>
            {c.clips}
            {c.posts > 0 && <Text type="secondary" style={{ fontSize: 11 }}> +{c.posts}b</Text>}
          </span>
        </Tooltip>
      );
    },
  });

  const columns: ColumnsType<FanpageKpiWeeklyRow> = [
    {
      key: 'page',
      title: 'Page',
      dataIndex: 'pageName',
      width: 200,
      fixed: 'left',
      render: (name: string, r) => (
        <Space orientation="vertical" size={0}>
          <a href={r.url} target="_blank" rel="noopener noreferrer">{name}</a>
          <Text type="secondary" style={{ fontSize: 11 }}>{r.ownerNames.join(', ') || '—'}</Text>
          {r.urlFixed && (
            <Tooltip title={`Link chia sẻ ${r.urlFixed.from} -> ${r.urlFixed.to}`}>
              <Tag color={r.urlFixed.saved ? 'blue' : 'warning'} style={{ fontSize: 11 }}>{r.urlFixed.saved ? 'Bot đã sửa link' : 'Link chia sẻ - chưa sửa được'}</Tag>
            </Tooltip>
          )}
        </Space>
      ),
    },
    ...(w?.days ?? []).map(dayCol),
    {
      title: 'Reels / Video (cả tuần)',
      children: [
        { title: 'Số clip', key: 'rc', align: 'right', width: 74, render: (_: unknown, r) => fmtNum(r.reels.count) },
        { title: 'Lượt xem', key: 'rv', align: 'right', width: 90, render: (_: unknown, r) => fmtNum(r.reels.views) },
        {
          title: 'Tương tác',
          key: 'ri',
          align: 'right',
          width: 90,
          render: (_: unknown, r) => (
            <Tooltip title={`${fmtNum(r.reels.likes)} cảm xúc · ${fmtNum(r.reels.comments)} bình luận · ${fmtNum(r.reels.shares)} chia sẻ`}>
              {fmtNum(r.reels.likes + r.reels.comments + r.reels.shares)}
            </Tooltip>
          ),
        },
      ],
    },
    {
      title: 'Bài viết (cả tuần)',
      children: [
        { title: 'Số bài', key: 'pc', align: 'right', width: 70, render: (_: unknown, r) => fmtNum(r.posts.count) },
        { title: 'Cảm xúc', key: 'pl', align: 'right', width: 76, render: (_: unknown, r) => fmtNum(r.posts.likes) },
        { title: 'Bình luận', key: 'pm', align: 'right', width: 80, render: (_: unknown, r) => fmtNum(r.posts.comments) },
        { title: 'Chia sẻ', key: 'ps', align: 'right', width: 72, render: (_: unknown, r) => fmtNum(r.posts.shares) },
      ],
    },
    {
      key: 'updates',
      title: (
        <Tooltip title="Kết quả lượt Tổng kết tuần gần nhất: reel / bài viết bot đọc lại là MỚI, được CẬP NHẬT số liệu (lượt xem / cảm xúc / bình luận / chia sẻ đổi) hay KHÔNG ĐỔI.">
          <span>Cập nhật khi tổng kết ⓘ</span>
        </Tooltip>
      ),
      width: 230,
      render: (_: unknown, r) =>
        r.scanError ? (
          <Tooltip title={r.scanError}>
            <Tag color="error">Lỗi khi tổng kết</Tag>
          </Tooltip>
        ) : !r.updates ? (
          <Text type="secondary">{w?.run ? 'Không có số liệu gửi lên' : 'Chưa tổng kết'}</Text>
        ) : (
          <Space orientation="vertical" size={0}>
            <Text style={{ fontSize: 12 }}>
              <Tag color={r.updates.clips.added + r.updates.clips.updated > 0 ? 'success' : 'default'} style={{ marginInlineEnd: 4 }}>Reel</Tag>
              {updatesText(r.updates.clips)}
            </Text>
            <Text style={{ fontSize: 12 }}>
              <Tag color={r.updates.posts.added + r.updates.posts.updated > 0 ? 'geekblue' : 'default'} style={{ marginInlineEnd: 4 }}>Bài viết</Tag>
              {updatesText(r.updates.posts)}
            </Text>
          </Space>
        ),
    },
  ];

  return (
    <>
      <Row justify="space-between" align="middle" gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col>
          <Space wrap>
            <Button icon={<LeftOutlined />} onClick={() => w && setAnchor(addDaysKpi(w.weekStart, -7))} disabled={!w} />
            <Text strong>{w ? `Tuần ${dmy(w.weekStart)} – ${dmy(w.weekEnd, true)} (T2 – T7)` : 'Đang tải tuần...'}</Text>
            <Button icon={<RightOutlined />} onClick={() => w && setAnchor(addDaysKpi(w.weekStart, 7))} disabled={!canNext} />
            <Button icon={<ReloadOutlined />} loading={q.isFetching} onClick={() => void q.refetch()}>
              Làm mới
            </Button>
          </Space>
        </Col>
        <Col>
          {canManage && (
            <Popconfirm
              title="Quét tổng kết tuần - bổ sung, không ghi đè"
              description={
                <div style={{ maxWidth: 320 }}>
                  Bot quét lại T2 – T7 của tuần {w ? `${dmy(w.weekStart)} – ${dmy(w.weekEnd)}` : ''} lần lượt từng Page, chỉ CẬP NHẬT / thêm reel và bài viết đọc được (không xoá, không ghi đè follower).
                </div>
              }
              okText="Chạy"
              cancelText="Huỷ"
              onConfirm={() => scan.mutate()}
              disabled={!weekStarted}
            >
              <Button type="primary" icon={<SyncOutlined />} loading={scan.isPending} disabled={!weekStarted}>
                Quét tổng kết tuần (bổ sung)
              </Button>
            </Popconfirm>
          )}
        </Col>
      </Row>

      {q.isError && <Alert type="error" showIcon title="Không tải được Tổng kết tuần" style={{ marginBottom: 12 }} />}

      <Alert
        type={w?.run ? (w.run.status === 'failed' ? 'warning' : 'info') : 'info'}
        showIcon
        style={{ marginBottom: 12 }}
        title={
          w?.run
            ? `Lượt tổng kết gần nhất: ${vnClock(w.run.startedAt, true)} (${w.run.status === 'running' ? 'đang chạy' : w.run.status === 'success' ? 'xong' : 'lỗi'})`
            : 'Tuần này chưa có lượt Tổng kết tuần'
        }
        description={
          w?.run?.message ??
          'Bot tự chạy Tổng kết tuần lúc 23:59 Chủ nhật (đổi thứ / giờ trong giao diện bot): quét lại T2 – T7 lần lượt từng Page, chế độ cập nhật không ghi đè.'
        }
      />

      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Reels / Video cả tuần" value={w ? w.summary.reels.count : '—'} suffix={w ? 'clip' : undefined} />
            {w && <KindLine t={w.summary.reels} withViews />}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Bài viết cả tuần" value={w ? w.summary.posts.count : '—'} suffix={w ? 'bài' : undefined} />
            {w && <KindLine t={w.summary.posts} withViews={false} />}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Reel được cập nhật" value={updates ? updates.clips.updated + updates.clips.added : '—'} />
            <Text type="secondary" style={{ fontSize: 12 }}>{updatesText(updates?.clips)}</Text>
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Bài viết được cập nhật" value={updates ? updates.posts.updated + updates.posts.added : '—'} />
            <Text type="secondary" style={{ fontSize: 12 }}>{updatesText(updates?.posts)}</Text>
          </Card>
        </Col>
      </Row>

      <Card
        title="Tổng kết theo Page"
        extra={w && <Text type="secondary" style={{ fontSize: 12 }}>{w.summary.fullPages}/{w.summary.pages} Page đủ số liệu T2 – T7{w.summary.errorPages ? ` · ${w.summary.errorPages} Page lỗi khi tổng kết` : ''}</Text>}
        styles={{ body: { padding: 0 } }}
      >
        <ResponsiveTable<FanpageKpiWeeklyRow>
          rowKey="fanpageId"
          loading={q.isLoading}
          dataSource={w?.rows ?? []}
          columns={columns}
          pagination={false}
          scroll={{ x: scrollXOf(columns) }}
          mobileHeaderKey="page"
          locale={{ emptyText: <Empty description="Chưa có Page Facebook nào" /> }}
        />
        <div style={{ padding: '10px 16px' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Ô ngày: số reel/video (+ số bài viết &quot;b&quot;), mờ = tạm tính, &quot;—&quot; = bot chưa có số liệu ngày đó. Tổng cả tuần đã bỏ trùng reel / bài viết nằm ở 2 ngày.
            Bài viết không có lượt xem, không tính KPI - được thống kê riêng.
          </Text>
        </div>
      </Card>
    </>
  );
}
