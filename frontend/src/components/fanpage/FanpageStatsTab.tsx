'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Card, Col, DatePicker, Empty, Row, Segmented, Select, Skeleton, Space, Table, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { ColumnsType } from 'antd/es/table';
import { InfoCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Legend,
    Line,
    LineChart,
    Pie,
    PieChart,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip as ChartTooltip,
    XAxis,
    YAxis,
} from 'recharts';
import type { GrowthResponse, StatsPageFilters, StatsSummaryPage, StatsSummaryResponse, TopPostRow } from '@/lib/api/fanpages.api';
import { useFanpageStatsGrowth, useFanpageStatsSummary, useFanpageStatsTopPosts } from '@/lib/hooks/useFanpages';
import { fmtNum } from '@/lib/utils/fanpageMetrics';
import { disabledStatsDate, fmtShort, rangePickerPresets, STATS_FMT, type StatsPreset } from '@/lib/utils/fanpageStatsRange';
import { FanpageOutcomesCard } from './FanpageOutcomesCard';
import { FanpageRankingsCard } from './FanpageRankingsCard';
import { FanpageTeamCompareCard } from './FanpageTeamCompareCard';
import { PostTitle } from './PostTitle';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';

const { Text } = Typography;
const { RangePicker } = DatePicker;
const COLORS = ['#1677ff', '#52c41a', '#fa8c16', '#eb2f96', '#722ed1', '#13c2c2', '#faad14', '#f5222d', '#2f54eb', '#a0d911'];
const MAX_COMPARE = 5;

const QUICK_PRESETS: Array<{ value: StatsPreset; label: string }> = [
    { value: '7', label: '7 ngày' },
    { value: '30', label: '30 ngày' },
    { value: '90', label: '90 ngày' },
    { value: '365', label: '12 tháng' },
];

const fmtTick = (v: number) => v.toLocaleString('vi-VN');
const fmtVal = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : String(v ?? ''));
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Nhãn bucket: tuần = 'YYYY-MM-DD' (Thứ Hai) -> DD/MM; tháng = 'YYYY-MM' -> MM/YYYY. */
const bucketLabel = (key: string, groupBy: GrowthResponse['groupBy']) =>
    groupBy === 'month' ? `${key.slice(5, 7)}/${key.slice(0, 4)}` : dayjs(key).format('DD/MM');

type PageFilter = 'all' | 'onTarget' | 'belowTarget' | 'idle';
type Breakdown = 'weekday' | 'platform' | 'owner';

/** Ô số liệu gọn: tiêu đề nhỏ, số to, 1 dòng phụ (tuỳ chọn). */
function StatTile({ title, value, sub, tip, color, onClick }: { title: string; value: ReactNode; sub?: ReactNode; tip?: string; color?: string; onClick?: () => void }) {
    const body = (
        <Card size="small" hoverable={!!onClick} onClick={onClick} style={{ height: '100%' }} styles={{ body: { padding: '10px 12px' } }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
                {title}
                {tip && <InfoCircleOutlined style={{ marginLeft: 4, fontSize: 11 }} />}
            </Text>
            <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.3, color }}>{value}</div>
            {sub != null && <div style={{ fontSize: 12, minHeight: 18 }}>{sub}</div>}
        </Card>
    );
    return tip ? <Tooltip title={tip}>{body}</Tooltip> : body;
}

/** % thay đổi so kỳ trước: ▲ xanh / ▼ đỏ; null = kỳ trước không có bài. */
function Delta({ pct }: { pct: number | null }) {
    if (pct == null) return <Text type="secondary">kỳ trước 0 bài</Text>;
    if (pct === 0) return <Text type="secondary">= kỳ trước</Text>;
    return <Text type={pct > 0 ? 'success' : 'danger'}>{`${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toLocaleString('vi-VN')}% so kỳ trước`}</Text>;
}

