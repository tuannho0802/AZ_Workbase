'use client';

import { Button, Empty, Pagination, Progress, Space, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { RightOutlined } from '@ant-design/icons';
import { useState } from 'react';
import type { PerformanceUserRow } from '@/lib/api/periodic-task-performance.api';
import { completionColor, lateRateColor, percentOf } from '@/lib/utils/periodicTaskPerformance';

const { Text } = Typography;
const PAGE_SIZE = 10;

/**
 * Trang Hiệu suất công việc - bản MOBILE của bảng nhân viên (bảng 14 cột + 2 cột cố định trên màn hẹp chỉ còn thấy
 * Nhân viên / Thao tác, các số liệu bị đẩy khuất). Mỗi nhân viên 1 thẻ: % hoàn thành (thanh tiến độ), các số chính
 * dạng lưới 3 cột có nhãn, nút "Xem chi tiết" rõ ràng. Cùng dữ liệu `PerformanceUserRow` với bảng desktop.
 */
export function PerformanceMobileList({
    rows,
    loading,
    onOpen,
}: {
    rows: PerformanceUserRow[];
    loading?: boolean;
    onOpen: (row: PerformanceUserRow) => void;
}) {
    const { token } = theme.useToken();
    const [page, setPage] = useState(1);
    if (!loading && rows.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có Task nào trong khoảng đã chọn" />;
    const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const cell = (label: string, value: React.ReactNode, color?: string) => (
        <div style={{ background: token.colorFillQuaternary, borderRadius: 6, padding: '6px 8px', minWidth: 0 }}>
            <div style={{ fontSize: 11, color: token.colorTextSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
            <div style={{ fontSize: 15, fontWeight: 600, color }}>{value}</div>
        </div>
    );

    return (
        <Space orientation="vertical" size={10} style={{ width: '100%' }}>
            {shown.map((r) => {
                const flagged = r.completedLate + r.overdueNotCompleted;
                const pct = r.completionRatePercent;
                const late = lateRateColor(r.lateRatePercent);
                return (
                    <div key={r.userId} style={{ border: `1px solid ${token.colorBorderSecondary}`, borderRadius: 8, padding: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <Text strong style={{ fontSize: 15 }}>
                                {r.userName}
                            </Text>
                            {r.lateRatePercent != null && (
                                <Tag color={late === 'default' ? undefined : late} style={{ marginInlineEnd: 0 }}>
                                    Muộn {r.lateRatePercent}%
                                </Tag>
                            )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0 8px' }}>
                            <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                                Hoàn thành
                            </Text>
                            <Progress percent={pct ?? 0} size="small" strokeColor={completionColor(pct)} format={() => (pct == null ? '—' : `${pct}%`)} style={{ margin: 0, flex: 1 }} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                            {cell('Task chính', r.total)}
                            {cell('Task phụ', r.secondaryTotal)}
                            {cell('Đúng hạn', r.completedOnTime, '#52c41a')}
                            {cell('Xong muộn', r.completedLate, r.completedLate ? '#faad14' : undefined)}
                            {cell('Quá hạn', r.overdueNotCompleted, r.overdueNotCompleted ? '#f5222d' : undefined)}
                            {cell('Trong hạn', r.pendingFuture)}
                            {cell('Checklist chính', r.checklistTotal ? `${percentOf(r.checklistDone, r.checklistTotal)}%` : '—')}
                            {cell('% Đang làm', r.inProgressRatePercent == null ? '—' : `${r.inProgressRatePercent}%`, '#1677ff')}
                            {cell('% Xem xét', r.inReviewRatePercent == null ? '—' : `${r.inReviewRatePercent}%`, '#722ed1')}
                        </div>
                        <Button block style={{ marginTop: 10 }} onClick={() => onOpen(r)} icon={<RightOutlined />} iconPlacement="end">
                            Xem chi tiết Task{flagged > 0 ? ` (${flagged} cần lưu ý)` : ''}
                        </Button>
                    </div>
                );
            })}
            {rows.length > PAGE_SIZE && (
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Pagination simple current={page} pageSize={PAGE_SIZE} total={rows.length} onChange={setPage} />
                </div>
            )}
        </Space>
    );
}
