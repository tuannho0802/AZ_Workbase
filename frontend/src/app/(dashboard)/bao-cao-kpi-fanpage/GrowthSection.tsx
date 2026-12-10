'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Col, Empty, Row, Segmented, Select, Space, Statistic, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fanpageKpiApi, type TrendDay, type TrendPage } from '@/lib/api/fanpage-kpi.api';
import { dmy, fmtNum } from './kpi-format';
import { GroupTable, QualityCell, TopClips } from './GrowthInsights';
import { KpiLegend } from '@/components/fanpage/kpi-status';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';
import { scrollXOf } from '@/lib/utils/table-scroll';

const { Text } = Typography;

const RANGES = [
  { label: '7 ngày', value: 7 },
  { label: '14 ngày', value: 14 },
  { label: '30 ngày', value: 30 },
  { label: '90 ngày', value: 90 },
];
const LINE_COLORS = ['#1677ff', '#52c41a', '#fa8c16', '#eb2f96', '#722ed1', '#13c2c2', '#faad14', '#2f54eb'];
const MAX_LINES = 8;

const addDays = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
};
const compact = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}Tr` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));

function Growth({ value, pct }: { value: number | null; pct?: number | null }) {
  if (value == null) return <Text type="secondary">—</Text>;
  return (
    <Text type={value > 0 ? 'success' : value < 0 ? 'danger' : undefined}>
      {value > 0 ? '+' : ''}{fmtNum(value)}{pct != null ? ` (${pct > 0 ? '+' : ''}${pct.toLocaleString('vi-VN')}%)` : ''}
    </Text>
  );
}

/** Dải ô màu từng ngày: xanh = đạt KPI, đỏ = chưa đạt, xám = chưa quét. */
function DayStrip({ days }: { days: TrendDay[] }) {
  return (
    <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', maxWidth: 260 }}>
      {days.map((d) => (
        <Tooltip
          key={d.date}
          title={`${dmy(d.date)}: ${d.dayOff ? `Ngày nghỉ${d.scanned ? ` · ${d.clipCount} clip` : ''}` : !d.scanned ? 'chưa tính' : `${d.passed ? 'Đạt' : 'Chưa đạt'} · ${d.clipCount} clip${d.postCount ? ` · ${d.postCount} bài viết` : ''} · ${fmtNum(d.totalViews)} view${d.isFinal ? '' : ' (tạm tính)'}`}`}
        >
          <span
            style={{
              width: 10,
              height: 14,
              borderRadius: 2,
              display: 'inline-block',
              // Ngày nghỉ: viền chấm, không tô màu Đạt / Chưa đạt.
              background: d.dayOff ? 'transparent' : !d.scanned ? '#e5e5e5' : d.passed ? '#52c41a' : '#ff4d4f',
              border: d.dayOff ? '1px dashed #bfbfbf' : undefined,
              boxSizing: 'border-box',
              opacity: d.scanned && !d.isFinal ? 0.55 : 1,
            }}
          />
        </Tooltip>
      ))}
    </div>
  );
}

/**
 * Thống kê TĂNG TRƯỞNG Fanpage theo khoảng ngày KPI: follower theo ngày (từng Page), clip + lượt xem mỗi ngày,
 * bảng tăng trưởng từng Page (follower đầu → cuối kỳ, tổng clip/view, view TB mỗi clip, số ngày đạt KPI).
 */
export default function GrowthSection({ currentKpiDate }: { currentKpiDate?: string }) {
  const [days, setDays] = useState(14);
  const [pageId, setPageId] = useState<number | undefined>(undefined);
  const [groupBy, setGroupBy] = useState<'page' | 'owner' | 'team'>('page');
  const to = currentKpiDate;
  const from = to ? addDays(to, -(days - 1)) : undefined;

  const query = useQuery({
    queryKey: ['fanpage-kpi', 'trend', from, to, pageId ?? 'all'],
    queryFn: () => fanpageKpiApi.getTrend({ from, to, ...(pageId ? { fanpageId: pageId } : {}) }),
    enabled: !!to,
  });
  // Danh sách Page cho bộ lọc lấy từ lần tải "tất cả" (không bị thu hẹp khi đang lọc 1 Page).
  const allPagesQuery = useQuery({
    queryKey: ['fanpage-kpi', 'trend', from, to, 'all'],
    queryFn: () => fanpageKpiApi.getTrend({ from, to }),
    enabled: !!to && !!pageId,
  });
  const data = query.data;
  const pageOptions = ((pageId ? allPagesQuery.data : data)?.pages ?? []).map((p) => ({ value: p.fanpageId, label: p.pageName }));

  const linePages = useMemo(() => (data?.pages ?? []).filter((p) => p.days.some((d) => d.followers != null)).slice(0, MAX_LINES), [data]);
  const followerChart = useMemo(
    () =>
      (data?.dates ?? []).map((date, i) => {
        const row: Record<string, number | string | null> = { date: dmy(date) };
        for (const p of linePages) row[`p${p.fanpageId}`] = p.days[i].followers;
        return row;
      }),
    [data, linePages],
  );
  const activityChart = useMemo(
    () =>
      (data?.totals ?? []).map((t) => ({
        date: dmy(t.date),
        clips: t.clipCount,
        posts: t.postCount ?? 0,
        views: t.totalViews,
        newFollowers: t.newFollowers,
      })),
    [data],
  );

  const totals = useMemo(() => {
    const pages = data?.pages ?? [];
    const growthKnown = pages.filter((p) => p.summary.followersGrowth != null);
    const clips = pages.reduce((a, p) => a + p.summary.totalClips, 0);
    const posts = pages.reduce((a, p) => a + (p.summary.totalPosts ?? 0), 0);
    const views = pages.reduce((a, p) => a + p.summary.totalViews, 0);
    return {
      followerGrowth: growthKnown.length ? growthKnown.reduce((a, p) => a + (p.summary.followersGrowth as number), 0) : null,
      clips,
      posts,
      views,
      avgViews: clips ? Math.round(views / clips) : null,
      passed: pages.reduce((a, p) => a + p.summary.passedDays, 0),
      scanned: pages.reduce((a, p) => a + (p.summary.kpiDays ?? p.summary.scannedDays), 0),
    };
  }, [data]);

  const columns: ColumnsType<TrendPage> = [
    {
      title: 'Page',
      dataIndex: 'pageName',
      fixed: 'left',
      width: 240,
      render: (name: string, p) => (
        <Space orientation="vertical" size={0}>
          <a href={p.url} target="_blank" rel="noopener noreferrer">{name}</a>
          {p.ownerNames.length > 0 && <Text type="secondary" style={{ fontSize: 12 }}>{p.ownerNames.join(', ')}</Text>}
        </Space>
      ),
    },
    {
      title: 'Follower đầu → cuối kỳ',
      width: 160,
      render: (_, p) => (p.summary.followersStart == null ? '—' : `${fmtNum(p.summary.followersStart)} → ${fmtNum(p.summary.followersEnd)}`),
    },
    {
      title: 'Follower tăng',
      width: 140,
      sorter: (a, b) => (a.summary.followersGrowth ?? -Infinity) - (b.summary.followersGrowth ?? -Infinity),
      render: (_, p) => <Growth value={p.summary.followersGrowth} pct={p.summary.followersGrowthPct} />,
    },
    { title: 'Tổng clip', align: 'right', width: 90, sorter: (a, b) => a.summary.totalClips - b.summary.totalClips, render: (_, p) => fmtNum(p.summary.totalClips) },
    { title: 'Clip TB/ngày', align: 'right', width: 100, render: (_, p) => (p.summary.avgClipsPerDay == null ? '—' : p.summary.avgClipsPerDay.toLocaleString('vi-VN')) },
    { title: 'Tổng lượt xem', align: 'right', width: 120, sorter: (a, b) => a.summary.totalViews - b.summary.totalViews, render: (_, p) => fmtNum(p.summary.totalViews) },
    { title: 'View TB/clip', align: 'right', width: 110, sorter: (a, b) => (a.summary.avgViewsPerClip ?? 0) - (b.summary.avgViewsPerClip ?? 0), render: (_, p) => fmtNum(p.summary.avgViewsPerClip) },
    { title: 'Tổng bài viết', align: 'right', width: 110, sorter: (a, b) => (a.summary.totalPosts ?? 0) - (b.summary.totalPosts ?? 0), render: (_, p) => (p.summary.totalPosts == null ? '—' : fmtNum(p.summary.totalPosts)) },
    { title: 'Thích', align: 'right', width: 80, render: (_, p) => fmtNum(p.summary.totalLikes) },
    { title: 'Bình luận', align: 'right', width: 90, render: (_, p) => fmtNum(p.summary.totalComments) },
    {
      title: 'Chất lượng',
      width: 210,
      render: (_, p) => <QualityCell q={data?.insights?.pages[String(p.fanpageId)]} />,
    },
    {
      title: 'Ngày đạt KPI',
      width: 300,
      sorter: (a, b) => a.summary.passedDays - b.summary.passedDays,
      render: (_, p) => (
        <Space orientation="vertical" size={2}>
          <Text>
            {p.summary.passedDays}/{p.summary.kpiDays ?? p.summary.scannedDays} ngày chấm KPI
            <Text type="secondary" style={{ fontSize: 12 }}> · KPI {p.kpi.minClips} clip ≥ {fmtNum(p.kpi.minViews)} view{p.kpi.custom ? ' (riêng)' : ''}</Text>
          </Text>
          <DayStrip days={p.days} />
        </Space>
      ),
    },
  ];

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Space wrap>
        <Segmented value={days} onChange={(v) => setDays(v as number)} options={RANGES} />
        <Select
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="Tất cả Page"
          style={{ minWidth: 220 }}
          value={pageId}
          onChange={setPageId}
          options={pageOptions}
        />
        {data && (
          <Text type="secondary">
            Ngày KPI {dmy(data.from, true)} → {dmy(data.to, true)} (mỗi ngày tính 09:00 → 09:00 hôm sau). Đạt/Chưa đạt chấm theo Cài đặt KPI hiện tại.
          </Text>
        )}
      </Space>

      {query.isError && <Alert type="error" showIcon title="Không tải được thống kê tăng trưởng" />}

      <Row gutter={[12, 12]}>
        <Col xs={12} md={8} lg={4}><Card size="small"><Statistic title="Follower tăng trong kỳ" valueRender={() => <Growth value={totals.followerGrowth} />} /></Card></Col>
        <Col xs={12} md={8} lg={4}><Card size="small"><Statistic title="Tổng số clip" value={fmtNum(totals.clips)} /></Card></Col>
        <Col xs={12} md={8} lg={4}><Card size="small"><Tooltip title="Bài ảnh / chữ / link, không tính reel và không tính vào KPI clip"><span><Statistic title="Tổng số bài viết" value={fmtNum(totals.posts)} /></span></Tooltip></Card></Col>
        <Col xs={12} md={8} lg={4}><Card size="small"><Statistic title="Tổng lượt xem (≈)" value={fmtNum(totals.views)} /></Card></Col>
        <Col xs={12} md={8} lg={4}><Card size="small"><Statistic title="View trung bình mỗi clip" value={fmtNum(totals.avgViews)} /></Card></Col>
        <Col xs={12} md={8} lg={4}><Card size="small"><Statistic title="Ngày-Page đạt KPI" value={`${totals.passed}/${totals.scanned}`} /></Card></Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="Follower theo ngày" loading={query.isLoading}>
            {linePages.length ? (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={followerChart} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" fontSize={12} />
                  <YAxis fontSize={12} tickFormatter={compact} domain={['auto', 'auto']} />
                  <ChartTooltip formatter={(v) => fmtNum(v as number)} />
                  <Legend />
                  {linePages.map((p, i) => (
                    <Line key={p.fanpageId} type="monotone" dataKey={`p${p.fanpageId}`} name={p.pageName}
                      stroke={LINE_COLORS[i % LINE_COLORS.length]} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <Empty description="Chưa có số follower trong khoảng này" />
            )}
            {(data?.pages.length ?? 0) > MAX_LINES && !pageId && (
              <Text type="secondary" style={{ fontSize: 12 }}>Đang vẽ {MAX_LINES} Page đầu tiên, chọn 1 Page ở bộ lọc để xem riêng.</Text>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={pageId ? 'Clip, bài viết và lượt xem mỗi ngày' : 'Clip, bài viết và lượt xem mỗi ngày (tổng mọi Page)'} loading={query.isLoading}>
            {data?.totals.some((t) => t.scannedPages > 0) ? (
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={activityChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" fontSize={12} />
                  <YAxis yAxisId="clips" fontSize={12} allowDecimals={false} />
                  <YAxis yAxisId="views" orientation="right" fontSize={12} tickFormatter={compact} />
                  <ChartTooltip formatter={(v) => fmtNum(v as number)} />
                  <Legend />
                  <Bar yAxisId="clips" dataKey="clips" name="Số clip" fill="#91caff" isAnimationActive={false} />
                  <Bar yAxisId="clips" dataKey="posts" name="Số bài viết" fill="#d3adf7" isAnimationActive={false} />
                  <Line yAxisId="views" type="monotone" dataKey="views" name="Lượt xem" stroke="#fa8c16" dot={{ r: 2 }} isAnimationActive={false} />
                  <Line yAxisId="clips" type="monotone" dataKey="newFollowers" name="Follower mới" stroke="#52c41a" dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <Empty description="Chưa có ngày nào được quét trong khoảng này" />
            )}
          </Card>
        </Col>
      </Row>

      <TopClips clips={data?.insights?.topClips} loading={query.isLoading} />

      <Card
        size="small"
        title={
          <Space wrap>
            <span>Tăng trưởng</span>
            <Segmented
              size="small"
              value={groupBy}
              onChange={(v) => setGroupBy(v as 'page' | 'owner' | 'team')}
              options={[
                { label: 'Theo Page', value: 'page' },
                { label: 'Theo người phụ trách', value: 'owner' },
                { label: 'Theo Team', value: 'team' },
              ]}
            />
          </Space>
        }
        extra={<KpiLegend />}
        styles={{ body: { padding: 0 } }}
      >
        {groupBy === 'page' ? (
          <ResponsiveTable<TrendPage>
            rowKey="fanpageId"
            size="small"
            loading={query.isLoading}
            dataSource={data?.pages ?? []}
            columns={columns}
            pagination={false}
            scroll={{ x: scrollXOf(columns) }}
            locale={{ emptyText: <Empty description="Chưa có Page Facebook nào" /> }}
          />
        ) : (
          <GroupTable
            label={groupBy === 'owner' ? 'Người phụ trách' : 'Team'}
            rows={(groupBy === 'owner' ? data?.insights?.owners : data?.insights?.teams) ?? []}
            loading={query.isLoading}
            previous={data?.insights?.previous}
          />
        )}
        <div style={{ padding: '8px 12px' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Ô ngày: xanh = Đạt, đỏ = Chưa đạt, xám = chưa tính, viền chấm = ngày nghỉ, mờ = tạm tính. ▲▼ so với kỳ trước cùng độ dài.
          </Text>
        </div>
      </Card>
    </Space>
  );
}
