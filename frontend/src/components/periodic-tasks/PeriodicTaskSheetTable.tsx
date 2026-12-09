'use client';

import { useMemo } from 'react';
import { Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LockOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import type { PeriodicTask, PeriodType, UpdatePeriodicTaskPayload } from '@/lib/api/periodic-tasks.api';
import type { PeriodicTaskStatus } from '@/lib/api/periodic-task-statuses.api';
import type { InlineTaskSave } from '@/lib/hooks/useInlineTaskSave';
import { DeletedUserTag } from './DeletedUserTag';
import { InlineDateCell, InlineStatusSelect, InlineTextCell, InlineTimeCell, validateProductLink } from './TaskInlineEdit';
import { TaskActionsBar, TaskActionsBarProps } from './TaskActionsBar';
import { TaskChainBadge } from './TaskTitlePill';
import { TaskTimeLog } from './TaskTimeLog';
import { TaskFeedbackCell } from './TaskFeedbackCell';
import { PeriodTypeTag } from './PeriodTypeTag';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { getTaskCardBackground, resolveEntityColor } from '@/lib/utils/entityColor';
import { formatDoneAt, resolveTaskState } from '@/lib/utils/periodicTaskState';
import { groupTasksByAssignee, linkLabel, safeHttpUrl, sheetNameColor } from '@/lib/utils/taskSheet';
import { sortTasksByPeriodHierarchy, TaskChainInfo } from '@/lib/utils/taskLinkChains';
import { themeBg, themeText } from '@/lib/user-settings/themed-colors';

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
    /** Sửa nhanh ngay trên ô (Tên/Mô tả/Tiến độ/Link/Ghi chú/Ngày thực hiện/Deadline). Thiếu prop này = bảng chỉ đọc như cũ. */
    onInlineSave?: InlineTaskSave;
    /** Danh sách trạng thái cho Select ở ô TIẾN ĐỘ (cần cùng `onInlineSave`). */
    statuses?: PeriodicTaskStatus[];
}

const DAY_HEADER = 'NGÀY';
const PERIOD_ORDER: PeriodType[] = ['daily', 'weekly', 'monthly', 'yearly'];
/** Tag Loại kỳ cỡ nhỏ đặt dưới ngày (cột NGÀY / NGÀY THỰC HIỆN). */
const SMALL_TAG: React.CSSProperties = { marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', paddingInline: 4 };
/** Các Loại kỳ có trong danh sách (thứ tự Ngày -> Năm) kèm số Task mỗi loại. */
export function periodTypeCounts(list: PeriodicTask[]): { type: PeriodType; count: number }[] {
    const m = new Map<PeriodType, number>();
    for (const t of list) if (t.periodType) m.set(t.periodType, (m.get(t.periodType) ?? 0) + 1);
    return PERIOD_ORDER.filter((p) => m.has(p)).map((type) => ({ type, count: m.get(type)! }));
}
const HEADERS = ['TÊN', 'NỘI DUNG CÔNG VIỆC', 'TIẾN ĐỘ CÔNG VIỆC', 'LINK SẢN PHẨM', 'GHI CHÚ', 'FEEDBACK', 'NGÀY THỰC HIỆN', 'DEADLINE', 'TÌNH TRẠNG', 'THAO TÁC'] as const;

/** Rút gọn nội dung dài còn N dòng (ô thấp hơn); rê chuột xem đủ. Bấm vẫn vào chế độ sửa như cũ (do ô cha xử lý). */
function ClampedText({ text, lines, style, children }: { text: string; lines: number; style?: React.CSSProperties; children: React.ReactNode }) {
    const body = (
        <div
            style={{
                whiteSpace: 'pre-wrap',
                display: '-webkit-box',
                WebkitLineClamp: lines,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                ...style,
            }}
        >
            {children}
        </div>
    );
    // Ngắn (ước lượng theo số dòng/ký tự) thì khỏi Tooltip.
    if (text.split('\n').length <= lines && text.length <= lines * 40) return body;
    return (
        <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{text}</span>} styles={{ root: { maxWidth: 480 } }} mouseEnterDelay={0.4}>
            {body}
        </Tooltip>
    );
}

