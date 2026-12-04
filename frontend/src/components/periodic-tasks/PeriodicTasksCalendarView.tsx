'use client';

import { ChainAssigneeText, type ChainTaskRef } from './TaskTitlePill';
import { TaskAssignees } from './TaskAssignees';
import { useMemo, useState } from 'react';
import { Calendar, Tooltip, Badge, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { FlagFilled, LinkOutlined, MessageOutlined } from '@ant-design/icons';
import { TaskFeedbackButton } from './TaskFeedbackButton';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { PeriodicTask, PERIOD_TYPE_LABELS } from '@/lib/api/periodic-tasks.api';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { getOverdueDays, isOverdueFlagged } from '@/lib/utils/periodicTaskOverdue';
import { TaskChainInfo } from '@/lib/utils/taskLinkChains';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { themeBg, themeBorder, themeText } from '@/lib/user-settings/themed-colors';

const { Text } = Typography;

export interface PeriodicTasksCalendarViewProps {
    tasks: PeriodicTask[];
    /** Mở modal Sửa của trang cha - CHỈ gọi khi `canEdit` (page cha tự kiểm
     * tra trước khi truyền prop này, mirror `TaskActionsBar`/nút "Sửa"). Khi
     * không có quyền sửa, click Tag chỉ hiện Tooltip chi tiết (không làm gì
     * thêm) - không truyền `onSelectTask` trong trường hợp đó. */
    onSelectTask?: (task: PeriodicTask) => void;
    /** Phase 8 - xem JSDoc tương ứng ở `PeriodicTasksAgendaViewProps`. Lưới
     * ngày KHÔNG phải khối dọc liên tục nên không vẽ được đường nối như
     * Agenda - chỉ tô viền màu chuỗi lên Tag + liệt kê trong Tooltip. */
    chains?: Map<number, TaskChainInfo>;
    resolveChainTask?: (taskId: number) => ChainTaskRef | undefined;
    /** Người dùng chuyển tháng/năm trên lịch - trang cha đổi khoảng ngày tải dữ liệu
     * sang đúng tháng đang xem (BE không bao giờ tải toàn bộ, chỉ tải khoảng đang lọc). */
    onPanelChange?: (date: Dayjs) => void;
}

/**
 * PeriodicTasksCalendarView - View 3 (Phase 8, PLAN mục Phase 8). Dùng
 * NGUYÊN component `Calendar` có sẵn của antd (không cài thêm thư viện nào -
 * chi phí thấp nhất trong 4 view đề xuất, xem research). 1 Task loại 'Ngày'
 * (periodType='daily') phủ ĐÚNG 1 ô; loại Tuần/Tháng/Năm phủ NHIỀU ô liên
 * tiếp (từ `periodStartDate` đến `periodEndDate`) - hiển thị lặp lại Tag ở
 * MỖI ngày trong khoảng đó (KHÔNG vẽ thanh range như Timeline/Gantt thật -
 * đó là View 4, đã lùi lại theo đúng research, xem PLAN).
 *
 * Không phân trang - nhận `tasks` đã tải với `limit` đủ lớn từ trang cha
 * (mirror Agenda/Kanban, xem `page.tsx` phần chọn `viewLimit`).
 */
export function PeriodicTasksCalendarView({ tasks, onSelectTask, chains, resolveChainTask, onPanelChange }: PeriodicTasksCalendarViewProps) {
    // Mobile: lưới tháng đầy đủ không đọc được ở 360px -> dùng lịch mini (chấm = có Task) + danh sách Task của NGÀY ĐANG CHỌN bên dưới.
    const isMobile = useIsMobile();
    const [selectedDay, setSelectedDay] = useState<Dayjs>(() => dayjs());
    // Index theo NGÀY (YYYY-MM-DD) -> danh sách Task phủ ngày đó. Tính 1 lần
    // cho toàn bộ `tasks` hiện có (quy mô dự án hiện tại nhỏ - vài chục Task
    // - lặp qua từng ngày trong khoảng của mỗi Task là đủ rẻ, không cần tối
    // ưu thêm theo tháng đang xem).
    const tasksByDate = useMemo(() => {
        const map = new Map<string, PeriodicTask[]>();
        for (const task of tasks) {
            let cursor = dayjs(task.periodStartDate);
            const end = dayjs(task.periodEndDate);
            // Chặn vòng lặp vô hạn nếu dữ liệu lỗi (end < start) - tối đa 366
            // ngày/Task là đủ dùng cho periodType='yearly' (loại dài nhất).
            let guard = 0;
            while ((cursor.isBefore(end) || cursor.isSame(end, 'day')) && guard < 366) {
                const key = cursor.format('YYYY-MM-DD');
                const arr = map.get(key) ?? [];
                arr.push(task);
                map.set(key, arr);
                cursor = cursor.add(1, 'day');
                guard += 1;
            }
        }
        return map;
    }, [tasks]);

    const cellRender = (date: Dayjs) => {
        const dayTasks = tasksByDate.get(date.format('YYYY-MM-DD')) ?? [];
        if (dayTasks.length === 0) return null;
        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {dayTasks.slice(0, 3).map((task) => {
                    const chain = chains?.get(task.id);
                    const overdue = isOverdueFlagged(task);
                    return (
                        <Tooltip
                            key={task.id}
                            title={
                                <>
                                    <div>{task.title}</div>
                                    {overdue && (
                                        <div style={{ fontSize: 12, color: '#ff7875', fontWeight: 600 }}>
                                            <FlagFilled /> Quá hạn {getOverdueDays(task)} ngày (hạn kỳ {dayjs(task.periodEndDate).format('DD/MM/YYYY')}), chưa hoàn thành
                                        </div>
                                    )}
                                    <div style={{ fontSize: 12, opacity: 0.8 }}>
                                        {PERIOD_TYPE_LABELS[task.periodType]} · {task.status?.name ?? '—'} ·{' '}
                                        <TaskAssignees task={task} variant="text" />
                                    </div>
                                    {/* Trước đây thiếu HẲN Mô tả/Ghi chú ở Calendar (bug chủ
                                        dự án báo 2026-09-16) - thêm để đồng nhất với
                                        TaskMiniCard (Kanban/Agenda) và Table gốc. Nhãn
                                        "Mô tả:"/"Ghi chú:" to hơn nội dung 1px (13 so với
                                        12, MỚI 2026-09-16, yêu cầu chủ dự án) - mirror ĐÚNG
                                        `TaskMiniCard.tsx`/Table. */}
                                    {task.description && (
                                        <div style={{ fontSize: 12, marginTop: 4, borderTop: '1px solid rgba(255,255,255,0.2)', paddingTop: 4, maxWidth: 240, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            <strong style={{ fontSize: 13 }}>Mô tả:</strong> <LinkifiedText text={task.description ?? ''} linkColor="#69b1ff" />
                                        </div>
                                    )}
                                    {task.note && (
                                        <div style={{ fontSize: 12, marginTop: 4, borderTop: task.description ? undefined : '1px solid rgba(255,255,255,0.2)', paddingTop: 4, maxWidth: 240, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            <strong style={{ fontSize: 13 }}>Ghi chú:</strong> <LinkifiedText text={task.note ?? ''} linkColor="#69b1ff" />
                                        </div>
                                    )}
                                    {(task.feedbackCount ?? 0) > 0 && task.latestFeedbacks?.[0] && (
                                        <div style={{ fontSize: 12, marginTop: 4, borderTop: '1px solid rgba(255,255,255,0.2)', paddingTop: 4, maxWidth: 240, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            <strong style={{ fontSize: 13 }}>
                                                <MessageOutlined /> Feedback ({task.feedbackCount}):
                                            </strong>{' '}
                                            <b>{task.latestFeedbacks[0].user.name}</b> · {dayjs(task.latestFeedbacks[0].createdAt).format('HH:mm DD/MM')}
                                            <div>
                                                {task.latestFeedbacks[0].content.length > 160
                                                    ? `${task.latestFeedbacks[0].content.slice(0, 160)}…`
                                                    : task.latestFeedbacks[0].content}
                                            </div>
                                        </div>
                                    )}
                                    {chain && resolveChainTask && (
                                        <div style={{ fontSize: 12, marginTop: 4, borderTop: '1px solid rgba(255,255,255,0.2)', paddingTop: 4 }}>
                                            <LinkOutlined /> Chuỗi liên kết ({chain.memberIds.length} Công việc):
                                            {chain.memberIds.map((id) => {
                                                const t = resolveChainTask(id);
                                                return (
                                                    <div key={id} style={{ opacity: id === task.id ? 1 : 0.8 }}>
                                                        {id === task.id ? '➤ ' : '• '}
                                                        {t ? `${t.title} (${dayjs(t.periodStartDate).format('DD/MM')})` : `Công việc #${id}`}
                                                        {t && <ChainAssigneeText task={t} />}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            }
                        >
                            <Tag
                                color={resolveEntityColor(task.color)}
                                style={{
                                    margin: 0,
                                    cursor: onSelectTask ? 'pointer' : 'default',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    maxWidth: '100%',
                                    borderRadius: 4,
                                    fontWeight: 500,
                                    // Phase 8: viền màu chuỗi liên kết (khác hẳn màu nền của Tag,
                                    // dùng `boxShadow` inset thay vì `border` để không đổi kích
                                    // thước Tag) - CHỈ hiện khi Task thuộc 1 chuỗi >= 2 thành viên.
                                    boxShadow: chain ? `inset 0 0 0 2px ${chain.color}` : overdue ? 'inset 0 0 0 1.5px #ff4d4f' : undefined,
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectTask?.(task);
                                }}
                            >
                                {overdue && <FlagFilled style={{ marginRight: 3, fontSize: 10, color: '#ff4d4f' }} />}
                                {chain && <LinkOutlined style={{ marginRight: 3, fontSize: 10 }} />}
                                {(task.feedbackCount ?? 0) > 0 && (
                                    <span style={{ marginRight: 4, fontSize: 10, fontWeight: 600 }} aria-label={`${task.feedbackCount} feedback`}>
                                        <MessageOutlined style={{ fontSize: 10 }} /> {task.feedbackCount}
                                    </span>
                                )}
                                {task.title}
                            </Tag>
                        </Tooltip>
                    );
                })}
                {dayTasks.length > 3 && (
                    <Badge
                        count={`+${dayTasks.length - 3}`}
                        style={{ backgroundColor: themeBg('#f0f0f0'), color: themeText('rgba(0,0,0,0.65)') }}
                    />
                )}
            </div>
        );
    };

    if (isMobile) {
        const dayTasks = tasksByDate.get(selectedDay.format('YYYY-MM-DD')) ?? [];
        return (
            <div>
                <Calendar
                    fullscreen={false}
                    value={selectedDay}
                    onSelect={(d) => setSelectedDay(d)}
                    onPanelChange={(d) => onPanelChange?.(d)}
                    cellRender={(date, info) =>
                        info.type === 'date' && tasksByDate.has(date.format('YYYY-MM-DD')) ? (
                            <div style={{ position: 'relative' }}>
                                {info.originNode}
                                <span
                                    style={{
                                        position: 'absolute',
                                        left: '50%',
                                        bottom: -2,
                                        width: 5,
                                        height: 5,
                                        marginLeft: -2.5,
                                        borderRadius: '50%',
                                        background: '#1677ff',
                                    }}
                                />
                            </div>
                        ) : (
                            info.originNode
                        )
                    }
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 8px' }}>
                    <Text strong>{selectedDay.format('DD/MM/YYYY')}</Text>
                    <Badge count={dayTasks.length} showZero color="#1890ff" />
                </div>
                {dayTasks.length === 0 ? (
                    <Text type="secondary">Không có Công việc nào trong ngày này.</Text>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {dayTasks.map((task) => {
                            const overdue = isOverdueFlagged(task);
                            return (
                                <div
                                    key={task.id}
                                    role={onSelectTask ? 'button' : undefined}
                                    onClick={() => onSelectTask?.(task)}
                                    style={{
                                        border: `1px solid ${themeBorder('#f0f0f0')}`,
                                        borderLeft: `4px solid ${resolveEntityColor(task.status?.color ?? task.color)}`,
                                        borderRadius: 8,
                                        padding: '8px 10px',
                                        background: themeBg('#fff'),
                                        cursor: onSelectTask ? 'pointer' : 'default',
                                    }}
                                >
                                    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                                        <Text strong style={{ wordBreak: 'break-word' }}>
                                            {overdue && <FlagFilled style={{ marginRight: 4, color: '#ff4d4f' }} />}
                                            {task.title}
                                        </Text>
                                        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flex: 'none' }}>
                                            <TaskFeedbackButton task={task} />
                                            {task.status && <Tag color={resolveEntityColor(task.status.color)} style={{ margin: 0 }}>{task.status.name}</Tag>}
                                        </span>
                                    </div>
                                    <div style={{ fontSize: 12, color: themeText('rgba(0,0,0,0.45)'), marginTop: 2 }}>
                                        {task.primaryAssignee?.name ?? `#${task.primaryAssigneeId}`} · {PERIOD_TYPE_LABELS[task.periodType]} · {dayjs(task.periodStartDate).format('DD/MM')} → {dayjs(task.periodEndDate).format('DD/MM')}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    return (
        <div>
            <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                Mỗi ô hiển thị Công việc có Kỳ hạn phủ ngày đó {onSelectTask ? '- bấm vào tên để sửa nhanh.' : '.'}
            </Text>
            <Calendar onPanelChange={(d) => onPanelChange?.(d)} cellRender={(date, info) => (info.type === 'date' ? cellRender(date) : info.originNode)} />
        </div>
    );
}