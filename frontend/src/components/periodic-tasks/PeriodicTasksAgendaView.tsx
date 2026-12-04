'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Collapse, Badge, Typography, Empty, Spin } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { TaskActionsBarProps } from './TaskActionsBar';
import { PeriodicTaskSheetTable } from './PeriodicTaskSheetTable';
import { PeriodicTaskMobileList } from './PeriodicTaskMobileList';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { TaskChainInfo, TaskLinkEdge } from '@/lib/utils/taskLinkChains';
import type { PeriodicTaskStatus } from '@/lib/api/periodic-task-statuses.api';
import type { InlineTaskSave } from '@/lib/hooks/useInlineTaskSave';

dayjs.locale('vi');

const { Text } = Typography;

/** Viết hoa CHỮ CÁI ĐẦU của MỖI TỪ trong tên thứ tiếng Việt trả về từ dayjs
 * locale 'vi' (mặc định toàn chữ thường, vd "thứ hai") - KHÔNG đụng phần
 * ngày/tháng/năm phía sau. Dùng `\p{L}` (Unicode letter, có \u flag) để xử
 * lý đúng ký tự có dấu tiếng Việt, không chỉ a-z. */
function capitalizeVietnameseWeekday(weekday: string): string {
    return weekday.replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
}

type ActionHandlers = Pick<
    TaskActionsBarProps,
    'canEdit' | 'canEditLocked' | 'canApprove' | 'canDelete' | 'onLink' | 'onChecklist' | 'onCustomers' | 'onAudit' | 'onEdit' | 'onLock' | 'onUnlock' | 'onDelete'
> & {
    isUnlocking: (taskId: number) => boolean;
};

export interface PeriodicTasksAgendaViewProps extends ActionHandlers {
    tasks: PeriodicTask[];
    loading?: boolean;
    /** Nút thao tác chỉ icon - do toggle ở page quyết định. */
    iconActions?: boolean;
    /** Bật = bỏ các panel gập theo ngày, hiện 1 bảng duy nhất có cột NGÀY (toggle ở page). Mặc định tắt. */
    dayColumn?: boolean;
    /** Phase 8 - chuỗi liên kết đã tính từ TOÀN BỘ `tasks` (không chỉ trong
     * 1 ngày) - Agenda tự sắp lại thành viên LIỀN NHAU trong TỪNG panel
     * ngày (2 Task cùng chuỗi nhưng khác ngày sẽ KHÔNG được nối - chỉ hiện
     * `TaskChainBadge` cho biết còn liên kết ở panel khác, xem JSDoc
     * `TaskMiniCard.chainInfo`). */
    chains?: Map<number, TaskChainInfo>;
    /** Cạnh cha-con thật của TOÀN BỘ `tasks` (cùng nguồn với `chains`, xem
     * `useTaskLinksAmong().edges` ở `cong-viec-dinh-ky/page.tsx`) - cần
     * truyền xuống `TaskChainGroupedList` để dựng ĐÚNG cây phân cấp
     * (2026-09-15: fix bug cấp lồng tính theo vị trí hiển thị thay vì theo
     * cạnh cha-con thật, xem JSDoc `TaskChainGroupedList`). */
    edges?: TaskLinkEdge[];
    resolveChainTask?: (taskId: number) => Pick<PeriodicTask, 'title' | 'periodStartDate'> | undefined;
    /** Sửa nhanh ngay trên bảng (xem `PeriodicTaskSheetTable`). Thiếu = bảng chỉ đọc như cũ. */
    onInlineSave?: InlineTaskSave;
    statuses?: PeriodicTaskStatus[];
}

/**
 * PeriodicTasksAgendaView - View 1 (Phase 8, PLAN mục Phase 8 "Cải tiến view
 * switcher"). Nhóm `tasks` theo `periodStartDate` (Y-M-D), mỗi ngày 1 panel
 * Collapse gập/mở, mặc định GẬP HẾT trừ panel khớp HÔM NAY - nếu hôm nay
 * không có Task nào, tự mở panel ngày GẦN NHẤT SẮP TỚI (tương lai gần nhất);
 * nếu không còn ngày nào trong tương lai (toàn bộ Task đã ở quá khứ), mở
 * panel ngày GẦN NHẤT ĐÃ QUA (mới nhất trong quá khứ) để không mở lên trống
 * trơn. Chỉ tính toán mặc định NGAY LẦN ĐẦU dữ liệu tải xong - không tự đóng
 * lại panel người dùng vừa mở tay khi `tasks` refetch lại (vd sau khi Sửa 1
 * Task) - xem `hasSetDefaultRef` bên dưới.
 *
 * KHÔNG tự lọc/phân trang lại - nhận nguyên `tasks` đã được BE áp RBAC +
 * filter từ trang cha (`cong-viec-dinh-ky/page.tsx`), mirror đúng nguyên tắc
 * "FE chỉ việc gọi bình thường" ở JSDoc đầu file đó.
 */
