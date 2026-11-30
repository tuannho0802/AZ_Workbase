'use client';

import { useMemo } from 'react';
import { Tag, Tooltip, Typography, theme } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { TaskActionsBar, TaskActionsBarProps } from './TaskActionsBar';
import { TaskChainBadge } from './TaskTitlePill';
import { TaskTimeLog } from './TaskTimeLog';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { getTaskCardBackground, resolveEntityColor } from '@/lib/utils/entityColor';
import { getOverdueDays, isPastPeriodEnd, isManualOverdueActive, isTaskOverdue } from '@/lib/utils/periodicTaskOverdue';
import { groupTasksByAssignee, linkLabel, safeHttpUrl, sheetNameColor } from '@/lib/utils/taskSheet';
import { sortTasksByPeriodHierarchy, TaskChainInfo } from '@/lib/utils/taskLinkChains';

const { Text } = Typography;

type ActionHandlers = Pick<
    TaskActionsBarProps,
    'canEdit' | 'canEditLocked' | 'canApprove' | 'canDelete' | 'onLink' | 'onChecklist' | 'onCustomers' | 'onAudit' | 'onEdit' | 'onLock' | 'onUnlock' | 'onDelete'
> & { isUnlocking: (taskId: number) => boolean };

export interface PeriodicTaskSheetTableProps extends ActionHandlers {
    /** Task của ĐÚNG 1 ngày (panel Agenda). */
    tasks: PeriodicTask[];
    iconActions?: boolean;
    /** Chế độ "Cột ngày": `tasks` có thể nhiều ngày - gộp thành 1 bảng duy nhất, cột NGÀY (ô gộp dòng theo ngày) ở đầu
     * thay cho 1 panel/ngày; bỏ cột "NGÀY THỰC HIỆN" vì đã trùng cột NGÀY. Mặc định tắt = bảng của đúng 1 ngày. */
    dayColumn?: boolean;
    chains?: Map<number, TaskChainInfo>;
    resolveChainTask?: (taskId: number) => Pick<PeriodicTask, 'title' | 'periodStartDate'> | undefined;
}

const DAY_HEADER = 'NGÀY';
const HEADERS = ['TÊN', 'NỘI DUNG CÔNG VIỆC', 'TIẾN ĐỘ CÔNG VIỆC', 'LINK SẢN PHẨM', 'GHI CHÚ', 'NGÀY THỰC HIỆN', 'DEADLINE', 'TÌNH TRẠNG', 'THAO TÁC'] as const;

/** "Thứ Hai, 23/11/2026" - viết hoa chữ cái đầu mỗi từ của thứ (dayjs vi trả "thứ hai"). */
function formatDayLabel(dateKey: string): { weekday: string; date: string } {
    const weekday = dayjs(dateKey).locale('vi').format('dddd').replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    return { weekday, date: dayjs(dateKey).format('DD/MM/YYYY') };
}

/** Ô "Tình trạng": Đã xong / Quá hạn N ngày / Quá deadline / Trong hạn (cùng ngưỡng với cờ quá hạn ở TaskMiniCard). */
function TaskState({ task }: { task: PeriodicTask }) {
    if (task.status?.isDoneState) return <Tag color="success" style={{ margin: 0 }}>Đã xong</Tag>;
    if (isTaskOverdue(task) || isManualOverdueActive(task)) {
        return <Tag color="error" style={{ margin: 0 }}>Quá hạn {getOverdueDays(task)} ngày</Tag>;
    }
    if (isPastPeriodEnd(task)) return <Tag color="warning" style={{ margin: 0 }}>Quá deadline</Tag>;
    return <Tag color="processing" style={{ margin: 0 }}>Trong hạn</Tag>;
}

/**
 * Bảng KIỂU SHEET cho 1 ngày (Xem theo Ngày): gom theo Người phụ trách chính (ô TÊN gộp dòng, màu riêng từng người),
 * mỗi Task 1 dòng: Nội dung | Tiến độ (ô tô màu trạng thái) | Link sản phẩm (field `productLink`, chỉ hiện khi có) | Ghi chú | Ngày thực hiện |
 * Deadline | Tình trạng | Thao tác. Chỉ đổi cách HIỂN THỊ - dữ liệu/RBAC/nút thao tác giữ nguyên (TaskActionsBar dùng chung).
 */