/** "Thứ Hai, 23/11/2026" - viết hoa chữ cái đầu mỗi từ của thứ (dayjs vi trả "thứ hai"). */
function formatDayLabel(dateKey: string): { weekday: string; date: string } {
    const weekday = dayjs(dateKey).locale('vi').format('dddd').replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    return { weekday, date: dayjs(dateKey).format('DD/MM/YYYY') };
}

/** Ô "Tình trạng": nhãn cấu hình theo trạng thái (vd "Đang xem xét"), hoặc TỰ ĐỘNG theo deadline - xem `resolveTaskState`. */
function TaskState({ task }: { task: PeriodicTask }) {
    const st = resolveTaskState(task);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <Tag color={st.color} style={{ margin: 0 }}>{st.label}</Tag>
            {st.doneAt && (
                <span style={{ fontSize: 11, color: themeText('rgba(0,0,0,0.45)') }} title={`Hoàn thành lúc ${st.doneAt.format('HH:mm DD/MM/YYYY')}`}>
                    {formatDoneAt(st.doneAt)}
                </span>
            )}
        </div>
    );
}

/**
 * Bảng KIỂU SHEET cho 1 ngày (Xem theo Ngày): gom theo Người phụ trách chính (ô TÊN gộp dòng, màu riêng từng người),
 * mỗi Task 1 dòng: Nội dung | Tiến độ (ô tô màu trạng thái) | Link sản phẩm (field `productLink`, chỉ hiện khi có) | Ghi chú | Ngày thực hiện |
 * Deadline | Tình trạng | Thao tác. Chỉ đổi cách HIỂN THỊ - dữ liệu/RBAC/nút thao tác giữ nguyên (TaskActionsBar dùng chung).
 */