export function PeriodicTasksAgendaView({ tasks, loading, chains, resolveChainTask, iconActions = true, dayColumn: dayColumnProp = false, onInlineSave, statuses, ...actions }: PeriodicTasksAgendaViewProps) {
    // Mobile: bỏ bảng sheet (cuộn ngang) -> thẻ dọc; chế độ "Cột ngày" là bảng nên không áp dụng trên mobile.
    const isMobile = useIsMobile();
    const dayColumn = dayColumnProp && !isMobile;
    const groups = useMemo(() => {
        const map = new Map<string, PeriodicTask[]>();
        for (const t of tasks) {
            const key = dayjs(t.periodStartDate).format('YYYY-MM-DD');
            const arr = map.get(key) ?? [];
            arr.push(t);
            map.set(key, arr);
        }
        // Sắp xếp key tăng dần theo ngày (gần nhất trước).
        return Array.from(map.entries()).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    }, [tasks]);

    const [activeKeys, setActiveKeys] = useState<string[]>([]);
    // Chỉ set mặc định 1 LẦN DUY NHẤT (lần đầu có dữ liệu) - tránh việc mỗi
    // lần `tasks` refetch (vd sau khi Sửa/Khoá 1 Task) lại đè mất panel người
    // dùng đang mở tay.
    const hasSetDefaultRef = useRef(false);

    useEffect(() => {
        if (hasSetDefaultRef.current || groups.length === 0) return;
        const todayKey = dayjs().format('YYYY-MM-DD');
        const keys = groups.map(([key]) => key);
        let defaultKey: string;
        if (keys.includes(todayKey)) {
            defaultKey = todayKey;
        } else {
            const nextFuture = keys.find((key) => key > todayKey);
            defaultKey = nextFuture ?? keys[keys.length - 1];
        }
        setActiveKeys([defaultKey]);
        hasSetDefaultRef.current = true;
    }, [groups]);

    if (loading) {
        return (
            <div style={{ padding: 48, textAlign: 'center' }}>
                <Spin />
            </div>
        );
    }

    if (groups.length === 0) {
        return <Empty description="Không có Công việc nào khớp bộ lọc" style={{ padding: 48 }} />;
    }

    if (dayColumn) {
        // NEW (2026-11-26): 1 bảng chung, cột NGÀY gộp dòng thay cho panel gập theo ngày.
        return (
            <PeriodicTaskSheetTable
                tasks={tasks}
                dayColumn
                chains={chains}
                resolveChainTask={resolveChainTask}
                iconActions={iconActions}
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
                isUnlocking={actions.isUnlocking}
                onInlineSave={onInlineSave}
                statuses={statuses}
            />
        );
    }

    const todayKey = dayjs().format('YYYY-MM-DD');

    return (
        <Collapse
            size={isMobile ? 'small' : undefined}
            activeKey={activeKeys}
            onChange={(keys) => setActiveKeys(Array.isArray(keys) ? keys : [keys])}
            items={groups.map(([dateKey, groupTasks]) => {
                const isToday = dateKey === todayKey;
                const doneCount = groupTasks.filter((t) => t.status?.isDoneState).length;
                return {
                    key: dateKey,
                    label: (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Text strong>{capitalizeVietnameseWeekday(dayjs(dateKey).format('dddd'))}, {dayjs(dateKey).format('DD/MM/YYYY')}</Text>
                            {isToday && <Tag color="blue">Hôm nay</Tag>}
                            <Badge count={groupTasks.length} color="#1890ff" showZero />
                            {doneCount > 0 && (
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    {doneCount}/{groupTasks.length} đã xong
                                </Text>
                            )}
                        </span>
                    ),
                    // [AGENT] OLD CODE (giữ để rollback): <TaskChainGroupedList ... renderTask={(task) => <TaskMiniCard ... footer={<TaskActionsBar .../>} />} />
                    // NEW (2026-11-26): bảng kiểu sheet gom theo Người phụ trách (xem PeriodicTaskSheetTable).
                    children: isMobile ? (
                        <PeriodicTaskMobileList
                            tasks={groupTasks}
                            groupByAssignee
                            chains={chains}
                            resolveChainTask={resolveChainTask}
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
                            isUnlocking={actions.isUnlocking}
                            onInlineSave={onInlineSave}
                            statuses={statuses}
                        />
                    ) : (
                        <PeriodicTaskSheetTable
                            tasks={groupTasks}
                            chains={chains}
                            resolveChainTask={resolveChainTask}
                            iconActions={iconActions}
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
                            isUnlocking={actions.isUnlocking}
                            onInlineSave={onInlineSave}
                            statuses={statuses}
                        />
                    ),
                };
            })}
        />
    );
}