export function PeriodicTaskSheetTable({ tasks, iconActions = true, dayColumn = false, chains, resolveChainTask, ...actions }: PeriodicTaskSheetTableProps) {
    const { token } = theme.useToken();
    // Mỗi block = 1 nhóm hàng có ô NGÀY gộp dòng. Chế độ thường: 1 block duy nhất (không có cột ngày);
    // chế độ Cột ngày: mỗi ngày 1 block (tăng dần), bên trong vẫn gom theo Người phụ trách chính như cũ.
    const blocks = useMemo(() => {
        const build = (list: PeriodicTask[]) => groupTasksByAssignee(chains ? sortTasksByPeriodHierarchy(list, chains) : list);
        if (!dayColumn) return [{ dayKey: null as string | null, count: tasks.length, groups: build(tasks) }];
        const byDay = new Map<string, PeriodicTask[]>();
        for (const t of tasks) {
            const key = dayjs(t.periodStartDate).format('YYYY-MM-DD');
            const arr = byDay.get(key) ?? [];
            arr.push(t);
            byDay.set(key, arr);
        }
        return Array.from(byDay.entries())
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([dayKey, list]) => ({ dayKey: dayKey as string | null, count: list.length, groups: build(list) }));
    }, [tasks, chains, dayColumn]);
    const headers = dayColumn ? [DAY_HEADER, ...HEADERS.filter((h) => h !== 'NGÀY THỰC HIỆN')] : HEADERS;
    const todayKey = dayjs().format('YYYY-MM-DD');

    const border = `1px solid ${token.colorBorder}`;
    const th: React.CSSProperties = { border, padding: '6px 8px', background: token.colorFillTertiary, fontWeight: 700, textAlign: 'center', whiteSpace: 'nowrap' };
    const td: React.CSSProperties = { border, padding: '6px 8px', verticalAlign: 'middle', wordBreak: 'break-word' };

    return (
        <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: dayColumn ? 1100 : 1000, borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                    <tr>
                        {headers.map((h) => (
                            <th key={h} style={th}>{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {blocks.map((block) =>
                        block.groups.map((g, gIdx) =>
                        g.tasks.map((task, idx) => {
                            const productUrl = safeHttpUrl(task.productLink); // chỉ hiện khi CÓ link hợp lệ
                            const chain = chains?.get(task.id);
                            const statusColor = resolveEntityColor(task.status?.color);
                            const secondary = task.secondaryAssignees ?? [];
                            return (
                                <tr key={task.id}>
                                    {block.dayKey && gIdx === 0 && idx === 0 && (
                                        <td rowSpan={block.count} style={{ ...td, textAlign: 'center', minWidth: 120, background: token.colorFillQuaternary }}>
                                            <div style={{ fontWeight: 700 }}>{formatDayLabel(block.dayKey).weekday}</div>
                                            <div style={{ whiteSpace: 'nowrap' }}>{formatDayLabel(block.dayKey).date}</div>
                                            {block.dayKey === todayKey && <Tag color="blue" style={{ margin: '4px 0 0' }}>Hôm nay</Tag>}
                                            <div style={{ color: token.colorTextSecondary, fontSize: 12 }}>
                                                {block.groups.reduce((n, grp) => n + grp.tasks.filter((t) => t.status?.isDoneState).length, 0)}/{block.count} đã xong
                                            </div>
                                        </td>
                                    )}
                                    {idx === 0 && (
                                        <td rowSpan={g.tasks.length} style={{ ...td, background: sheetNameColor(g.assigneeId), color: '#fff', fontWeight: 700, textAlign: 'center', minWidth: 110 }}>
                                            {g.assigneeName.toUpperCase()}
                                        </td>
                                    )}
                                    <td style={{ ...td, background: getTaskCardBackground(task.color), minWidth: 220 }}>
                                        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                                            <Text strong style={{ whiteSpace: 'pre-wrap' }}>{task.title}</Text>
                                            {task.isLocked && (
                                                <Tooltip title="Đã khoá">
                                                    <LockOutlined aria-label="Đã khoá" style={{ color: token.colorTextSecondary }} />
                                                </Tooltip>
                                            )}
                                            {chain && resolveChainTask && <TaskChainBadge chain={chain} currentTaskId={task.id} resolveTask={resolveChainTask} />}
                                        </div>
                                        {task.description && (
                                            <div style={{ color: token.colorTextSecondary, whiteSpace: 'pre-wrap' }}>
                                                <LinkifiedText text={task.description} />
                                            </div>
                                        )}
                                        {secondary.length > 0 && (
                                            <div style={{ color: token.colorTextSecondary, fontSize: 12 }}>Phụ trách phụ: {secondary.map((u) => u.name).join(', ')}</div>
                                        )}
                                    </td>
                                    <td style={{ ...td, background: statusColor, color: '#fff', fontWeight: 700, textAlign: 'center', textTransform: 'uppercase', minWidth: 120 }}>
                                        {task.status?.name ?? '—'}
                                    </td>
                                    <td style={{ ...td, minWidth: 150 }}>
                                        {productUrl && (
                                            <a href={productUrl} target="_blank" rel="noopener noreferrer" title={productUrl} style={{ textDecoration: 'underline' }}>
                                                {linkLabel(productUrl)}
                                            </a>
                                        )}
                                    </td>
                                    <td style={{ ...td, minWidth: 140 }}>{task.note ? <LinkifiedText text={task.note} /> : null}</td>
                                    {!dayColumn && (
                                        <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                            <div>{dayjs(task.periodStartDate).format('DD/MM/YYYY')}</div>
                                            <TaskTimeLog task={task} />
                                        </td>
                                    )}
                                    <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                            <div>{dayjs(task.periodEndDate).format('DD/MM/YYYY')}</div>
                                            <Tag
                                                color="red"
                                                variant="filled"
                                                style={{ marginInlineEnd: 0, fontWeight: 600 }}
                                            >
                                                {task.periodEndTime ? task.periodEndTime.slice(0, 5) : '23:59'}
                                            </Tag>
                                        </td>
                                    <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}><TaskState task={task} /></td>
                                    <td style={{ ...td, minWidth: 120 }}>
                                        <TaskActionsBar
                                            task={task}
                                            canEdit={actions.canEdit}
                                            canEditLocked={actions.canEditLocked}
                                            canApprove={actions.canApprove}
                                            canDelete={actions.canDelete}
                                            onLink={actions.onLink}
                                            onChecklist={actions.onChecklist}
                                            onCustomers={actions.onCustomers}
                                            onAudit={actions.onAudit}
                                            onEdit={actions.onEdit}
                                            onLock={actions.onLock}
                                            onUnlock={actions.onUnlock}
                                            onDelete={actions.onDelete}
                                            unlockLoading={actions.isUnlocking(task.id)}
                                            wrap
                                            iconOnly={iconActions}
                                        />
                                    </td>
                                </tr>
                            );
                        }),
                        ),
                    )}
                </tbody>
            </table>
        </div>
    );
}