interface Props {
    enabled: boolean;
    onOpenDetail: (id: number) => void;
    /** Kỳ đang xem (YYYY-MM-DD) + mốc nhanh đang chọn ('custom' = tự chọn ngày). */
    range: { from: string; to: string };
    preset: StatsPreset;
    onRangeChange: (preset: StatsPreset, range?: { from: string; to: string }) => void;
    /** Bộ lọc Page (cùng URL với tab Danh sách) + thanh lọc dựng sẵn ở trang. */
    filters: StatsPageFilters;
    filterBar?: ReactNode;
}

/**
 * Tab "Thống kê": chọn kỳ (mốc nhanh hoặc khoảng ngày) + bộ lọc Page dùng chung với Danh sách. Tổng quan kỳ (so kỳ trước),
 * số bài theo tuần, phân bổ (thứ / nền tảng / người phụ trách), chi tiết từng Page, tăng trưởng follower, so sánh Team,
 * Khách & Tiền nạp, Xếp hạng, Top bài. Cùng nguồn số liệu với sheet "Thống kê" khi xuất Excel.
 */
export function FanpageStatsTab({ enabled, onOpenDetail, range, preset, onRangeChange, filters, filterBar }: Props) {
    const { can } = useMyPermissions();
    const canRankings = can('fanpage_rankings.view');
    const [compare, setCompare] = useState<number[]>([]);
    const [pageFilter, setPageFilter] = useState<PageFilter>('all');
    const [breakdown, setBreakdown] = useState<Breakdown>('weekday');
    const [pickerFrom, setPickerFrom] = useState<dayjs.Dayjs | null>(null);

    const params = useMemo(() => ({ from: range.from, to: range.to }), [range.from, range.to]);
    const query = useMemo(() => ({ ...params, ...filters }), [params, filters]);
    const hasFilters = Object.values(filters).some((v) => v != null && v !== '');

    const summaryQ = useFanpageStatsSummary(query, enabled);
    const growthQ = useFanpageStatsGrowth({ ...query, pageIds: compare }, enabled);
    const topQ = useFanpageStatsTopPosts({ ...query, limit: 10 }, enabled);
    const g = growthQ.data;
    const sm: StatsSummaryResponse | undefined = summaryQ.data;
    const t = sm?.totals;

    const growthData = useMemo(() => {
        if (!g) return [];
        return g.points.map((p, i) => {
            const row: Record<string, string | number | null> = { label: bucketLabel(p.key, g.groupBy), total: p.total };
            g.perPage.forEach((pp) => (row[`p${pp.id}`] = pp.values[i] ?? null));
            return row;
        });
    }, [g]);

    const weeksData = (sm?.weeks ?? []).map((w) => ({ label: dayjs(w.weekStart).format('DD/MM'), range: `${dayjs(w.weekStart).format('DD/MM')} – ${dayjs(w.weekEnd).format('DD/MM')}`, count: w.count }));
    const perWeekOf = (posts: number) => (t && t.days > 0 ? round1((posts * 7) / t.days) : 0);

    const pageCounts = useMemo(() => {
        const rows = sm?.perPage ?? [];
        const withTarget = rows.filter((r) => r.tracked && r.targetPerWeek);
        const days = sm?.totals.days ?? 0;
        const pw = (r: StatsSummaryPage) => (days > 0 ? (r.posts * 7) / days : 0);
        return {
            all: rows,
            onTarget: withTarget.filter((r) => pw(r) >= (r.targetPerWeek as number)),
            belowTarget: withTarget.filter((r) => pw(r) < (r.targetPerWeek as number)),
            idle: rows.filter((r) => r.tracked && r.posts === 0),
        };
    }, [sm]);
    const pageRows = pageCounts[pageFilter];

    const perPageCols: ColumnsType<StatsSummaryPage> = [
        {
            title: 'Page',
            dataIndex: 'name',
            fixed: 'left',
            render: (n: string, r) => (
                <Space orientation="vertical" size={0}>
                    <Space size={4}>
                        <a onClick={() => onOpenDetail(r.id)}>{n}</a>
                        {!r.tracked && <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>Không theo dõi</Tag>}
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        {[r.platform, r.owner].filter(Boolean).join(' · ') || '—'}
                    </Text>
                </Space>
            ),
        },
        {
            title: 'Số bài',
            dataIndex: 'posts',
            align: 'right',
            width: 100,
            sorter: (a, b) => a.posts - b.posts,
            render: (n: number, r) => {
                const d = n - r.postsPrev;
                return (
                    <Tooltip title={`Kỳ trước: ${r.postsPrev} bài`}>
                        <Text strong>{n}</Text>{' '}
                        {d !== 0 && <Text type={d > 0 ? 'success' : 'danger'} style={{ fontSize: 12 }}>{`${d > 0 ? '+' : ''}${d}`}</Text>}
                    </Tooltip>
                );
            },
        },
        { title: 'Ngày có bài', dataIndex: 'activeDays', align: 'right', width: 105, sorter: (a, b) => a.activeDays - b.activeDays },
        {
            title: 'Bài / tuần',
            key: 'perWeek',
            width: 140,
            sorter: (a, b) => a.posts - b.posts,
            render: (_, r) => {
                const per = perWeekOf(r.posts);
                return (
                    <Space size={4}>
                        <Text>{per.toLocaleString('vi-VN')}</Text>
                        {r.targetPerWeek ? (
                            <Tooltip title={`Mục tiêu ${r.targetPerWeek} bài/tuần`}>
                                <Tag color={per >= r.targetPerWeek ? 'success' : 'warning'} style={{ marginInlineEnd: 0 }}>
                                    /{r.targetPerWeek}
                                </Tag>
                            </Tooltip>
                        ) : null}
                    </Space>
                );
            },
        },
        {
            title: <Tooltip title="Số tuần (Thứ 2 – CN) có số bài ≥ mục tiêu">Tuần đạt</Tooltip>,
            key: 'weeksHit',
            align: 'right',
            width: 95,
            sorter: (a, b) => (a.weeksHit ?? -1) - (b.weeksHit ?? -1),
            render: (_, r) => (r.weeksHit == null ? <Text type="secondary">—</Text> : `${r.weeksHit}/${t?.weeks ?? 0}`),
        },
        {
            title: 'Lượt xem',
            dataIndex: 'views',
            align: 'right',
            width: 120,
            sorter: (a, b) => a.views - b.views,
            render: (n: number, r) =>
                r.postsWithViews > 0 ? (
                    <Tooltip title={`${r.postsWithViews}/${r.posts} bài đã có lượt xem · TB ${fmtNum(r.avgViews)}/bài`}>{fmtNum(n)}</Tooltip>
                ) : (
                    <Text type="secondary">—</Text>
                ),
        },
        {
            title: 'Tương tác',
            key: 'engage',
            align: 'right',
            width: 110,
            sorter: (a, b) => a.likes + a.comments + a.shares - (b.likes + b.comments + b.shares),
            render: (_, r) => {
                const sum = r.likes + r.comments + r.shares;
                return sum > 0 ? <Tooltip title={`Cảm xúc ${fmtNum(r.likes)} · Bình luận ${fmtNum(r.comments)} · Chia sẻ ${fmtNum(r.shares)}`}>{fmtNum(sum)}</Tooltip> : <Text type="secondary">—</Text>;
            },
        },
        {
            title: 'Bài gần nhất',
            dataIndex: 'lastPostDate',
            width: 115,
            sorter: (a, b) => (a.lastPostDate ?? '').localeCompare(b.lastPostDate ?? ''),
            render: (d: string | null) => (d ? dayjs(d).format('DD/MM/YYYY') : <Text type="secondary">—</Text>),
        },
    ];

    const topCols: ColumnsType<TopPostRow> = [
        {
            title: 'Bài đăng',
            key: 'post',
            render: (_: unknown, p) => (
                <Space orientation="vertical" size={0}>
                    <PostTitle text={p.title} href={p.url} fallback="Mở bài đăng" />
                    <a onClick={() => onOpenDetail(p.fanpageId)} style={{ fontSize: 12 }}>
                        {p.fanpageName}
                    </a>
                </Space>
            ),
        },
        { title: 'Ngày đăng', dataIndex: 'postedDate', width: 105, render: (d: string | null) => (d ? dayjs(d).format('DD/MM/YYYY') : '—') },
        { title: 'Lượt xem', dataIndex: 'views', align: 'right', width: 110, render: (n: number | null) => <Text strong>{fmtNum(n)}</Text> },
    ];

    const gainText = g ? (g.gain.pagesWithGain > 0 ? `${g.gain.total > 0 ? '+' : g.gain.total < 0 ? '−' : ''}${Math.abs(g.gain.total).toLocaleString('vi-VN')}` : '—') : '—';
    const gainColor = g && g.gain.pagesWithGain > 0 ? (g.gain.total > 0 ? '#389e0d' : g.gain.total < 0 ? '#cf1322' : undefined) : undefined;
    const engage = t ? t.likes + t.comments + t.shares : 0;

    const breakdownChart = () => {
        if (!sm) return null;
        if (breakdown === 'weekday') {
            return (
                <BarChart data={sm.byWeekday} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                    <XAxis dataKey="label" tickFormatter={(l: string) => l.replace('Thứ ', 'T').replace('Chủ nhật', 'CN')} />
                    <YAxis allowDecimals={false} width={36} />
                    <ChartTooltip formatter={fmtVal} />
                    <Bar dataKey="posts" name="Số bài" fill={COLORS[4]} radius={[3, 3, 0, 0]} />
                </BarChart>
            );
        }
        if (breakdown === 'platform') {
            const data = sm.byPlatform.filter((p) => p.posts > 0);
            if (!data.length) return null;
            return (
                <PieChart>
                    <Pie data={data} dataKey="posts" nameKey="name" innerRadius="45%" outerRadius="75%" paddingAngle={1}>
                        {data.map((p, i) => (
                            <Cell key={String(p.id)} fill={p.color || COLORS[i % COLORS.length]} />
                        ))}
                    </Pie>
                    <ChartTooltip formatter={fmtVal} />
                    <Legend />
                </PieChart>
            );
        }
        const data = sm.byOwner.filter((o) => o.posts > 0).slice(0, 8);
        if (!data.length) return null;
        return (
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                <XAxis type="number" allowDecimals={false} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12 }} />
                <ChartTooltip formatter={fmtVal} />
                <Bar dataKey="posts" name="Số bài" fill={COLORS[5]} radius={[0, 3, 3, 0]} />
            </BarChart>
        );
    };

    if (!enabled) return null;
    return (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
                <Space wrap>
                    <Segmented
                        value={QUICK_PRESETS.some((p) => p.value === preset) ? preset : undefined}
                        onChange={(v) => onRangeChange(v as StatsPreset)}
                        options={QUICK_PRESETS}
                    />
                    <RangePicker
                        allowClear={false}
                        format="DD/MM/YYYY"
                        value={[dayjs(range.from), dayjs(range.to)]}
                        presets={rangePickerPresets()}
                        disabledDate={(d) => disabledStatsDate(d, pickerFrom)}
                        onCalendarChange={(v) => setPickerFrom(v?.[0] ?? null)}
                        onOpenChange={(o) => !o && setPickerFrom(null)}
                        onChange={(v) => {
                            if (v?.[0] && v[1]) onRangeChange('custom', { from: v[0].format(STATS_FMT), to: v[1].format(STATS_FMT) });
                        }}
                    />
                </Space>
                {sm && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        {t?.days} ngày · so với kỳ trước {fmtShort(sm.prevFrom)} – {fmtShort(sm.prevTo)}
                    </Text>
                )}
            </Space>

            {filterBar}
            {hasFilters && (
                <Text type="secondary" style={{ fontSize: 12, marginTop: -8 }}>
                    <InfoCircleOutlined /> Bộ lọc áp dụng cho mọi khối, trừ <i>Khách &amp; Tiền nạp</i> và <i>Xếp hạng</i> (chỉ theo kỳ).
                </Text>
            )}

            <Row gutter={[8, 8]}>
                {[
                    <StatTile key="posts" title="Tổng bài" value={t ? fmtNum(t.posts) : '—'} sub={t && <Delta pct={t.postsChangePct} />} tip={t ? `Kỳ trước: ${t.postsPrev} bài` : undefined} />,
                    <StatTile
                        key="avg"
                        title="Bài TB / tuần"
                        value={t ? t.avgPostsPerWeek.toLocaleString('vi-VN') : '—'}
                        sub={t && <Text type="secondary">{t.weeklyTarget > 0 ? `mục tiêu ${t.weeklyTarget}` : 'chưa đặt mục tiêu'}</Text>}
                    />,
                    <StatTile
                        key="weeks"
                        title="Tuần đạt mục tiêu"
                        value={t?.weeksHit != null ? `${t.weeksHit}/${t.weeks}` : '—'}
                        sub={t && t.pagesWithTarget > 0 && <Text type="secondary">{`${t.pagesOnTarget}/${t.pagesWithTarget} Page đạt`}</Text>}
                        tip="Tuần (Thứ 2 – CN) có tổng số bài ≥ tổng mục tiêu bài/tuần của các Page đang theo dõi"
                    />,
                    <StatTile
                        key="active"
                        title="Page có bài"
                        value={t ? `${t.activeTrackedPages}/${t.trackedPages}` : '—'}
                        sub={t && t.idleTrackedPages > 0 ? <Text type="warning">{`${t.idleTrackedPages} Page không có bài`}</Text> : <Text type="secondary">đang theo dõi</Text>}
                        onClick={t && t.idleTrackedPages > 0 ? () => setPageFilter('idle') : undefined}
                    />,
                    <StatTile
                        key="views"
                        title="Lượt xem"
                        value={t ? fmtNum(t.views) : '—'}
                        sub={t && <Text type="secondary">{t.avgViewsPerPost != null ? `TB ${fmtNum(t.avgViewsPerPost)}/bài` : 'chưa có số'}</Text>}
                        tip={t ? `${t.postsWithViews}/${t.posts} bài đã có lượt xem (bot quét)` : undefined}
                    />,
                    <StatTile
                        key="engage"
                        title="Tương tác"
                        value={t ? fmtNum(engage) : '—'}
                        sub={t && <Text type="secondary">cảm xúc · bình luận · chia sẻ</Text>}
                        tip={t ? `Cảm xúc ${fmtNum(t.likes)} · Bình luận ${fmtNum(t.comments)} · Chia sẻ ${fmtNum(t.shares)}` : undefined}
                    />,
                    <StatTile
                        key="gain"
                        title="Follower tăng"
                        value={gainText}
                        color={gainColor}
                        sub={g && <Text type="secondary">{g.pagesWithoutMetrics > 0 ? `${g.pagesWithoutMetrics} Page chưa có số` : `${g.gain.pagesWithGain} Page đủ số liệu`}</Text>}
                    />,
                ].map((tile) => (
                    <Col key={tile.key} flex="1 1 150px">
                        {summaryQ.isLoading && tile.key !== 'gain' ? <Card size="small"><Skeleton active paragraph={false} /></Card> : tile}
                    </Col>
                ))}
            </Row>

            <Row gutter={[12, 12]}>
                <Col xs={24} lg={14}>
                    <Card size="small" title="Số bài theo tuần" style={{ height: '100%' }}>
                        {summaryQ.isLoading || !sm ? (
                            <Skeleton active />
                        ) : weeksData.length === 0 ? (
                            <Empty description="Chưa có bài trong kỳ" />
                        ) : (
                            <div style={{ width: '100%', height: 240 }}>
                                <ResponsiveContainer>
                                    <BarChart data={weeksData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                                        <XAxis dataKey="label" />
                                        <YAxis allowDecimals={false} width={40} />
                                        <ChartTooltip formatter={fmtVal} labelFormatter={(_, p) => `Tuần ${String(p?.[0]?.payload?.range ?? '')}`} />
                                        <Bar dataKey="count" name="Số bài" fill={COLORS[0]} radius={[3, 3, 0, 0]} />
                                        {sm.totals.weeklyTarget > 0 && (
                                            <ReferenceLine
                                                y={sm.totals.weeklyTarget}
                                                stroke="#fa8c16"
                                                strokeDasharray="4 3"
                                                label={{ value: `Mục tiêu ${sm.totals.weeklyTarget}`, position: 'insideTopRight', fontSize: 12 }}
                                            />
                                        )}
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </Card>
                </Col>
                <Col xs={24} lg={10}>
                    <Card
                        size="small"
                        title="Phân bổ số bài"
                        style={{ height: '100%' }}
                        extra={
                            <Segmented
                                size="small"
                                value={breakdown}
                                onChange={(v) => setBreakdown(v as Breakdown)}
                                options={[
                                    { value: 'weekday', label: 'Theo thứ' },
                                    { value: 'platform', label: 'Nền tảng' },
                                    { value: 'owner', label: 'Người phụ trách' },
                                ]}
                            />
                        }
                    >
                        {summaryQ.isLoading || !sm ? (
                            <Skeleton active />
                        ) : sm.totals.posts === 0 ? (
                            <Empty description="Chưa có bài trong kỳ" />
                        ) : (
                            <div style={{ width: '100%', height: 240 }}>
                                <ResponsiveContainer>{breakdownChart() ?? <Empty />}</ResponsiveContainer>
                            </div>
                        )}
                    </Card>
                </Col>
            </Row>

            <Card
                size="small"
                title="Chi tiết từng Page"
                extra={
                    sm && (
                        <Segmented
                            size="small"
                            value={pageFilter}
                            onChange={(v) => setPageFilter(v as PageFilter)}
                            options={[
                                { value: 'all', label: `Tất cả ${pageCounts.all.length}` },
                                { value: 'onTarget', label: `Đạt mục tiêu ${pageCounts.onTarget.length}` },
                                { value: 'belowTarget', label: `Chưa đạt ${pageCounts.belowTarget.length}` },
                                { value: 'idle', label: `Không có bài ${pageCounts.idle.length}` },
                            ]}
                        />
                    )
                }
            >
                {summaryQ.isLoading || !sm ? (
                    <Skeleton active />
                ) : (
                    <Table<StatsSummaryPage>
                        size="small"
                        rowKey="id"
                        columns={perPageCols}
                        dataSource={pageRows}
                        pagination={{ pageSize: 10, hideOnSinglePage: true, size: 'small', showSizeChanger: false }}
                        scroll={{ x: 'max-content' }}
                        locale={{ emptyText: <Empty description="Không có Page nào" /> }}
                    />
                )}
            </Card>

            <Card size="small" title="Tăng trưởng follower">
                {growthQ.isLoading || !g ? (
                    <Skeleton active />
                ) : (
                    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                        {g.pagesWithoutMetrics > 0 && (
                            <Alert type="info" showIcon title={`${g.pagesWithoutMetrics} Page chưa có số liệu follower — không tính vào tổng (không coi là 0).`} />
                        )}
                        <Select
                            mode="multiple"
                            allowClear
                            showSearch={{ optionFilterProp: 'label' }}
                            style={{ width: '100%' }}
                            placeholder={`So sánh từng Page (tối đa ${MAX_COMPARE})`}
                            value={compare}
                            onChange={(v) => setCompare(v.slice(0, MAX_COMPARE))}
                            options={g.pages.map((p) => ({ value: p.id, label: p.name, disabled: compare.length >= MAX_COMPARE && !compare.includes(p.id) }))}
                        />
                        {growthData.length === 0 || g.points.every((p) => p.pagesWithData === 0) ? (
                            <Empty description="Chưa có số liệu follower trong kỳ này" />
                        ) : (
                            <div style={{ width: '100%', height: 260 }}>
                                <ResponsiveContainer>
                                    <LineChart data={growthData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                                        <XAxis dataKey="label" />
                                        <YAxis width={70} domain={['auto', 'auto']} tickFormatter={fmtTick} />
                                        <ChartTooltip formatter={fmtVal} />
                                        <Legend />
                                        <Line type="monotone" dataKey="total" name="Tổng" stroke={COLORS[0]} strokeWidth={2} dot={growthData.length < 20} connectNulls />
                                        {g.perPage.map((pp, i) => (
                                            <Line key={pp.id} type="monotone" dataKey={`p${pp.id}`} name={pp.name} stroke={COLORS[(i + 1) % COLORS.length]} strokeDasharray="4 3" dot={false} connectNulls />
                                        ))}
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                        {g.pageRows.length > 0 && (
                            <Table
                                size="small"
                                rowKey="id"
                                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                                dataSource={g.pageRows}
                                scroll={{ x: 'max-content' }}
                                columns={[
                                    { title: 'Page', dataIndex: 'name', render: (n: string, r: GrowthResponse['pageRows'][number]) => <a onClick={() => onOpenDetail(r.id)}>{n}</a> },
                                    { title: 'Followers', dataIndex: 'followers', align: 'right' as const, render: fmtNum },
                                    {
                                        title: 'Tăng/giảm',
                                        dataIndex: 'gain',
                                        align: 'right' as const,
                                        render: (n: number, r: GrowthResponse['pageRows'][number]) => (
                                            <span title={`So với số liệu ngày ${dayjs(r.baselineDate).format('DD/MM/YYYY')}`}>
                                                <Text type={n > 0 ? 'success' : n < 0 ? 'danger' : undefined}>{`${n > 0 ? '+' : ''}${fmtNum(n)}`}</Text>
                                            </span>
                                        ),
                                    },
                                    { title: 'Mốc so sánh', dataIndex: 'baselineDate', width: 120, render: (d: string) => dayjs(d).format('DD/MM/YYYY') },
                                ]}
                            />
                        )}
                    </Space>
                )}
            </Card>

            <FanpageTeamCompareCard params={query} enabled={enabled} />

            <FanpageOutcomesCard params={params} enabled={enabled} onOpenDetail={onOpenDetail} />

            {canRankings && <FanpageRankingsCard params={params} enabled={enabled} />}

            <Card size="small" title="Top bài (theo lượt xem)">
                {topQ.isLoading || !topQ.data ? (
                    <Skeleton active />
                ) : (
                    <Space orientation="vertical" style={{ width: '100%' }}>
                        {topQ.data.postsWithoutMetrics > 0 && (
                            <Text type="secondary">{topQ.data.postsWithoutMetrics} bài trong kỳ bot chưa quét được lượt xem nên không xuất hiện ở đây.</Text>
                        )}
                        <Table<TopPostRow>
                            size="small"
                            rowKey="id"
                            columns={topCols}
                            dataSource={topQ.data.posts}
                            pagination={false}
                            scroll={{ x: 'max-content' }}
                            locale={{ emptyText: <Empty description="Chưa có bài nào có lượt xem (bot quét)" /> }}
                        />
                    </Space>
                )}
            </Card>
        </Space>
    );
}
