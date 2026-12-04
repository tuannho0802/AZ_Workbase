'use client';

import { useState } from 'react';
import { Alert, App, Button, Card, Empty, InputNumber, Progress, Space, Table, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LockOutlined, RobotOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import { METRIC_KEYS, type FanpageFlags, type FanpageSnapshot, type FanpageTarget, type MetricKey } from '@/lib/api/fanpages.api';
import { useFanpageSnapshots, useFanpageTargets, useSetFanpageTarget } from '@/lib/hooks/useFanpages';
import { METRIC_LABELS, fmtNum, formatPeriod, monthOfDate, targetProgress } from '@/lib/utils/fanpageMetrics';
import { toastApiError } from '@/lib/utils/error-message.util';

const { Text } = Typography;
const FMT = 'YYYY-MM-DD';

interface Props {
    fanpageId: number;
    flags: FanpageFlags;
    archived: boolean;
}

const fmtInput = (v: string | number | undefined): string => (v == null || v === '' ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
const parseInput = (v: string | undefined): number => Number((v ?? '').replace(/\./g, ''));

/**
 * Tab "Số liệu" của Drawer: chart follower + bảng số liệu CHỈ XEM (bot quét Facebook ghi; không ai nhập / sửa / xoá tay,
 * kể cả Admin) + mục tiêu tháng (kế hoạch, người có `fanpage_metrics.manage` đặt được).
 */
export function FanpageSnapshotsTab({ fanpageId, flags, archived }: Props) {
    const { message } = App.useApp();
    const { snapshots, isLoading } = useFanpageSnapshots(fanpageId);
    const { targets } = useFanpageTargets(fanpageId);
    const targetMut = useSetFanpageTarget(fanpageId);
    const canSetTarget = !!flags.canManageMetrics && !archived;

    const month = monthOfDate(dayjs().format(FMT));
    const currentTarget = targets.find((t) => t.month === month) ?? null;
    const [targetDraft, setTargetDraft] = useState<number | null | undefined>(undefined); // undefined = chưa chạm
    const targetValue = targetDraft === undefined ? (currentTarget?.targetFollowerGain ?? null) : targetDraft;

    const saveTarget = async () => {
        try {
            await targetMut.mutateAsync({ month, target: targetValue });
            setTargetDraft(undefined);
            message.success(targetValue == null ? 'Đã bỏ mục tiêu tháng' : 'Đã đặt mục tiêu tháng');
        } catch (err) {
            toastApiError(message, err, 'Không thể đặt mục tiêu');
        }
    };

    const chartData = snapshots
        .filter((s) => s.followers != null)
        .slice()
        .reverse()
        .map((s) => ({ label: dayjs(s.snapshotDate).format('DD/MM'), followers: s.followers }));

    const columns: ColumnsType<FanpageSnapshot> = [
        { title: 'Kỳ / Ngày', key: 'period', width: 150, render: (_: unknown, s) => formatPeriod(s.snapshotDate, s.periodStart) },
        ...METRIC_KEYS.map((k: MetricKey) => ({ title: METRIC_LABELS[k], dataIndex: k, align: 'right' as const, render: fmtNum })),
        { title: 'Ghi chú', dataIndex: 'note', ellipsis: true, render: (n: string | null) => n ?? '—' },
        { title: 'Nguồn', key: 'by', width: 150, render: (_: unknown, s) =>
                s.source === 'bot' ? (
                    <Tooltip title="Follower do bot quét Facebook ghi (Báo cáo KPI Fanpage).">
                        <Tag color="purple" icon={<RobotOutlined />}>Bot</Tag>
                    </Tooltip>
                ) : (
                    <Tooltip title="Số nhập tay trước khi khoá số liệu (giữ để xem lịch sử).">
                        <span>{(s.updatedBy ?? s.createdBy)?.name ?? '—'} (nhập tay cũ)</span>
                    </Tooltip>
                ),
        },
    ];

    const targetColumns: ColumnsType<FanpageTarget> = [
        { title: 'Tháng', dataIndex: 'month', width: 90, render: (m: string) => `${m.slice(5)}/${m.slice(0, 4)}` },
        { title: 'Mục tiêu (+follower)', dataIndex: 'targetFollowerGain', align: 'right', render: fmtNum },
        { title: 'Thực tế', dataIndex: 'actualGain', align: 'right', render: (n: number | null) => (n == null ? <Text type="secondary">Chưa đủ số liệu</Text> : `${n > 0 ? '+' : ''}${fmtNum(n)}`) },
        {
            title: 'Tiến độ',
            key: 'progress',
            width: 140,
            render: (_: unknown, t) => {
                const pct = targetProgress(t.actualGain, t.targetFollowerGain);
                return pct == null ? '—' : <Progress percent={pct} size="small" />;
            },
        },
    ];

    return (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            {chartData.length >= 2 && (
                <div style={{ width: '100%', height: 200 }}>
                    <ResponsiveContainer>
                        <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                            <XAxis dataKey="label" />
                            <YAxis width={70} domain={['auto', 'auto']} tickFormatter={(v: number) => v.toLocaleString('vi-VN')} />
                            <ChartTooltip formatter={(v) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : String(v))} />
                            <Line type="monotone" dataKey="followers" name="Followers" stroke="#1677ff" strokeWidth={2} dot={chartData.length < 20} />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
            )}
            <Alert
                type="info"
                showIcon
                icon={<LockOutlined />}
                title="Số liệu chỉ xem"
                description="Follower do bot quét Facebook cập nhật tự động. Không ai (kể cả Admin) nhập, sửa hay xoá số liệu để thông tin minh bạch."
            />
            <Table<FanpageSnapshot>
                rowKey="id"
                size="small"
                loading={isLoading}
                columns={columns}
                dataSource={snapshots}
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                scroll={{ x: 'max-content' }}
                locale={{ emptyText: <Empty description="Chưa có số liệu nào" /> }}
            />

            <Card size="small" title={`Mục tiêu follower tháng ${month.slice(5)}/${month.slice(0, 4)}`}>
                {canSetTarget && (
                    <Space wrap style={{ marginBottom: targets.length ? 12 : 0 }}>
                        <InputNumber
                            min={0}
                            precision={0}
                            value={targetValue}
                            onChange={(v) => setTargetDraft(v == null ? null : Number(v))}
                            formatter={fmtInput}
                            parser={parseInput}
                            placeholder="Chưa đặt"
                            prefix="+"
                            suffix="follower"
                        />
                        <Button
                            type="primary"
                            disabled={targetDraft === undefined || targetValue === (currentTarget?.targetFollowerGain ?? null)}
                            loading={targetMut.isPending}
                            onClick={saveTarget}
                        >
                            Lưu
                        </Button>
                        <Text type="secondary">Chỉ để báo cáo, không tạo nhắc việc.</Text>
                    </Space>
                )}
                {targets.length > 0 ? (
                    <Table<FanpageTarget> rowKey="month" size="small" columns={targetColumns} dataSource={targets} pagination={false} />
                ) : (
                    !canSetTarget && <Text type="secondary">Chưa đặt mục tiêu nào.</Text>
                )}
            </Card>

        </Space>
    );
}
