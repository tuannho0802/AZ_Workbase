'use client';

import { useQuery } from '@tanstack/react-query';
import { Alert, Descriptions, Empty, Modal, Skeleton, Space, Table, Tabs, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { ColumnsType } from 'antd/es/table';
import { fanpageKpiApi, type BotRun, type RunBotPage, type RunIngestPage, type RunPageSnapshot } from '@/lib/api/fanpage-kpi.api';
import { botRunTypeLabel, dmy, fmtNum, sourceLabel, updatesText, vnClock } from './kpi-format';
import { KpiPageLink } from './KpiPageLink';

const { Text } = Typography;

const duration = (ms?: number) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} giây` : `${Math.floor(s / 60)} phút ${s % 60} giây`;
};

/** "12 → 15 (+3)" - trước lượt quét chưa có số liệu thì chỉ hiện số sau. */
function Change({ before, after, field }: { before: RunPageSnapshot | null; after: RunPageSnapshot; field: keyof RunPageSnapshot }) {
  const a = after[field];
  const b = before ? before[field] : undefined;
  // Lượt quét cũ chưa có số bài viết -> không bịa số 0.
  if (a === undefined) return <Text type="secondary">—</Text>;
  if (b === undefined) return <span>{fmtNum(a)} <Text type="secondary" style={{ fontSize: 12 }}>(mới)</Text></span>;
  if (a == null || b == null || a === b) return <span>{fmtNum(a)}</span>;
  const d = a - b;
  return (
    <span>
      <Text type="secondary">{fmtNum(b)} → </Text>
      {fmtNum(a)}{' '}
      <Text type={d > 0 ? 'success' : 'danger'} style={{ fontSize: 12 }}>({d > 0 ? '+' : ''}{fmtNum(d)})</Text>
    </span>
  );
}

/** Bot v1.2.0: Page lưu link CHIA SẺ (facebook.com/share/...) -> bot mở ra link Page thật. */
function UrlFixedNote({ f }: { f: NonNullable<RunBotPage['urlFixed']> }) {
  return (
    <Text type={f.saved ? 'secondary' : 'warning'} style={{ fontSize: 12, wordBreak: 'break-all' }}>
      {f.saved ? 'Đã sửa link chia sẻ' : 'Link chia sẻ (web chưa sửa được)'}: {f.from} → {f.to}
    </Text>
  );
}

const botPageColumns: ColumnsType<RunBotPage> = [
  { title: 'Page', dataIndex: 'name', width: 180, render: (name: string, p) => <KpiPageLink id={Number(p.fanpageId)} name={name} /> },
  {
    title: 'Kết quả',
    width: 220,
    render: (_, p) =>
      p.noReels ? (
        <Space orientation="vertical" size={0}>
          <Tag>Chưa có reel</Tag>
          <Text type="secondary" style={{ fontSize: 12 }}>Page mới chưa đăng reel / video nào - bỏ qua kéo bù, lượt quét tối kiểm tra lại.</Text>
        </Space>
      ) : p.ok ? (
        <Space orientation="vertical" size={0}>
          <Tag color="success">Quét OK</Tag>
          {p.firstReelDate && <Text type="secondary" style={{ fontSize: 12 }}>Reel đầu tiên: {dmy(p.firstReelDate)} (ngày trước đó không kéo bù)</Text>}
          {p.updates && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Reel: {updatesText(p.updates.clips)}
              <br />
              Bài viết: {updatesText(p.updates.posts)}
            </Text>
          )}
          {p.urlFixed && <UrlFixedNote f={p.urlFixed} />}
        </Space>
      ) : (
        <Space orientation="vertical" size={0}>
          <Tag color="error">Lỗi</Tag>
          {p.error && <Text type="danger" style={{ fontSize: 12 }}>{p.error}</Text>}
          {p.urlFixed && <UrlFixedNote f={p.urlFixed} />}
        </Space>
      ),
  },
  { title: 'Clip đọc được (gồm bài viết)', dataIndex: 'clipsFound', align: 'right', width: 110, render: (v?: number) => fmtNum(v) },
  {
    title: 'Chia theo ngày KPI',
    render: (_, p) =>
      p.perDate?.length ? (
        <Space size={4} wrap>
          {p.perDate.map((d) => (
            <Tag key={d.date}>{dmy(d.date)}: {d.clips} clip · {fmtNum(d.views)} view</Tag>
          ))}
        </Space>
      ) : '—',
  },
  { title: 'Follower', dataIndex: 'followers', align: 'right', width: 100, render: (v?: number | null) => (v == null ? 'không đọc được' : fmtNum(v)) },
  { title: 'Thời gian', dataIndex: 'durationMs', width: 110, render: duration },
  {
    title: 'Chẩn đoán',
    dataIndex: 'diag',
    width: 280,
    render: (d: string | undefined, p) =>
      d ? (
        <Text type={p.ok && p.clipsFound === 0 ? 'warning' : 'secondary'} style={{ fontSize: 12 }}>{d}</Text>
      ) : (
        <Text type="secondary" style={{ fontSize: 12 }}>—</Text>
      ),
  },
];

const ingestColumns: ColumnsType<RunIngestPage> = [
  { title: 'Page', dataIndex: 'pageName', width: 170, render: (name: string, p) => <KpiPageLink id={Number(p.fanpageId)} name={name} /> },
  {
    title: 'Số clip',
    width: 170,
    render: (_, p) => (
      <Space orientation="vertical" size={0}>
        <Change before={p.before} after={p.after} field="clipCount" />
        {p.keptExisting && (
          <Tag color="warning" style={{ marginTop: 2, whiteSpace: 'normal' }}>
            Giữ nguyên: bot gửi 0 clip (đọc Facebook lỗi), không ghi đè
          </Tag>
        )}
        {(p.clipsAdded > 0 || p.clipsRemoved > 0) && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {p.clipsAdded > 0 ? `+${p.clipsAdded} clip mới` : ''}{p.clipsAdded > 0 && p.clipsRemoved > 0 ? ', ' : ''}
            {p.clipsRemoved > 0 ? `${p.clipsRemoved} clip không còn thấy` : ''}
          </Text>
        )}
        {p.skippedOutsideWindow > 0 && <Text type="secondary" style={{ fontSize: 12 }}>bỏ {p.skippedOutsideWindow} clip ngoài khung giờ</Text>}
        {p.updates && <Text type="secondary" style={{ fontSize: 12 }}>Reel gửi lên: {updatesText(p.updates.clips)}</Text>}
        {p.merged && <Tag style={{ marginTop: 2 }}>Cập nhật, không ghi đè</Tag>}
      </Space>
    ),
  },
  {
    title: 'Bài viết',
    width: 150,
    render: (_, p) => (
      <Space orientation="vertical" size={0}>
        <Change before={p.before} after={p.after} field="postCount" />
        {((p.postsAdded ?? 0) > 0 || (p.postsRemoved ?? 0) > 0) && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {(p.postsAdded ?? 0) > 0 ? `+${p.postsAdded} bài mới` : ''}{(p.postsAdded ?? 0) > 0 && (p.postsRemoved ?? 0) > 0 ? ', ' : ''}
            {(p.postsRemoved ?? 0) > 0 ? `${p.postsRemoved} bài không còn thấy` : ''}
          </Text>
        )}
        {p.updates && <Text type="secondary" style={{ fontSize: 12 }}>Bài gửi lên: {updatesText(p.updates.posts)}</Text>}
      </Space>
    ),
  },
  { title: 'Lượt xem', width: 160, render: (_, p) => <Change before={p.before} after={p.after} field="totalViews" /> },
  { title: 'Cảm xúc', width: 120, render: (_, p) => <Change before={p.before} after={p.after} field="totalLikes" /> },
  { title: 'Bình luận', width: 120, render: (_, p) => <Change before={p.before} after={p.after} field="totalComments" /> },
  {
    title: 'Chia sẻ',
    width: 120,
    // Lượt quét bằng bot cũ không có số chia sẻ.
    render: (_, p) =>
      p.after.totalShares === undefined ? '—' : <Change before={p.before && p.before.totalShares !== undefined ? p.before : null} after={p.after} field="totalShares" />,
  },
  { title: 'Follower', width: 150, render: (_, p) => <Change before={p.before} after={p.after} field="followers" /> },
  { title: 'Follower mới', dataIndex: 'newFollowers', align: 'right', width: 100, render: (v: number | null) => fmtNum(v) },
  {
    title: 'Đồng bộ sang Fanpage',
    width: 200,
    render: (_, p) => (
      <Text type="secondary" style={{ fontSize: 12 }}>
        {p.sync.postsCreated} bài mới · {p.sync.postsUpdated} cập nhật{p.sync.postsFilled ? ` · bổ sung số cho ${p.sync.postsFilled} bài nhập tay` : ''}{p.sync.postsSkipped ? ` · bỏ qua ${p.sync.postsSkipped} bài nhập tay` : ''}
        {p.sync.followers === 'saved' ? ' · đã ghi follower' : p.sync.followers === 'skipped_manual' ? ' · follower nhập tay, không ghi đè' : p.sync.followers === 'held' ? ' · follower bất thường, chờ xác nhận' : ''}
      </Text>
    ),
  },
];

/** Chi tiết 1 lượt bot quét: tóm tắt, từng Page bot đọc được, số liệu TRƯỚC → SAU đã ghi, nhật ký từng bước. */
export default function RunDetailModal({ run, onClose }: { run: BotRun | null; onClose: () => void }) {
  const query = useQuery({
    queryKey: ['fanpage-kpi', 'bot-run', run?.id],
    queryFn: () => fanpageKpiApi.getBotRunDetail(run!.id),
    enabled: !!run,
    // Lượt đang chạy: tự làm mới tới khi bot báo kết thúc (chi tiết chỉ được ghi lúc kết thúc).
    refetchInterval: (q) => ((q.state.data?.run ?? run)?.status === 'running' ? 10_000 : false),
  });
  const r = query.data?.run ?? run;
  const details = query.data?.details ?? null;
  const elapsed = r?.finishedAt ? new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime() : undefined;
  const failedPages = details?.botPages?.filter((p) => !p.ok).length ?? 0;

  return (
    <Modal open={!!run} onCancel={onClose} footer={null} width={1100} title="Chi tiết lượt quét" destroyOnHidden>
      {!r ? null : (
        <>
          <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }} style={{ marginBottom: 16 }}>
            <Descriptions.Item label="Loại">{botRunTypeLabel(r)}</Descriptions.Item>
            <Descriptions.Item label="Nguồn">{sourceLabel[r.source]}{r.requestedBy?.name ? ` (${r.requestedBy.name})` : ''}</Descriptions.Item>
            <Descriptions.Item label="Kết quả">
              {r.status === 'running' ? <Tag color="processing">Đang chạy</Tag> : r.status === 'success' ? <Tag color="success">Thành công</Tag> : <Tag color="error">Lỗi</Tag>}
            </Descriptions.Item>
            <Descriptions.Item label="Bắt đầu">{vnClock(r.startedAt, true)}</Descriptions.Item>
            <Descriptions.Item label="Kết thúc">{r.finishedAt ? vnClock(r.finishedAt, true) : '—'}</Descriptions.Item>
            <Descriptions.Item label="Thời gian chạy">{duration(elapsed)}</Descriptions.Item>
            <Descriptions.Item label="Ngày KPI đã quét">{r.dates?.length ? r.dates.map((d) => dmy(d)).join(', ') : '—'}</Descriptions.Item>
            <Descriptions.Item label="Page">
              {r.pagesOk != null ? `${r.pagesOk} OK` : '—'}
              {r.pagesFailed?.length ? `, ${r.pagesFailed.length} lỗi (${r.pagesFailed.join(', ')})` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="Ghi chú của bot">{r.message ?? '—'}</Descriptions.Item>
          </Descriptions>

          {query.isLoading ? (
            <Skeleton active />
          ) : !details && r.status === 'running' ? (
            <Alert
              type="info"
              showIcon
              title="Bot đang quét"
              description="Chi tiết từng Page, số liệu trước → sau và nhật ký sẽ có khi lượt chạy kết thúc (bot gửi log một lần lúc xong). Cửa sổ này tự làm mới mỗi 10 giây."
            />
          ) : !details ? (
            <Alert
              type="info"
              showIcon
              title="Lượt này không có log chi tiết"
              description="Bot không gửi được nhật ký cho lượt này (bot bị tắt / mất liên lạc giữa lượt, lỗi mạng lúc gửi kết quả, hoặc lượt bị web đánh dấu dừng), nên chỉ có phần tóm tắt ở trên. Xem file log trên máy bot nếu cần biết chi tiết."
            />
          ) : (
            <Tabs
              items={[
                {
                  key: 'pages',
                  label: `Từng Page bot đọc được${details.botPages ? ` (${details.botPages.length}${failedPages ? `, ${failedPages} lỗi` : ''})` : ''}`,
                  children: details.botPages ? (
                    <Table<RunBotPage> size="small" rowKey="fanpageId" columns={botPageColumns} dataSource={details.botPages} pagination={false} scroll={{ x: 1180 }} />
                  ) : (
                    <Empty description={r.status === 'running' ? 'Bot đang quét, sẽ có khi lượt chạy kết thúc' : 'Bot không gửi chi tiết từng Page'} />
                  ),
                },
                {
                  key: 'ingests',
                  label: `Số liệu đã ghi: trước → sau (${details.ingests.length} ngày)`,
                  children: details.ingests.length ? (
                    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
                      {details.ingests.map((ing) => (
                        <div key={ing.date}>
                          <Space style={{ marginBottom: 6 }}>
                            <Text strong>Ngày KPI {dmy(ing.date)}</Text>
                            <Tag color={ing.isFinal ? 'success' : 'warning'}>{ing.isFinal ? 'Đã chốt' : 'Tạm tính'}</Tag>
                            <Text type="secondary" style={{ fontSize: 12 }}>ghi lúc {vnClock(ing.at, true)}</Text>
                          </Space>
                          <Table<RunIngestPage> size="small" rowKey="fanpageId" columns={ingestColumns} dataSource={ing.pages} pagination={false} scroll={{ x: 1150 }} />
                        </div>
                      ))}
                    </Space>
                  ) : (
                    <Empty description="Lượt này không gửi số liệu ngày nào (không có gì để quét, hoặc lỗi trước khi gửi)" />
                  ),
                },
                {
                  key: 'logs',
                  label: `Nhật ký từng bước (${details.logs.length})`,
                  children: details.logs.length ? (
                    <pre style={{ maxHeight: 420, overflow: 'auto', fontSize: 12, background: 'rgba(0,0,0,0.03)', padding: 12, borderRadius: 6, margin: 0, whiteSpace: 'pre-wrap' }}>
                      {details.logs.map((l) => `${vnClock(l.at, false, true)}  ${l.msg}`).join('\n')}
                    </pre>
                  ) : (
                    <Empty description="Không có nhật ký" />
                  ),
                },
              ]}
            />
          )}
        </>
      )}
    </Modal>
  );
}
