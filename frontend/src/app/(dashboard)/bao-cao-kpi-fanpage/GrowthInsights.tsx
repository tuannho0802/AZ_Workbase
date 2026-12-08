'use client';

import { Card, Empty, List, Space, Table, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Tag } from '@/components/common/ThemedTag';
import type { TrendGroupRow, TrendPageQuality, TrendTopClip } from '@/lib/api/fanpage-kpi.api';
import { PostTitle } from '@/components/fanpage/PostTitle';
import { dmy, fmtNum } from './kpi-format';
import { KpiPageLink } from './KpiPageLink';

const { Text } = Typography;

/** "+12,5" xanh / "-3" đỏ (điểm % hoặc %). */
export function Diff({ value, unit = '%' }: { value: number | null | undefined; unit?: string }) {
  if (value == null) return <Text type="secondary">—</Text>;
  return (
    <Text type={value > 0 ? 'success' : value < 0 ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
      {value > 0 ? '▲ +' : value < 0 ? '▼ ' : ''}
      {value.toLocaleString('vi-VN')}
      {unit}
    </Text>
  );
}

/** Ô "Chất lượng" của 1 Page: view trung vị / clip, tỷ lệ tương tác; cảnh báo view giảm mạnh / follower giảm (1 nhãn ngắn). */
export function QualityCell({ q }: { q?: TrendPageQuality }) {
  if (!q) return <Text type="secondary">—</Text>;
  return (
    <Space orientation="vertical" size={0}>
      <Tooltip title="Lượt xem trung vị mỗi clip (không bị 1 clip viral kéo lệch) · tỷ lệ tương tác = (cảm xúc + bình luận + chia sẻ) / lượt xem">
        <Text style={{ fontSize: 12 }}>
          {fmtNum(q.medianViews)} view · {q.engagementRate != null ? `${q.engagementRate.toLocaleString('vi-VN')}%` : '—'} tương tác
        </Text>
      </Tooltip>
      <Space size={4} wrap>
        {q.viewDrop && (
          <Tooltip title={`Lượt xem TB/clip 7 ngày cuối kỳ giảm ${Math.abs(q.viewChangePct ?? 0)}% so với trước đó trong kỳ.`}>
            <Tag color="error" style={{ marginInlineEnd: 0 }}>View giảm mạnh</Tag>
          </Tooltip>
        )}
        {q.followerDrop && (
          <Tooltip title="Follower giảm từ 1% trở lên trong kỳ - thường do Facebook hạn chế Page, nên kiểm tra.">
            <Tag color="warning" style={{ marginInlineEnd: 0 }}>Follower giảm</Tag>
          </Tooltip>
        )}
      </Space>
    </Space>
  );
}

/** Bảng tổng hợp theo người phụ trách / Team, so với kỳ trước cùng độ dài. */
export function GroupTable({ rows, label, loading, previous }: { rows: TrendGroupRow[]; label: string; loading?: boolean; previous?: { from: string; to: string } }) {
  const columns: ColumnsType<TrendGroupRow> = [
    { title: label, dataIndex: 'name', width: 200, render: (v: string) => <Text strong>{v}</Text> },
    { title: 'Số Page', dataIndex: 'pages', width: 80, align: 'right' },
    {
      title: (
        <Tooltip title={previous ? `So với kỳ trước ${dmy(previous.from)} → ${dmy(previous.to)}` : undefined}>
          <span>Tỷ lệ đạt KPI</span>
        </Tooltip>
      ),
      width: 170,
      sorter: (a, b) => (a.passRate ?? -1) - (b.passRate ?? -1),
      render: (_, r) => (
        <Space orientation="vertical" size={0}>
          <Text>
            {r.passRate != null ? `${r.passRate.toLocaleString('vi-VN')}%` : '—'}{' '}
            <Text type="secondary" style={{ fontSize: 12 }}>({r.passedDays}/{r.kpiDays} ngày)</Text>
          </Text>
          <Diff value={r.passRateDiff} unit=" điểm" />
        </Space>
      ),
    },
    { title: 'Tổng clip', dataIndex: 'clips', width: 90, align: 'right', sorter: (a, b) => a.clips - b.clips, render: fmtNum },
    {
      title: 'Lượt xem (≈)',
      width: 140,
      align: 'right',
      sorter: (a, b) => a.views - b.views,
      render: (_, r) => (
        <Space orientation="vertical" size={0} style={{ alignItems: 'flex-end' }}>
          <Text>{fmtNum(r.views)}</Text>
          <Diff value={r.viewsDiffPct} />
        </Space>
      ),
    },
    { title: 'View trung vị / clip', dataIndex: 'medianViews', width: 130, align: 'right', render: fmtNum },
  ];
  return (
    <Table<TrendGroupRow>
      size="small"
      rowKey="id"
      loading={loading}
      dataSource={rows}
      columns={columns}
      pagination={false}
      scroll={{ x: 820 }}
      locale={{ emptyText: <Empty description={label === 'Team' ? 'Chưa có Team nào (tạo ở Fanpage → Team)' : 'Chưa có dữ liệu'} /> }}
    />
  );
}

/** Top 5 clip của kỳ (theo lượt xem), bấm mở clip. */
export function TopClips({ clips, loading }: { clips?: TrendTopClip[]; loading?: boolean }) {
  return (
    <Card size="small" title="Top 5 clip của kỳ" loading={loading}>
      {clips?.length ? (
        <List
          size="small"
          dataSource={clips}
          renderItem={(c, i) => (
            <List.Item style={{ paddingInline: 0 }}>
              <Space orientation="vertical" size={0} style={{ width: '100%' }}>
                <Space size={6} wrap>
                  <Text strong>#{i + 1}</Text>
                  <PostTitle text={c.title} href={c.url} fallback={c.externalId} />
                </Space>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  <KpiPageLink id={c.fanpageId} name={c.pageName} /> · {dmy(c.date)} · {fmtNum(c.views)} view · {fmtNum(c.likes)} cảm xúc · {fmtNum(c.comments)} bình luận
                </Text>
              </Space>
            </List.Item>
          )}
        />
      ) : (
        <Empty description="Chưa có clip trong kỳ" />
      )}
    </Card>
  );
}
