'use client';

import { useMemo, useState } from 'react';
import { Alert, Card, Empty, Segmented, Skeleton, Space, Table, Tooltip, Typography } from 'antd';
import { TrophyOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import type { StatsQuery, TeamCompareRow } from '@/lib/api/fanpages.api';
import { useFanpageStatsTeams } from '@/lib/hooks/useFanpages';
import { fmtNum } from '@/lib/utils/fanpageMetrics';
import { TeamTag } from './TeamTag';

const { Text } = Typography;

const fmtTick = (v: number) => v.toLocaleString('vi-VN');
const fmtVal = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : String(v ?? ''));
const dm = (d: string) => dayjs(d).format('DD/MM');

/** "+12,5%" / "−3%" / "—" có màu theo chiều tăng giảm. */
function Pct({ v }: { v: number | null }) {
    if (v == null) return <Text type="secondary">—</Text>;
    const s = `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('vi-VN')}%`;
    return <Text type={v > 0 ? 'success' : v < 0 ? 'danger' : 'secondary'}>{s}</Text>;
}

function Signed({ v }: { v: number }) {
    return <Text type={v > 0 ? 'success' : v < 0 ? 'danger' : undefined}>{`${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('vi-VN')}`}</Text>;
}

type ChartKey = 'followers' | 'activity';

/**
 * So sánh các Team (Team A, B, C...) trong kỳ đang chọn ở tab Thống kê: hạng theo follower tăng, % tăng trưởng, số bài kỳ
 * này vs kỳ trước, lượt xem / tương tác bài; biểu đồ follower theo tuần/tháng của từng team hoặc cột bài & tương tác.
 * Page thuộc team của người phụ trách CHÍNH; "Chưa có team" = Page của người chưa được phân team.
 */
