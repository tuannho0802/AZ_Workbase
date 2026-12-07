'use client';

import { useMemo } from 'react';
import dayjs, { Dayjs } from 'dayjs';
import { Empty, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { formatPeriodRange } from '@/lib/utils/periodicTaskRange';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { PeriodTypeTag } from './PeriodTypeTag';

const { Text } = Typography;

const DAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const HEADER_BG = '#fa8c16';
/** Dải tuần nền vàng đặc ở cả 2 theme -> chữ luôn đen để đọc được (không đổi theo theme). */
const WEEK_BAND_BG = '#fadb14';
const WEEK_BAND_TEXT = '#000';
const COL_MIN_WIDTH = 150;

interface Props {
    tasks: PeriodicTask[];
    /** Bấm 1 Task trong lịch -> mở thẳng Task đó (cùng cơ chế `?focus=`). */
    onOpenTask?: (task: PeriodicTask) => void;
}

/** Thứ 2 của tuần chứa `d` (dayjs mặc định tuần bắt đầu Chủ nhật nên tự tính). */
const mondayOf = (d: Dayjs): Dayjs => d.startOf('day').subtract((d.day() + 6) % 7, 'day');

/**
 * TaskLinksTimetable - xem Task liên kết dạng "thời khoá biểu" (cột = Thứ 2..Chủ nhật).
 * CHỈ dùng `periodStartDate` để xếp Task vào đúng ngày; khoảng kỳ đầy đủ
 * (`formatPeriodRange`) hiện kèm trong từng ô nên Task Tuần/Tháng/Năm vẫn biết kéo dài tới đâu.
 * Mỗi tuần có Task = 1 bảng riêng; tuần trống bị bỏ qua cho gọn.
 */
export function TaskLinksTimetable({ tasks, onOpenTask }: Props) {
    const { token } = theme.useToken();

    const weeks = useMemo(() => {
        const map = new Map<string, { monday: Dayjs; byDay: PeriodicTask[][] }>();
        for (const t of tasks) {
            const start = dayjs(t.periodStartDate);
            const monday = mondayOf(start);
            const key = monday.format('YYYY-MM-DD');
            let w = map.get(key);
            if (!w) {
                w = { monday, byDay: Array.from({ length: 7 }, () => []) };
                map.set(key, w);
            }
            w.byDay[(start.day() + 6) % 7].push(t);
        }
        return Array.from(map.values())
            .sort((a, b) => a.monday.valueOf() - b.monday.valueOf())
            .map((w) => {
                w.byDay.forEach((list) => list.sort((a, b) => a.title.localeCompare(b.title, 'vi')));
                return w;
            });
    }, [tasks]);

    if (weeks.length === 0) {
        return <Empty description="Chưa có Công việc nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
    }

    const today = dayjs().format('YYYY-MM-DD');
    const border = `1px solid ${token.colorBorder}`;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {weeks.map((w) => (
                <div key={w.monday.format('YYYY-MM-DD')} style={{ overflowX: 'auto' }}>
                    <div style={{ minWidth: COL_MIN_WIDTH * 7, border, borderRadius: 6, overflow: 'hidden' }}>
                        <div
                            style={{
                                background: WEEK_BAND_BG,
                                color: WEEK_BAND_TEXT,
                                fontWeight: 700,
                                textAlign: 'center',
                                padding: '4px 8px',
                            }}
                        >
                            TUẦN {w.monday.format('DD/MM')} - {w.monday.add(6, 'day').format('DD/MM/YYYY')}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
                            {DAY_LABELS.map((label, i) => {
                                const date = w.monday.add(i, 'day');
                                return (
                                    <div
                                        key={`h-${label}`}
                                        style={{
                                            background: HEADER_BG,
                                            color: '#fff',
                                            textAlign: 'center',
                                            fontWeight: 600,
                                            padding: '4px 0',
                                            borderLeft: i === 0 ? undefined : border,
                                            borderTop: border,
                                            lineHeight: 1.3,
                                        }}
                                    >
                                        <div>{label}</div>
                                        <div style={{ fontSize: 12 }}>{date.format('DD/MM')}</div>
                                    </div>
                                );
                            })}
                            {w.byDay.map((list, i) => {
                                const isToday = w.monday.add(i, 'day').format('YYYY-MM-DD') === today;
                                return (
                                    <div
                                        key={`c-${i}`}
                                        style={{
                                            borderLeft: i === 0 ? undefined : border,
                                            borderTop: border,
                                            padding: 6,
                                            minHeight: 64,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: 6,
                                            background: isToday ? token.colorWarningBg : token.colorBgContainer,
                                        }}
                                    >
                                        {list.map((t) => (
                                            <div
                                                key={t.id}
                                                onClick={() => onOpenTask?.(t)}
                                                style={{
                                                    cursor: onOpenTask ? 'pointer' : undefined,
                                                    border: `1px solid ${resolveEntityColor(t.color)}`,
                                                    borderLeftWidth: 4,
                                                    borderRadius: 4,
                                                    padding: '4px 6px',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: 2,
                                                    minWidth: 0,
                                                }}
                                            >
                                                <Text strong style={{ fontSize: 12, wordBreak: 'break-word' }}>
                                                    {t.title}
                                                </Text>
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    {formatPeriodRange(t)}
                                                </Text>
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                                                    <PeriodTypeTag type={t.periodType} style={{ margin: 0, fontSize: 11 }} />
                                                    {t.status && (
                                                        <Tag color={t.status.color} style={{ margin: 0, fontSize: 11 }}>
                                                            {t.status.name}
                                                        </Tag>
                                                    )}
                                                </div>
                                                <Text style={{ fontSize: 11 }}>
                                                    {t.primaryAssignee?.name}
                                                    {t.secondaryAssignees && t.secondaryAssignees.length > 0
                                                        ? `, ${t.secondaryAssignees.map((u) => u.name).join(', ')}`
                                                        : ''}
                                                </Text>
                                            </div>
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}
