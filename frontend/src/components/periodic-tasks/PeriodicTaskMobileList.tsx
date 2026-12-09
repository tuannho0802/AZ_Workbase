'use client';

import { useMemo } from 'react';
import { Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { CalendarOutlined, ClockCircleOutlined, LinkOutlined, LockOutlined, EditOutlined, MessageOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask, UpdatePeriodicTaskPayload } from '@/lib/api/periodic-tasks.api';
import type { PeriodicTaskStatus } from '@/lib/api/periodic-task-statuses.api';
import type { InlineTaskSave } from '@/lib/hooks/useInlineTaskSave';
import { InlineDateCell, InlineStatusSelect, InlineTextCell, InlineTimeCell, validateProductLink } from './TaskInlineEdit';
import { TaskActionsBar, TaskActionsBarProps } from './TaskActionsBar';
import { TaskChainBadge } from './TaskTitlePill';
import { TaskTimeLog } from './TaskTimeLog';
import { TaskFeedbackCell } from './TaskFeedbackCell';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { getTaskCardBackground, resolveEntityColor } from '@/lib/utils/entityColor';
import { formatDoneAt, resolveTaskState } from '@/lib/utils/periodicTaskState';
import { DeletedUserTag } from './DeletedUserTag';
import { groupTasksByAssignee, linkLabel, safeHttpUrl, sheetNameColor } from '@/lib/utils/taskSheet';
import { sortTasksByPeriodHierarchy, TaskChainInfo } from '@/lib/utils/taskLinkChains';
import { themeBg } from '@/lib/user-settings/themed-colors';

const { Text } = Typography;

type ActionHandlers = Pick<
    TaskActionsBarProps,
    'canEdit' | 'canEditLocked' | 'canApprove' | 'canDelete' | 'onLink' | 'onChecklist' | 'onCustomers' | 'onAudit' | 'onEdit' | 'onLock' | 'onUnlock' | 'onDelete'
> & { isUnlocking: (taskId: number) => boolean };

export interface PeriodicTaskMobileListProps extends ActionHandlers {
    tasks: PeriodicTask[];
    /** true = gom theo Người phụ trách chính (mỗi nhóm 1 thanh tên có màu, như ô TÊN của bảng sheet). false = giữ nguyên thứ tự `tasks`. */
    groupByAssignee?: boolean;
    chains?: Map<number, TaskChainInfo>;
    resolveChainTask?: (taskId: number) => Pick<PeriodicTask, 'title' | 'periodStartDate'> | undefined;
    onInlineSave?: InlineTaskSave;
    statuses?: PeriodicTaskStatus[];
    /** Task đang được nhấn mạnh (tới từ thông báo) - viền cam, mirror `notif-focus-*` ở bảng. */
    focusedTaskId?: number | null;
}

/** Nhãn tình trạng gọn cho thẻ mobile (cùng nguồn `resolveTaskState` với bảng sheet). */
function StateTag({ task }: { task: PeriodicTask }) {
    const st = resolveTaskState(task);
    const label = st.doneAt ? `${st.label} · ${formatDoneAt(st.doneAt)}` : st.label;
    return <Tag color={st.color} style={{ margin: 0 }}>{label}</Tag>;
}

/**
 * Danh sách THẺ cho mobile (< 992px) - thay bảng sheet 9 cột (phải cuộn ngang) và Table AntD của view "Bảng".
 * Cùng dữ liệu / quyền / ô sửa nhanh (Inline*) / TaskActionsBar như bảng desktop; chỉ đổi cách bố cục:
 * 1 Task = 1 thẻ dọc (tên -> tiến độ -> ngày -> link/ghi chú -> thao tác), không còn cuộn ngang.
 */
export function PeriodicTaskMobileList({
    tasks,
    groupByAssignee = false,
    chains,
    resolveChainTask,
    onInlineSave,
    statuses = [],
    focusedTaskId,
    ...actions
}: PeriodicTaskMobileListProps) {
    const { token } = theme.useToken();

    const groups = useMemo(() => {
        if (!groupByAssignee) return null;
        return groupTasksByAssignee(chains ? sortTasksByPeriodHierarchy(tasks, chains) : tasks);
    }, [tasks, chains, groupByAssignee]);

    // Cùng điều kiện với nút Sửa ở TaskActionsBar (BE vẫn kiểm scope own/department/all).
    const isEditable = (task: PeriodicTask) => !!onInlineSave && actions.canEdit && !(task.isLocked && !actions.canEditLocked);
    const save = (task: PeriodicTask, patch: UpdatePeriodicTaskPayload) => onInlineSave!(task, patch);
    // Dời Ngày thực hiện quá Deadline -> dời luôn Deadline giữ nguyên độ dài kỳ (như bảng sheet).
    const saveStartDate = (task: PeriodicTask, next: string) => {
        const end = dayjs(task.periodEndDate);
        if (!dayjs(next).isAfter(end, 'day')) return save(task, { periodStartDate: next });
        const span = end.diff(dayjs(task.periodStartDate), 'day');
        return save(task, { periodStartDate: next, periodEndDate: dayjs(next).add(span, 'day').format('YYYY-MM-DD') });
    };

    const label: React.CSSProperties = { fontSize: 11, color: token.colorTextTertiary, marginBottom: 2, display: 'flex', alignItems: 'center', gap: 4 };

    const renderCard = (task: PeriodicTask, showAssignee: boolean) => {
        const chain = chains?.get(task.id);
        const statusColor = resolveEntityColor(task.status?.color);
        const secondary = task.secondaryAssignees ?? [];
        const editable = isEditable(task);
        const url = safeHttpUrl(task.productLink);
        const focused = focusedTaskId === task.id;
        return (
            <div
                key={task.id}
                id={`periodic-task-${task.id}`}
                style={{
                    border: `1px solid ${focused ? '#fa8c16' : token.colorBorderSecondary}`,
                    borderLeft: `4px solid ${statusColor}`,
                    borderRadius: 8,
                    // Màu nhạt theo màu Task -> bọc themeBg: Sáng giữ nguyên, Tối chỉ còn sắc nhẹ trên nền tối.
                    background: themeBg(getTaskCardBackground(task.color)),
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    overflow: 'hidden',
                }}
            >
                {/* Hàng 1: người phụ trách (khi không gom nhóm) + tình trạng */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    {showAssignee ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '70%' }}>
                        <span
                            style={{
                                background: sheetNameColor(task.primaryAssigneeId),
                                color: '#fff',
                                fontWeight: 700,
                                fontSize: 11,
                                borderRadius: 4,
                                padding: '1px 8px',
                                maxWidth: '60%',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {(task.primaryAssignee?.name ?? `#${task.primaryAssigneeId}`).toUpperCase()}
                        </span>
                        {task.primaryAssigneeDeleted && <DeletedUserTag />}
                        </span>
                    ) : (
                        <span />
                    )}
                    <StateTag task={task} />
                </div>

                {/* Tên + mô tả */}
                <div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <InlineTextCell
                                value={task.title}
                                editable={editable}
                                label="tên công việc"
                                placeholder="Nhập tên công việc"
                                multiline
                                required
                                maxLength={255}
                                onSave={(v) => save(task, { title: v })}
                                renderView={(v) => <Text strong style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{v}</Text>}
                            />
                        </div>
                        {task.isLocked && (
                            <Tooltip title="Đã khoá">
                                <LockOutlined aria-label="Đã khoá" style={{ color: token.colorTextSecondary, marginTop: 4 }} />
                            </Tooltip>
                        )}
                        {chain && resolveChainTask && <TaskChainBadge chain={chain} currentTaskId={task.id} resolveTask={resolveChainTask} />}
                    </div>
                    {(editable || !!task.description?.trim()) && (
                        <InlineTextCell
                            value={task.description}
                            editable={editable}
                            label="mô tả"
                            placeholder="Thêm mô tả…"
                            multiline
                            onSave={(v) => save(task, { description: v })}
                            renderView={(v) => (
                                <div style={{ color: token.colorTextSecondary, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13 }}>
                                    <LinkifiedText text={v} />
                                </div>
                            )}
                        />
                    )}
                    {secondary.length > 0 && (
                        <div style={{ color: token.colorTextSecondary, fontSize: 12, marginTop: 2 }}>
                                                <span style={{ fontWeight: 600, color: token.colorText }}>Phụ trách phụ:</span>{' '}
                                                <span style={{ fontWeight: 500 }}>{secondary.map((u) => u.name).join(', ')}</span>
                                            </div>
                    )}
                </div>

                {/* Tiến độ: ô tô màu trạng thái, full width, dễ chạm */}
                <div style={{ background: statusColor, color: '#fff', fontWeight: 700, borderRadius: 6, padding: '4px 6px', textTransform: 'uppercase' }}>
                    <InlineStatusSelect
                        current={task.status}
                        statuses={statuses}
                        editable={editable && statuses.length > 0}
                        onSave={(statusId) => save(task, { statusId })}
                    />
                </div>

                {/* Ngày thực hiện + Deadline: 2 cột cân nhau, tự xuống dòng khi quá hẹp */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                    <div>
                        <div style={label}><CalendarOutlined /> Ngày thực hiện</div>
                        <InlineDateCell
                            value={task.periodStartDate}
                            editable={editable}
                            label="ngày thực hiện"
                            onSave={(v) => saveStartDate(task, v)}
                        />
                        <TaskTimeLog task={task} />
                    </div>
                    <div>
                        <div style={label}><ClockCircleOutlined /> Deadline</div>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                            <InlineDateCell
                                value={task.periodEndDate}
                                editable={editable}
                                label="ngày deadline"
                                disabledDate={(d) => d.isBefore(dayjs(task.periodStartDate), 'day')}
                                onSave={(v) => save(task, { periodEndDate: v })}
                            />
                            <InlineTimeCell
                                value={task.periodEndTime ? task.periodEndTime.slice(0, 5) : '23:59'}
                                editable={editable}
                                label="giờ deadline"
                                onSave={(v) => save(task, { periodEndTime: v })}
                                renderView={(v) => (
                                    <Tag color="red" variant="filled" style={{ marginInlineEnd: 0, fontWeight: 600 }}>
                                        {v}
                                    </Tag>
                                )}
                            />
                        </div>
                    </div>
                </div>

                {/* Link sản phẩm + Ghi chú: chỉ chiếm chỗ khi có nội dung hoặc đang sửa được */}
                {(editable || !!task.productLink?.trim()) && (
                    <div>
                        <div style={label}><LinkOutlined /> Link sản phẩm</div>
                        <InlineTextCell
                            value={task.productLink}
                            editable={editable}
                            label="link sản phẩm"
                            placeholder="Dán link sản phẩm…"
                            maxLength={1000}
                            validate={validateProductLink}
                            onSave={(v) => save(task, { productLink: v === '' ? null : v })}
                            renderView={(v) =>
                                url ? (
                                    <a href={url} target="_blank" rel="noopener noreferrer" title={url} style={{ textDecoration: 'underline', wordBreak: 'break-all' }}>
                                        {linkLabel(url)}
                                    </a>
                                ) : (
                                    <span style={{ wordBreak: 'break-all' }}>{v}</span>
                                )
                            }
                        />
                    </div>
                )}
                {(editable || !!task.note?.trim()) && (
                    <div>
                        <div style={label}><EditOutlined /> Ghi chú</div>
                        <InlineTextCell
                            value={task.note}
                            editable={editable}
                            label="ghi chú"
                            placeholder="Thêm ghi chú…"
                            multiline
                            onSave={(v) => save(task, { note: v })}
                            renderView={(v) => (
                                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                    <LinkifiedText text={v} />
                                </div>
                            )}
                        />
                    </div>
                )}

                <div>
                    <div style={label}><MessageOutlined /> Feedback</div>
                    <TaskFeedbackCell task={task} compact />
                </div>

                {/* Thao tác: lưới 3 cột, mỗi nút CÓ CHỮ (trước chỉ icon -> khó biết nút nào làm gì), cao vừa ngón tay.
                    Bố cục lưới: class `pt-mobile-actions` trong globals.css. */}
                <div className="pt-mobile-actions" style={{ borderTop: `1px solid ${token.colorBorderSecondary}`, paddingTop: 8 }}>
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
                        size="middle"
                        wrap
                        iconOnly={false}
                    />
                </div>
            </div>
        );
    };

    if (groups) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {groups.map((g) => (
                    <div key={g.assigneeId} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div
                            style={{
                                background: sheetNameColor(g.assigneeId),
                                color: '#fff',
                                fontWeight: 700,
                                fontSize: 12,
                                borderRadius: 6,
                                padding: '4px 10px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 8,
                            }}
                        >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {g.assigneeName.toUpperCase()} {g.assigneeDeleted && <DeletedUserTag />}
                            </span>
                            <span>{g.tasks.filter((t) => t.status?.isDoneState).length}/{g.tasks.length}</span>
                        </div>
                        {g.tasks.map((t) => renderCard(t, false))}
                    </div>
                ))}
            </div>
        );
    }

    return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{tasks.map((t) => renderCard(t, true))}</div>;
}