export function FanpageTeamCompareCard({ params, enabled }: { params: StatsQuery; enabled: boolean }) {
    const q = useFanpageStatsTeams(params, enabled);
    const [chart, setChart] = useState<ChartKey>('followers');
    const d = q.data;

    const lineData = useMemo(() => {
        if (!d) return [];
        return d.buckets.map((key, i) => {
            const row: Record<string, string | number> = { label: d.groupBy === 'month' ? `${key.slice(5, 7)}/${key.slice(0, 4)}` : dm(key) };
            d.teams.forEach((t) => (row[`t${t.teamId}`] = t.series[i] ?? 0));
            return row;
        });
    }, [d]);
    const barData = (d?.teams ?? []).map((t) => ({ name: t.name, posts: t.posts, postsPrev: t.postsPrev, interactions: t.likes + t.comments + t.shares }));

    const cols: ColumnsType<TeamCompareRow> = [
        {
            title: 'Hạng',
            dataIndex: 'rank',
            width: 64,
            align: 'center',
            render: (r: number, t) => (t.pages === 0 ? <Text type="secondary">—</Text> : r === 1 ? <TrophyOutlined style={{ color: '#faad14', fontSize: 16 }} /> : r),
        },
        {
            title: 'Team',
            key: 'team',
            width: 150,
            render: (_: unknown, t) => (
                <Space orientation="vertical" size={0}>
                    <TeamTag team={t.teamId === 0 ? null : t} />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        {t.teamId === 0 ? 'người chưa phân team' : `${t.members} người`} · {t.pages} Page
                    </Text>
                </Space>
            ),
        },
        { title: 'Follower', dataIndex: 'followers', align: 'right', width: 105, render: fmtNum },
        {
            title: (
                <Tooltip title="Follower tăng trong kỳ (chỉ tính Page đủ dữ liệu so sánh) và % so với đầu kỳ">
                    <span>Tăng trưởng follower</span>
                </Tooltip>
            ),
            key: 'gain',
            width: 150,
            align: 'right',
            sorter: (a, b) => a.gain - b.gain,
            defaultSortOrder: 'descend',
            render: (_: unknown, t) =>
                t.pagesWithGain === 0 ? (
                    <Text type="secondary">Chưa đủ dữ liệu</Text>
                ) : (
                    <Space orientation="vertical" size={0} style={{ alignItems: 'flex-end' }}>
                        <Signed v={t.gain} />
                        <Pct v={t.gainPct} />
                    </Space>
                ),
        },
        {
            title: (
                <Tooltip title={d ? `Kỳ trước: ${dm(d.prevFrom)}–${dm(d.prevTo)}` : ''}>
                    <span>Số bài (so kỳ trước)</span>
                </Tooltip>
            ),
            key: 'posts',
            width: 140,
            align: 'right',
            sorter: (a, b) => a.posts - b.posts,
            render: (_: unknown, t) => (
                <Space orientation="vertical" size={0} style={{ alignItems: 'flex-end' }}>
                    <span>
                        {fmtNum(t.posts)} <Text type="secondary" style={{ fontSize: 12 }}>/ {fmtNum(t.postsPrev)}</Text>
                    </span>
                    <Pct v={t.postsChangePct} />
                </Space>
            ),
        },
        { title: 'Bài / Page', dataIndex: 'postsPerPage', width: 90, align: 'right', render: (v: number | null) => (v == null ? '—' : v.toLocaleString('vi-VN')) },
        { title: 'Lượt xem', dataIndex: 'views', width: 105, align: 'right', sorter: (a, b) => a.views - b.views, render: fmtNum },
        { title: 'Xem / bài', dataIndex: 'viewsPerPost', width: 90, align: 'right', render: (v: number | null) => fmtNum(v) },
        {
            title: 'Cảm xúc · BL · Chia sẻ',
            key: 'eng',
            width: 150,
            align: 'right',
            render: (_: unknown, t) => `${fmtNum(t.likes)} · ${fmtNum(t.comments)} · ${fmtNum(t.shares)}`,
        },
    ];

    const best = d?.teams.find((t) => t.rank === 1 && t.pages > 0 && t.pagesWithGain > 0);

    return (
        <Card
            size="small"
            title="So sánh Team"
            extra={
                <Segmented
                    size="small"
                    value={chart}
                    onChange={(v) => setChart(v as ChartKey)}
                    options={[
                        { value: 'followers', label: 'Follower theo thời gian' },
                        { value: 'activity', label: 'Bài & tương tác' },
                    ]}
                />
            }
        >
            {q.isError ? (
                <Alert type="error" showIcon title="Không tải được số liệu so sánh team" />
            ) : q.isLoading || !d ? (
                <Skeleton active />
            ) : d.teams.length === 0 ? (
                <Empty description="Chưa có team nào. Admin bấm nút Team ở đầu trang để phân nhân sự." />
            ) : (
                <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                    {best && (
                        <Text>
                            <TrophyOutlined style={{ color: '#faad14' }} /> <b>{best.name}</b> tăng follower nhiều nhất kỳ này:{' '}
                            <Signed v={best.gain} /> (<Pct v={best.gainPct} />).
                        </Text>
                    )}
                    <div style={{ width: '100%', height: 260 }}>
                        <ResponsiveContainer>
                            {chart === 'followers' ? (
                                <LineChart data={lineData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                                    <XAxis dataKey="label" />
                                    <YAxis width={70} tickFormatter={fmtTick} />
                                    <ChartTooltip formatter={fmtVal} />
                                    <Legend />
                                    {d.teams.map((t) => (
                                        <Line key={t.teamId} type="monotone" dataKey={`t${t.teamId}`} name={t.name} stroke={t.color} strokeWidth={2} dot={lineData.length < 20} />
                                    ))}
                                </LineChart>
                            ) : (
                                <BarChart data={barData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                                    <XAxis dataKey="name" />
                                    <YAxis yAxisId="l" width={50} tickFormatter={fmtTick} />
                                    <YAxis yAxisId="r" orientation="right" width={70} tickFormatter={fmtTick} />
                                    <ChartTooltip formatter={fmtVal} />
                                    <Legend />
                                    <Bar yAxisId="l" dataKey="posts" name="Số bài kỳ này" fill="#1677ff" />
                                    <Bar yAxisId="l" dataKey="postsPrev" name="Số bài kỳ trước" fill="#bfbfbf" />
                                    <Bar yAxisId="r" dataKey="interactions" name="Tương tác (cảm xúc + BL + chia sẻ)" fill="#fa8c16" />
                                </BarChart>
                            )}
                        </ResponsiveContainer>
                    </div>
                    <Table<TeamCompareRow> rowKey="teamId" size="small" columns={cols} dataSource={d.teams} pagination={false} scroll={{ x: 'max-content' }} />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        Page thuộc team của người phụ trách chính. Hạng xếp theo follower tăng trong kỳ. Số bài so với kỳ trước cùng độ dài (
                        {dm(d.prevFrom)}–{dm(d.prevTo)}). Follower, bài và tương tác do bot quét Facebook cập nhật.
                    </Text>
                </Space>
            )}
        </Card>
    );
}
