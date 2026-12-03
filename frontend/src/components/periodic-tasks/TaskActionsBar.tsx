'use client';

import { TaskFeedbackButton } from './TaskFeedbackButton';
import { App, Button, Space, Tooltip, Popconfirm } from 'antd';
import {
    ApartmentOutlined,
    CheckSquareOutlined,
    HistoryOutlined,
    TeamOutlined,
    EditOutlined,
    LockOutlined,
    UnlockOutlined,
    DeleteOutlined,
    ExclamationCircleOutlined,
    RollbackOutlined,
} from '@ant-design/icons';
import { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { getChecklistProgress, getChecklistTone } from '@/lib/utils/checklistProgress';
import { canMarkOverdue, canUnmarkOverdue } from '@/lib/utils/periodicTaskOverdue';
import { useMarkPeriodicTaskOverdue, useUnmarkPeriodicTaskOverdue } from '@/lib/hooks/usePeriodicTasks';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';

interface OverdueMarkButtonViewProps {
    task: PeriodicTask;
    size: 'small' | 'middle';
    iconOnly: boolean;
    onMark?: () => void;
    onUnmark?: () => void;
    markLoading?: boolean;
    unmarkLoading?: boolean;
    /** YYYY-MM-DD thay cho "hôm nay" (mẫu minh hoạ truyền ngày cố định); bỏ trống = hôm nay theo giờ VN. */
    today?: string;
}

/**
 * Bản TRÌNH BÀY THUẦN của nút "Đánh dấu quá hạn" / "Gỡ quá hạn" (không gọi hook/API) - dùng chung cho
 * `OverdueMarkButton` (trang thật) và mẫu minh hoạ trong Hướng dẫn (không truyền handler = bấm xác nhận không làm gì).
 */
export function OverdueMarkButtonView({ task, size, iconOnly, onMark, onUnmark, markLoading, unmarkLoading, today }: OverdueMarkButtonViewProps) {
    if (canUnmarkOverdue(task)) {
        return (
            <Popconfirm
                title="Gỡ đánh dấu quá hạn?"
                description="Dùng khi Task được kéo dài kỳ hoặc đánh dấu nhầm."
                okText="Gỡ"
                cancelText="Huỷ"
                onConfirm={onUnmark}
            >
                <Tooltip title={iconOnly ? 'Gỡ quá hạn' : ''}>
                    <Button size={size} icon={<RollbackOutlined />} loading={unmarkLoading}>
                        {iconOnly ? null : 'Gỡ quá hạn'}
                    </Button>
                </Tooltip>
            </Popconfirm>
        );
    }

    if (!canMarkOverdue(task, today)) return null;
    return (
        <Popconfirm
            title="Đánh dấu Task này là quá hạn?"
            description="Task đã qua deadline kỳ và chưa hoàn thành. Bạn có thể gỡ dấu sau."
            okText="Đánh dấu"
            cancelText="Huỷ"
            onConfirm={onMark}
        >
            <Tooltip title={iconOnly ? 'Đánh dấu quá hạn' : ''}>
                <Button size={size} danger icon={<ExclamationCircleOutlined />} loading={markLoading}>
                    {iconOnly ? null : 'Đánh dấu quá hạn'}
                </Button>
            </Tooltip>
        </Popconfirm>
    );
}

/**
 * Nút "Đánh dấu quá hạn" / "Gỡ quá hạn" - TỰ GỌI mutation (không phải prop) để 4 view dùng
 * chung `TaskActionsBar` không phải truyền thêm handler. Là component riêng để hook chỉ chạy
 * khi nút thật sự hiện (người có `canApprove` + Task đủ điều kiện). Cùng permission
 * `periodic_tasks.approve` với Khoá/Mở khoá.
 */
export function OverdueMarkButton({
    task,
    size,
    iconOnly,
}: {
    task: PeriodicTask;
    size: 'small' | 'middle';
    iconOnly: boolean;
}) {
    const { message } = App.useApp();
    const markMutation = useMarkPeriodicTaskOverdue();
    const unmarkMutation = useUnmarkPeriodicTaskOverdue();

    return (
        <OverdueMarkButtonView
            task={task}
            size={size}
            iconOnly={iconOnly}
            markLoading={markMutation.isPending}
            unmarkLoading={unmarkMutation.isPending}
            onUnmark={() =>
                unmarkMutation.mutate(task.id, {
                    onSuccess: () => message.success(`Đã gỡ đánh dấu quá hạn "${task.title}"`),
                    onError: (err) => message.error(getApiErrorMessage(err, 'Gỡ đánh dấu quá hạn thất bại')),
                })
            }
            onMark={() =>
                markMutation.mutate(task.id, {
                    onSuccess: () => message.success(`Đã đánh dấu quá hạn "${task.title}"`),
                    onError: (err) => message.error(getApiErrorMessage(err, 'Đánh dấu quá hạn thất bại')),
                })
            }
        />
    );
}

/**
 * TaskActionsBar - nhóm nút Thao tác cho 1 `PeriodicTask`, tách ra từ cột
 * "Thao tác" gốc ở `cong-viec-dinh-ky/page.tsx` (Phase 1-7) để Phase 8 (view
 * switcher - PLAN mục Phase 8) tái dùng NGUYÊN VẸN cho Agenda/Kanban/Calendar,
 * tránh 4 nơi tự viết lại logic RBAC (dễ lệch nhau, đúng nguyên tắc "sửa 1
 * chỗ" của dự án). KHÔNG tự tính permission - nhận sẵn `canEdit`/`canApprove`/
 * `canDelete` từ trang cha (đã gọi `useMyPermissions()` 1 lần duy nhất).
 *
 * Nút "Liên kết"/"Checklist"/"Lịch sử" LUÔN hiện (chỉ cần `periodic_tasks.view`
 * - ai đứng được ở trang này cũng có), mirror đúng hành vi cột gốc.
 */
export interface TaskActionsBarProps {
    task: PeriodicTask;
    canEdit: boolean;
    canEditLocked: boolean;
    canApprove: boolean;
    /**
     * boolean, hoặc hàm theo từng Task (xoá theo scope cần biết Task của ai / phòng ban nào).
     * Hàm trả CHUỖI = có quyền xoá nhưng không xoá được Task này -> nút Xoá mờ, rê chuột xem lý do
     * (xem `periodicTaskDeleteAccess`).
     */
    canDelete: boolean | ((task: PeriodicTask) => boolean | string);
    onLink: (task: PeriodicTask) => void;
    onChecklist: (task: PeriodicTask) => void;
    /** Mở modal "Khách hàng liên quan". Nút chỉ hiện khi có prop này VÀ `task.customerCount > 0`. */
    onCustomers?: (task: PeriodicTask) => void;
    onAudit: (task: PeriodicTask) => void;
    onEdit: (task: PeriodicTask) => void;
    onLock: (task: PeriodicTask) => void;
    onUnlock: (task: PeriodicTask) => void;
    onDelete: (task: PeriodicTask) => void;
    /** Đang gọi PATCH .../unlock cho ĐÚNG task này (mirror check
     * `unlockMutation.variables === record.id` ở page gốc). */
    unlockLoading?: boolean;
    size?: 'small' | 'middle';
    /** Cho phép nút xuống dòng (dùng ở Card hẹp của Agenda/Kanban) thay vì
     * tràn ngang như ở Table gốc. */
    wrap?: boolean;
    /** MỚI (2026-09-28, Kanban): chỉ hiện icon (nhãn chữ chuyển thành Tooltip) để thanh nút nhỏ lại. */
    iconOnly?: boolean;
    /**
     * Thay nút "Đánh dấu/Gỡ quá hạn" (mặc định `OverdueMarkButton` tự gọi mutation). Mẫu minh hoạ trong Hướng dẫn
     * truyền `OverdueMarkButtonView` để không gọi API. Chỉ được gọi khi `canApprove`.
     */
    renderOverdue?: (task: PeriodicTask, size: 'small' | 'middle', iconOnly: boolean) => React.ReactNode;
    /** Hiện nút Feedback gọn (icon + số feedback) - dùng ở view KHÔNG có cột Feedback (Kanban...). */
    showFeedback?: boolean;
    /** Kanban: chặn kéo thẻ khi bấm nút Feedback. */
    stopDrag?: boolean;
}

export function TaskActionsBar({
    task,
    canEdit,
    canEditLocked,
    canApprove,
    canDelete,
    onLink,
    onChecklist,
    onCustomers,
    onAudit,
    onEdit,
    onLock,
    onUnlock,
    onDelete,
    unlockLoading,
    size = 'small',
    wrap = false,
    iconOnly = false,
    renderOverdue,
    showFeedback = false,
    stopDrag = false,
}: TaskActionsBarProps) {
    // Phase 5 (PLAN mục 2.9) - Task khoá mà thiếu `edit_locked` -> vẫn HIỆN
    // nút Sửa (biết mình có periodic_tasks.edit) nhưng disable kèm Tooltip,
    // tránh gọi PATCH ăn 403 mới biết - mirror ĐÚNG cột gốc.
    const editDisabled = task.isLocked && !canEditLocked;
    const checklistProgress = getChecklistProgress(task);
    // Chế độ icon: ẩn chữ, đưa nhãn vào Tooltip.
    const lbl = (text: string) => (iconOnly ? null : text);
    const tip = (title: string, node: React.ReactElement) => (iconOnly ? <Tooltip title={title}>{node}</Tooltip> : node);

    return (
        <Space size="small" wrap={wrap}>
            {tip(
                'Liên kết',
                <Button size={size} icon={<ApartmentOutlined />} onClick={() => onLink(task)}>
                    {lbl('Liên kết')}
                </Button>,
            )}
            {checklistProgress ? (
                // Nhãn "X/Z" + màu theo tiến độ (đỏ < 1/2, vàng >= 1/2, xanh khi xong đủ) -
                // xem `getChecklistTone()`. Dùng `color` preset của antd v6 nên hover/focus vẫn đúng chuẩn.
                <Tooltip title={`Đã hoàn thành ${checklistProgress.done}/${checklistProgress.total} mục checklist`}>
                    <Button
                        size={size}
                        className="pt-checklist-btn"
                        color={getChecklistTone(checklistProgress)}
                        variant="outlined"
                        icon={<CheckSquareOutlined />}
                        onClick={() => onChecklist(task)}
                    >
                        {lbl('Checklist')} {checklistProgress.done}/{checklistProgress.total}
                    </Button>
                </Tooltip>
            ) : (
                tip(
                    'Checklist',
                    <Button size={size} className="pt-checklist-btn" icon={<CheckSquareOutlined />} onClick={() => onChecklist(task)}>
                        {lbl('Checklist')}
                    </Button>,
                )
            )}
            {showFeedback && <TaskFeedbackButton task={task} size={size} stopDrag={stopDrag} />}
            {onCustomers && (task.customerCount ?? 0) > 0 && (
                tip(
                    `Khách hàng (${task.customerCount})`,
                    <Button size={size} icon={<TeamOutlined />} onClick={() => onCustomers(task)}>
                        {iconOnly ? task.customerCount : `Khách hàng (${task.customerCount})`}
                    </Button>,
                )
            )}
            {tip(
                'Lịch sử',
                <Button size={size} icon={<HistoryOutlined />} onClick={() => onAudit(task)}>
                    {lbl('Lịch sử')}
                </Button>,
            )}
            {canEdit && (
                <Tooltip title={editDisabled ? 'Công việc đang bị khoá - cần quyền "Sửa khi đang khoá"' : iconOnly ? 'Sửa' : ''}>
                    <Button size={size} icon={<EditOutlined />} disabled={editDisabled} onClick={() => onEdit(task)}>
                        {lbl('Sửa')}
                    </Button>
                </Tooltip>
            )}
            {canApprove &&
                (task.isLocked ? (
                    <Popconfirm
                        title="Mở khoá Công việc này?"
                        onConfirm={() => onUnlock(task)}
                        okText="Mở khoá"
                        cancelText="Huỷ"
                    >
                        {tip(
                            'Mở khoá',
                            <Button size={size} icon={<UnlockOutlined />} loading={unlockLoading}>
                                {lbl('Mở khoá')}
                            </Button>,
                        )}
                    </Popconfirm>
                ) : (
                    tip(
                        'Khoá',
                        <Button size={size} icon={<LockOutlined />} onClick={() => onLock(task)}>
                            {lbl('Khoá')}
                        </Button>,
                    )
                ))}
            {canApprove && (renderOverdue ? renderOverdue(task, size, iconOnly) : <OverdueMarkButton task={task} size={size} iconOnly={iconOnly} />)}
            {(() => {
                const del = typeof canDelete === 'function' ? canDelete(task) : canDelete;
                if (del === false) return null;
                if (typeof del === 'string') {
                    // Có quyền xoá nhưng Task ngoài phạm vi xoá: nút mờ + lý do (bọc span để Tooltip vẫn bắt chuột khi nút disabled).
                    return (
                        <Tooltip title={del}>
                            <span style={{ display: 'inline-block', cursor: 'not-allowed' }}>
                                <Button size={size} danger disabled icon={<DeleteOutlined />} aria-label="Xoá (không đủ phạm vi)" style={{ pointerEvents: 'none' }}>
                                    {lbl('Xoá')}
                                </Button>
                            </span>
                        </Tooltip>
                    );
                }
                return tip(
                    'Xoá',
                    <Button size={size} danger icon={<DeleteOutlined />} onClick={() => onDelete(task)}>
                        {lbl('Xoá')}
                    </Button>,
                );
            })()}
        </Space>
    );
}