export function PeriodicTaskSheetTable({ tasks, iconActions = true, dayColumn = false, chains, resolveChainTask, onInlineSave, statuses = [], ...actions }: PeriodicTaskSheetTableProps) {
    const { token } = theme.useToken();
    // Mỗi block = 1 nhóm hàng có ô NGÀY gộp dòng. Chế độ thường: 1 block duy nhất (không có cột ngày);
    // chế độ Cột ngày: mỗi ngày 1 block (tăng dần), bên trong vẫn gom theo Người phụ trách chính như cũ.
    const blocks = useMemo(() => {
        const build = (list: PeriodicTask[]) => groupTasksByAssignee(chains ? sortTasksByPeriodHierarchy(list, chains) : list);
        if (!dayColumn) return [{ dayKey: null as string | null, count: tasks.length, groups: build(tasks), periodTypes: [] as { type: PeriodType; count: number }[] }];
        const byDay = new Map<string, PeriodicTask[]>();
        for (const t of tasks) {
            const key = dayjs(t.periodStartDate).format('YYYY-MM-DD');
            const arr = byDay.get(key) ?? [];
            arr.push(t);
            byDay.set(key, arr);
        }
        return Array.from(byDay.entries())
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([dayKey, list]) => ({ dayKey: dayKey as string | null, count: list.length, groups: build(list), periodTypes: periodTypeCounts(list) }));
    }, [tasks, chains, dayColumn]);
    const headers = dayColumn ? [DAY_HEADER, ...HEADERS.filter((h) => h !== 'NGÀY THỰC HIỆN')] : HEADERS;
    const todayKey = dayjs().format('YYYY-MM-DD');

    // Cùng điều kiện với nút Sửa ở TaskActionsBar: có quyền sửa VÀ (Task không khoá HOẶC có quyền sửa khi khoá). BE vẫn kiểm scope own/department/all.
    const isEditable = (task: PeriodicTask) => !!onInlineSave && actions.canEdit && !(task.isLocked && !actions.canEditLocked);
    const save = (task: PeriodicTask, patch: UpdatePeriodicTaskPayload) => onInlineSave!(task, patch);
    // Dời Ngày thực hiện quá Deadline -> dời luôn Deadline giữ nguyên độ dài kỳ (BE chặn end < start).
    const saveStartDate = (task: PeriodicTask, next: string) => {
        const end = dayjs(task.periodEndDate);
        if (!dayjs(next).isAfter(end, 'day')) return save(task, { periodStartDate: next });
        const span = end.diff(dayjs(task.periodStartDate), 'day');
        return save(task, { periodStartDate: next, periodEndDate: dayjs(next).add(span, 'day').format('YYYY-MM-DD') });
    };

    const border = `1px solid ${token.colorBorder}`;
    // Gọn: chữ tiêu đề 12px được xuống dòng (cột hẹp hơn), padding ô nhỏ hơn.
    const th: React.CSSProperties = { border, padding: '6px 6px', background: token.colorFillTertiary, fontWeight: 700, fontSize: 12, lineHeight: 1.3, textAlign: 'center' };
    const td: React.CSSProperties = { border, padding: '4px 6px', verticalAlign: 'middle', wordBreak: 'break-word' };

    return (
        // data-hscroll-hint / data-hscroll-body: bảng tràn ngang -> hiện chỉ dẫn "Shift + lăn chuột" (HorizontalScrollHint ở layout).
        <div data-hscroll-hint>
            <div data-hscroll-body style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: dayColumn ? 1120 : 1040, borderCollapse: 'collapse', fontSize: 13 }}>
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
                                const chain = chains?.get(task.id);
                                const statusColor = resolveEntityColor(task.status?.color);
                                const secondary = task.secondaryAssignees ?? [];
                                return (
                                    <tr key={task.id}>
                                        {block.dayKey && gIdx === 0 && idx === 0 && (
                                            <td rowSpan={block.count} style={{ ...td, textAlign: 'center', minWidth: 120, background: token.colorFillQuaternary }}>
                                                <div style={{ fontWeight: 700 }}>{formatDayLabel(block.dayKey).weekday}</div>
                                                <div style={{ whiteSpace: 'nowrap' }}>{formatDayLabel(block.dayKey).date}</div>
                                                {block.periodTypes.length > 0 && (
                                                    // Loại kỳ của các Task trong ngày (nhiều loại -> kèm số lượng; từng Task có Tag riêng ở cột Deadline)
                                                    <div data-testid="day-period-types" style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                                                        {block.periodTypes.map(({ type, count }) => (
                                                            <PeriodTypeTag key={type} type={type} style={SMALL_TAG} label={block.periodTypes.length > 1 ? count : undefined} />
                                                        ))}
                                                    </div>
                                                )}
                                                {block.dayKey === todayKey && <Tag color="blue" style={{ margin: '4px 0 0' }}>Hôm nay</Tag>}
                                                <div style={{ color: token.colorTextSecondary, fontSize: 12 }}>
                                                    {block.groups.reduce((n, grp) => n + grp.tasks.filter((t) => t.status?.isDoneState).length, 0)}/{block.count} đã xong
                                                </div>
                                            </td>
                                        )}
                                        {idx === 0 && (
                                            <td rowSpan={g.tasks.length} style={{ ...td, background: sheetNameColor(g.assigneeId), color: '#fff', fontWeight: 700, textAlign: 'center', minWidth: 90, fontSize: 12 }}>
                                                {g.assigneeName.toUpperCase()}
                                                {g.assigneeDeleted && (
                                                    <div style={{ marginTop: 4 }}>
                                                        <DeletedUserTag />
                                                    </div>
                                                )}
                                            </td>
                                        )}
                                        <td style={{ ...td, background: themeBg(getTaskCardBackground(task.color)), minWidth: 200 }}>
                                            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                                                <div style={{ flex: 1, minWidth: 120 }}>
                                                    <InlineTextCell
                                                        value={task.title}
                                                        editable={isEditable(task)}
                                                        label="tên công việc"
                                                        placeholder="Nhập tên công việc"
                                                        multiline
                                                        required
                                                        maxLength={255}
                                                        onSave={(v) => save(task, { title: v })}
                                                        renderView={(v) => <Text strong style={{ whiteSpace: 'pre-wrap' }}>{v}</Text>}
                                                    />
                                                </div>
                                                {task.isLocked && (
                                                    <Tooltip title="Đã khoá">
                                                        <LockOutlined aria-label="Đã khoá" style={{ color: token.colorTextSecondary }} />
                                                    </Tooltip>
                                                )}
                                                {chain && resolveChainTask && <TaskChainBadge chain={chain} currentTaskId={task.id} resolveTask={resolveChainTask} />}
                                            </div>
                                            <InlineTextCell
                                                value={task.description}
                                                editable={isEditable(task)}
                                                label="mô tả"
                                                placeholder="Thêm mô tả…"
                                                multiline
                                                onSave={(v) => save(task, { description: v })}
                                                renderView={(v) => (
                                                    <ClampedText text={v} lines={3} style={{ color: token.colorTextSecondary, fontSize: 12 }}>
                                                        <LinkifiedText text={v} />
                                                    </ClampedText>
                                                )}
                                            />
                                            {secondary.length > 0 && (
                                                <div style={{ color: token.colorTextSecondary, fontSize: 12, marginTop: 2 }}>
                                                    <span style={{ fontWeight: 600, color: token.colorText }}>Phụ trách phụ:</span>{' '}
                                                    <span style={{ fontWeight: 500 }}>{secondary.map((u) => u.name).join(', ')}</span>
                                                </div>
                                            )}
                                        </td>
                                        <td style={{ ...td, background: statusColor, color: '#fff', fontWeight: 700, textAlign: 'center', textTransform: 'uppercase', minWidth: 116 }}>
                                            <InlineStatusSelect
                                                current={task.status}
                                                statuses={statuses}
                                                editable={isEditable(task) && statuses.length > 0}
                                                onSave={(statusId) => save(task, { statusId })}
                                            />
                                        </td>
                                        <td style={{ ...td, minWidth: 110, maxWidth: 160 }}>
                                            <InlineTextCell
                                                value={task.productLink}
                                                editable={isEditable(task)}
                                                label="link sản phẩm"
                                                placeholder="Dán link sản phẩm…"
                                                maxLength={1000}
                                                validate={validateProductLink}
                                                onSave={(v) => save(task, { productLink: v === '' ? null : v })}
                                                renderView={(v) => {
                                                    const url = safeHttpUrl(v); // chỉ hiện dạng link khi hợp lệ
                                                    return url ? (
                                                        <a href={url} target="_blank" rel="noopener noreferrer" title={url} style={{ textDecoration: 'underline' }}>
                                                            {linkLabel(url)}
                                                        </a>
                                                    ) : (
                                                        <span style={{ wordBreak: 'break-all' }}>{v}</span> // link cũ không hợp lệ: hiện chữ thường (không href) để người dùng sửa
                                                    );
                                                }}
                                            />
                                        </td>
                                        <td style={{ ...td, minWidth: 140, maxWidth: 220 }}>
                                            <InlineTextCell
                                                value={task.note}
                                                editable={isEditable(task)}
                                                label="ghi chú"
                                                placeholder="Thêm ghi chú…"
                                                multiline
                                                onSave={(v) => save(task, { note: v })}
                                                renderView={(v) => (
                                                    <ClampedText text={v} lines={4}>
                                                        <LinkifiedText text={v} />
                                                    </ClampedText>
                                                )}
                                            />
                                        </td>
                                        <td style={{ ...td, minWidth: 170, maxWidth: 230 }}>
                                            <TaskFeedbackCell task={task} />
                                        </td>
                                        {!dayColumn && (
                                            <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                                <InlineDateCell
                                                    value={task.periodStartDate}
                                                    editable={isEditable(task)}
                                                    label="ngày thực hiện"
                                                    onSave={(v) => saveStartDate(task, v)}
                                                />
                                                <TaskTimeLog task={task} />
                                                {task.periodType && (
                                                    <div style={{ marginTop: 4 }}>
                                                        <PeriodTypeTag type={task.periodType} style={SMALL_TAG} />
                                                    </div>
                                                )}
                                            </td>
                                        )}
                                        <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                                                <InlineDateCell
                                                    value={task.periodEndDate}
                                                    editable={isEditable(task)}
                                                    label="ngày deadline"
                                                    disabledDate={(d) => d.isBefore(dayjs(task.periodStartDate), 'day')}
                                                    onSave={(v) => save(task, { periodEndDate: v })}
                                                />
                                                <InlineTimeCell
                                                    value={task.periodEndTime ? task.periodEndTime.slice(0, 5) : '23:59'}
                                                    editable={isEditable(task)}
                                                    label="giờ deadline"
                                                    onSave={(v) => save(task, { periodEndTime: v })}
                                                    renderView={(v) => (
                                                        <Tag color="red" variant="filled" style={{ marginInlineEnd: 0, fontWeight: 600 }}>
                                                            {v}
                                                        </Tag>
                                                    )}
                                                />
                                                {/* Cột NGÀY gộp nhiều loại kỳ -> ghi rõ loại kỳ của từng Task */}
                                                {block.periodTypes.length > 1 && task.periodType && <PeriodTypeTag type={task.periodType} style={SMALL_TAG} />}
                                            </div>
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
        </div>
    );
}
