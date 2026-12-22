'use client';

import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { creatorRoleInTask, CREATOR_ROLE_TAG, orderCreatorGroups, shouldGroupChecklistByCreator } from '@/lib/utils/checklistCreatorGroups';
import { Modal, Typography, Progress, Button, App, Popconfirm, Checkbox, Space, Empty, Spin, Divider, Pagination, Collapse, Select, Switch, Tooltip } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { ChecklistTextArea } from './ChecklistTextArea';
import { DeleteOutlined, PlusOutlined, ArrowUpOutlined, ArrowDownOutlined, CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useUsersList } from '@/lib/hooks/useUsers';
import { useRoleColorMap } from '@/lib/hooks/useRoleColorMap';
import { UserMiniCard } from '@/app/(dashboard)/attendance-device/UserMiniCard';
import {
    useAddTaskChecklistItem,
    useUpdateTaskChecklistItem,
    useRemoveTaskChecklistItem,
    useMoveTaskChecklistItem,
    useTaskChecklistPage,
    useLinkedChildrenChecklistPage,
} from '@/lib/hooks/usePeriodicTaskChecklistItems';
import { useChecklistTickGuard, type TickIntent } from '@/lib/hooks/useChecklistTickGuard';
import { PeriodicTask, PeriodicTaskChecklistItem } from '@/lib/api/periodic-tasks.api';
import { CHECKLIST_PAGE_SIZE, type ChecklistSortMode } from '@/lib/api/periodic-task-checklist-items.api';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { SimpleList } from '@/components/common/SimpleList';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { PeriodTypeTag } from './PeriodTypeTag';
import { themeBorder, themeText } from '@/lib/user-settings/themed-colors';
import { useInFlightGuard } from '@/lib/periodic-tasks/in-flight-guard';

const { Text } = Typography;

interface Props {
    open: boolean;
    onClose: () => void;
    task: PeriodicTask | null;
}

/**
 * TaskChecklistModal - UI Phase 6 (PLAN_PERIODIC_TASKS_MODULE.md mục 6):
 * checklist con kiểu Trello (item phẳng, không có vòng đời/recurring riêng).
 * Mirror TRỰC TIẾP `TaskLinksModal.tsx` về nguyên tắc chung (fetch riêng qua
 * `usePeriodicTask(id)` vì `task` prop từ danh sách KHÔNG có `checklistItems`,
 * gate quyền/khoá giống hệt, toast lỗi qua `getApiErrorMessage`) nhưng TÁCH
 * THÀNH modal riêng (không nhét vào `TaskLinksModal`) vì đây là 1 nhóm chức
 * năng độc lập, đủ lớn để có nút riêng ở bảng danh sách.
 *
 * Khớp đúng 5 endpoint BE của `PeriodicTasksController` phần Phase 6 (xem
 * `periodic-task-checklist-items.api.ts`). Không có permission/scope riêng -
 * xem = `periodic_tasks.view` (đã có sẵn vì đứng được ở trang danh sách), sửa
 * (thêm/tick/sửa nội dung/xoá/sắp xếp) = `periodic_tasks.edit`, và bị chặn
 * thêm bởi `edit_locked` khi Task đang khoá (mirror `TaskLinksModal`).
 *
 * ⚠️ Sắp xếp lại thứ tự: dự án CHƯA có thư viện kéo-thả (drag-and-drop) nào
 * được cài (`grep` xác nhận không có `@dnd-kit`/`react-beautiful-dnd` trong
 * `package.json`) - để tránh thêm phụ thuộc mới chỉ cho 1 tính năng nhỏ, dùng
 * 2 nút "Lên"/"Xuống" (đổi chỗ với item liền kề) rồi gọi API
 * `reorder(itemIds)` với TOÀN BỘ thứ tự mới - vẫn đúng đề bài "kéo-thả kiểu
 * Trello" về mặt kết quả (sắp xếp lại được `position`), chỉ khác cơ chế
 * tương tác. Nếu sau này chủ dự án muốn kéo-thả chuột thật, đổi phần render
 * danh sách + `handleMove` này sang 1 thư viện DnD, KHÔNG cần đổi API/hook.
 *
 * Phase 9 (tích hợp Task con vào chung Checklist): thêm section "Task con
 * liên kết" bên dưới, đọc trang `GET /:id/linked-children-checklist` (phân trang 10 dòng) (field MỚI,
 * HOÀN TOÀN tách biệt khỏi `checklistItems` ở trên - xem JSDoc field đó ở
 * `periodic-tasks.api.ts`). Section này CHỈ hiển thị (checkbox luôn
 * `disabled`, không có nút sửa/xoá/sắp xếp nào) - Task con tick "xong" tự
 * động theo status thật của chính nó, không qua thao tác tay ở đây. % hoàn
 * thành ở đầu modal gộp CẢ 2 hạng mục thành 1 con số chung (đúng nghĩa
 * "chung 1 checklist"), nhưng 2 danh sách bên dưới vẫn hiển thị tách riêng.
 *
 * Gom nhóm checklist item theo Người tạo (`createdById`, MỚI - yêu cầu chủ
 * dự án qua ảnh chụp DB `periodic_task_checklist_items`): CHỈ gom khi trang
 * hiện tại (`items`, đã phân trang) có TỪ 2 người tạo khác nhau trở lên
 * (`distinctCreatorCount >= 2`) - đúng yêu cầu "nếu checklist không có 2
 * User tạo thì cứ giữ như cũ" (danh sách phẳng, y hệt trước đây, KHÔNG bọc
 * `Collapse`). Khi có ≥2 người tạo, bọc mỗi nhóm trong 1 `Collapse.Panel`
 * (border sẵn của `Collapse` đóng vai trò "separator" giữa các nhóm), tiêu
 * đề panel = `UserMiniCard` của người tạo (bỏ Tag Vai trò qua `hideRoleTag`,
 * chữ nhỏ `nameFontSize=11`, `borderRadius=6` + `avatarShape="square"` cho
 * "vuông" hơn dạng viên thuốc mặc định - đúng yêu cầu). `createdById` chỉ có
 * ID thô (BE KHÔNG join relation `createdBy` cho danh sách checklist, xem
 * JSDoc interface `PeriodicTaskChecklistItem`) nên phải tự tra tên qua
 * `useUsersList()` (mirror `TaskLinksModal.tsx` dùng `allUsers` cho
 * `UserMiniCard` của Phụ trách chính) - `createdById === null` (dữ liệu cũ
 * trước khi có cột này) gom vào 1 nhóm riêng "Không xác định".
 * Sort + ẩn/hiện hoàn thành (MỚI): 2 điều khiển ở thanh công cụ trên danh sách
 * - Select "Thứ tự tay / Mới nhất / Cũ nhất" và Switch "Ẩn đã hoàn thành". Vì
 * danh sách PHÂN TRANG server-side nên cả 2 gửi thẳng lên BE (`sort`,
 * `hideDone`) chứ không sort/lọc client-side (sẽ chỉ đúng trong 1 trang 10
 * dòng). Đổi 1 trong 2 -> về trang 1. Khi đang sort theo ngày hoặc đang ẩn
 * item, nút Lên/Xuống bị vô hiệu (thứ tự hiển thị không còn khớp `position`
 * nên "liền kề" trên màn hình khác "liền kề" trong DB).
 * `<Collapse key={itemPage}>` CỐ Ý remount mỗi lần đổi trang - `items` là
 * TRANG ĐANG XEM (không phải toàn bộ checklist), gom nhóm chỉ có ý nghĩa
 * trong phạm vi trang đó; remount để nhóm mới của trang mới luôn mở sẵn
 * (`defaultActiveKey`) thay vì bị đóng do giữ state cũ từ trang trước.
 */
export function TaskChecklistModal({ open, onClose, task }: Props) {
    const { message } = App.useApp();
    const { can } = useMyPermissions();
    const hasEditPermission = can('periodic_tasks.edit');
    const canEditLocked = can('periodic_tasks.edit_locked');

    const taskId = task?.id ?? null;
    // Khoá/quyền lấy từ `task` prop (danh sách đã có `isLocked`) - KHÔNG gọi `GET /:id`
    // nặng chỉ để đọc cờ này. 2 danh sách bên dưới tự PHÂN TRANG SERVER-SIDE (tối đa
    // `CHECKLIST_PAGE_SIZE` = 10 dòng/trang), chỉ fetch khi modal đang mở.
    const isLocked = task?.isLocked ?? false;
    const lockBlocksEdit = isLocked && !canEditLocked;
    const canEdit = hasEditPermission && !lockBlocksEdit;

    const [itemPage, setItemPage] = useState(1);
    const [childPage, setChildPage] = useState(1);
    const [sortMode, setSortMode] = useState<ChecklistSortMode>('position');
    const [hideDone, setHideDone] = useState(false);
    const reorderDisabled = sortMode !== 'position' || hideDone;
    const { data: itemsData, isLoading: itemsLoading, isFetching: itemsFetching } = useTaskChecklistPage(taskId, itemPage, open, {
        sort: sortMode,
        hideDone,
    });
    const { data: childrenData, isLoading: childrenLoading } = useLinkedChildrenChecklistPage(taskId, childPage, open);

    const items = itemsData?.data ?? [];
    const linkedChildren = childrenData?.data ?? [];
    // `total`/`done` là của TOÀN BỘ danh sách (không chỉ trang đang xem) - % gộp CẢ
    // checklist item thật + Task con liên kết thành 1 con số chung, như trước.
    const itemsTotal = itemsData?.total ?? 0;
    const childrenTotal = childrenData?.total ?? 0;
    const totalCount = itemsTotal + childrenTotal;
    const totalDoneCount = (itemsData?.done ?? 0) + (childrenData?.done ?? 0);
    const percent = totalCount > 0 ? Math.round((totalDoneCount / totalCount) * 100) : 0;
    const itemTotalPages = itemsData?.totalPages ?? 0;
    // Số dòng SAU lọc (dùng cho phân trang/Empty); BE cũ chưa có field này -> rơi về `total`.
    const itemsFilteredTotal = itemsData?.filteredTotal ?? itemsTotal;

    // Gom nhóm theo Người tạo (xem JSDoc đầu file) - chỉ trong phạm vi trang
    // `items` đang xem. `allUsers` để tra tên hiển thị từ `createdById` thô
    // (mirror `TaskLinksModal.tsx` dùng cho `UserMiniCard` của Phụ trách chính).
    const { users: allUsers } = useUsersList();
    const { getRoleColor } = useRoleColorMap();
    const userNameById = useMemo(
        () => new Map<number, string>(allUsers.map((u: { id: number; name: string }) => [u.id, u.name])),
        [allUsers],
    );
    // Giữ nguyên vị trí (index) của item trong TOÀN BỘ trang - cần để 2 nút
    // "Lên"/"Xuống" biết đang ở đầu/cuối TRANG (không phải đầu/cuối NHÓM),
    // hành vi y hệt trước khi có gom nhóm.
    const itemIndexById = useMemo(() => new Map(items.map((it, idx) => [it.id, idx] as const)), [items]);
    const groupedByCreator = useMemo(() => {
        const map = new Map<string, PeriodicTaskChecklistItem[]>();
        for (const it of items) {
            const key = it.createdById == null ? 'unknown' : String(it.createdById);
            const bucket = map.get(key);
            if (bucket) bucket.push(it);
            else map.set(key, [it]);
        }
        return map;
    }, [items]);
    // "Nếu checklist không có 2 User tạo thì cứ giữ như cũ" - chỉ gom nhóm
    // khi trang đang xem có TỪ 2 người tạo khác nhau trở lên.
    // MỚI: Task có từ 2 người phụ trách trở lên (chính + phụ) -> LUÔN chia vùng theo người tạo, kể cả khi trang này chỉ
    // có 1 người tạo, để biết rõ checklist là của ai.
    const shouldGroupByCreator = shouldGroupChecklistByCreator(groupedByCreator.size, task);
    // Thứ tự vùng: Phụ trách chính -> Phụ trách phụ -> người khác -> không xác định.
    const orderedCreatorGroups = useMemo(() => orderCreatorGroups(groupedByCreator, task), [groupedByCreator, task]);

    const addMutation = useAddTaskChecklistItem();
    const updateMutation = useUpdateTaskChecklistItem();
    const removeMutation = useRemoveTaskChecklistItem();
    const moveMutation = useMoveTaskChecklistItem();

    const [newContent, setNewContent] = useState('');
    const [editingItemId, setEditingItemId] = useState<number | null>(null);
    const [editingContent, setEditingContent] = useState('');
    // C-TASK-13: chặn gửi trùng khi thao tác nhanh (Enter 2 lần khi thêm, double-click checkbox) - xem `in-flight-guard.ts`.
    const inFlight = useInFlightGuard();

    const handleAdd = () => {
        if (!task || !newContent.trim()) return;
        // Guard Task ĐÃ HOÀN THÀNH: hỏi lại; "Chưa hoàn thành" -> reopen (BE đổi in_progress + kéo kỳ tới hôm nay).
        guardAdd(task, (reopen) => doAdd(task.id, reopen));
    };
    const doAdd = (taskId: number, reopen?: boolean) => {
        if (!inFlight.tryStart('add')) return;
        addMutation.mutate(
            { taskId, content: newContent.trim(), reopen },
            {
                onSettled: () => inFlight.finish('add'),
                onSuccess: (res) => {
                    message.success('Đã thêm checklist item');
                    if (reopen && task) markTaskReopened(task);
                    setNewContent('');
                    // Item mới nằm CUỐI danh sách (thứ tự tay/cũ nhất) -> nhảy tới trang cuối;
                    // sort "Mới nhất" thì item mới ở ĐẦU -> trang 1. Item mới luôn chưa xong nên
                    // khi ẩn hoàn thành, tổng hiển thị = total - done.
                    const visibleTotal = hideDone ? res.total - res.done : res.total;
                    setItemPage(sortMode === 'newest' ? 1 : Math.max(1, Math.ceil(visibleTotal / CHECKLIST_PAGE_SIZE)));
                },
                onError: (err) => message.error(getApiErrorMessage(err, 'Thêm checklist item thất bại')),
            },
        );
    };

    const { guardTick, guardAdd, markTaskStatusAfterTick, markTaskReopened } = useChecklistTickGuard();
    const handleToggleDone = (item: PeriodicTaskChecklistItem) => {
        if (!task) return;
        if (inFlight.isBusy(`tick:${item.id}`)) return;
        const doTick = (nextStatusCode?: 'in_progress' | 'in_review' | 'completed', intent?: TickIntent) => {
            if (!inFlight.tryStart(`tick:${item.id}`)) return;
            updateMutation.mutate(
                {
                    taskId: task.id,
                    itemId: item.id,
                    data: { isDone: !item.isDone, ...(nextStatusCode ? { nextStatusCode } : {}), ...(intent?.reopen ? { reopen: true } : {}) },
                },
                {
                    onSettled: () => inFlight.finish(`tick:${item.id}`),
                    // Ghi nhớ status mới NGAY (props `task` có thể chưa refetch) -> lần thêm/tick sau không hỏi lặp.
                    onSuccess: () => (intent?.reopen ? markTaskReopened(task) : markTaskStatusAfterTick(task, nextStatusCode)),
                    onError: (err) => message.error(getApiErrorMessage(err, 'Cập nhật trạng thái thất bại')),
                },
            );
        };
        guardTick(task, { isTicking: !item.isDone, remainingUndone: totalCount - totalDoneCount }, doTick);
    };

    const startEdit = (item: PeriodicTaskChecklistItem) => {
        setEditingItemId(item.id);
        setEditingContent(item.content);
    };

    const cancelEdit = () => {
        setEditingItemId(null);
        setEditingContent('');
    };

    const handleSaveEdit = (item: PeriodicTaskChecklistItem) => {
        if (!task) return;
        const trimmed = editingContent.trim();
        if (!trimmed) {
            message.error('Nội dung không được để trống');
            return;
        }
        if (trimmed === item.content) {
            cancelEdit();
            return;
        }
        updateMutation.mutate(
            { taskId: task.id, itemId: item.id, data: { content: trimmed } },
            {
                onSuccess: () => {
                    message.success('Đã sửa nội dung');
                    cancelEdit();
                },
                onError: (err) => message.error(getApiErrorMessage(err, 'Sửa nội dung thất bại')),
            },
        );
    };

    const handleRemove = (item: PeriodicTaskChecklistItem) => {
        if (!task) return;
        removeMutation.mutate(
            { taskId: task.id, itemId: item.id },
            {
                onSuccess: () => {
                    message.success('Đã xoá checklist item');
                    // Xoá dòng duy nhất của trang cuối -> lùi 1 trang, tránh dừng ở trang trống.
                    if (items.length === 1 && itemPage > 1) setItemPage(itemPage - 1);
                },
                onError: (err) => message.error(getApiErrorMessage(err, 'Xoá checklist item thất bại')),
            },
        );
    };

    // Đổi chỗ với item liền kề (BE lo, xuyên trang) - chỉ gửi hướng, không gửi cả thứ tự.
    const handleMove = (item: PeriodicTaskChecklistItem, direction: 'up' | 'down') => {
        if (!task) return;
        moveMutation.mutate(
            { taskId: task.id, itemId: item.id, direction },
            {
                onError: (err) => message.error(getApiErrorMessage(err, 'Sắp xếp lại thất bại')),
            },
        );
    };

    // Reset form phụ NGAY LÚC đóng (không dùng `useEffect` theo dõi `open`
    // để tránh anti-pattern "setState đồng bộ trong effect" -
    // `react-hooks/set-state-in-effect` - mirror cách `TaskLinksModal.resetAndClose()`
    // reset trực tiếp trong handler, không qua effect).
    const resetAndClose = () => {
        setNewContent('');
        setEditingItemId(null);
        setEditingContent('');
        setItemPage(1);
        setChildPage(1);
        setSortMode('position');
        setHideDone(false);
        onClose();
    };

    /**
     * Dòng log nhỏ "Tạo lúc ... • hoàn thành lúc ..." hiển thị dưới nội dung
     * mỗi checklist item (yêu cầu chủ dự án qua ảnh chụp modal Checklist).
     *
     * BE KHÔNG có cột `completed_at` riêng - `updatedAt` cập nhật ở MỌI thay
     * đổi của item (tick/bỏ tick, sửa nội dung, đổi vị trí khi "Lên"/"Xuống"
     * - xem `@UpdateDateColumn` ở `periodic-task-checklist-item.entity.ts`).
     * Vì vậy CHỈ diễn giải `updatedAt` là mốc "hoàn thành" khi item đang
     * `isDone === true` tại thời điểm hiển thị - đúng nghĩa "thời điểm
     * checklist ĐÃ xong". Khi đang chưa xong (chưa tick, hoặc vừa bỏ tick =
     * "undo") chỉ hiển thị mốc Tạo, tránh gắn nhãn "hoàn thành" sai cho 1
     * item hiện KHÔNG ở trạng thái xong.
     *
     * Quy tắc hiển thị mốc hoàn thành (đúng ví dụ chủ dự án đưa ra): nếu
     * cùng ngày với lúc tạo -> chỉ hiện giờ ("hoàn thành lúc 13:00"); khác
     * ngày -> hiện đầy đủ giờ + ngày ("hoàn thành lúc 10:00 26/09/2026").
     */
    const formatChecklistTimestampLine = (item: PeriodicTaskChecklistItem): string => {
        const created = dayjs(item.createdAt);
        const createdText = `Tạo lúc ${created.format('HH:mm DD/MM/YYYY')}`;

        if (!item.isDone) return createdText;

        const updated = dayjs(item.updatedAt);
        // `updatedAt` chưa từng đổi so với `createdAt` (item vừa tạo đã ở
        // trạng thái xong, hiếm gặp) -> không có mốc hoàn thành riêng để hiện.
        if (!updated.isValid() || !updated.isAfter(created)) return createdText;

        const completedText = updated.isSame(created, 'day')
            ? `hoàn thành lúc ${updated.format('HH:mm')}`
            : `hoàn thành lúc ${updated.format('HH:mm DD/MM/YYYY')}`;

        return `${createdText} • ${completedText}`;
    };

    // Render 1 dòng checklist item - dùng CHUNG cho cả danh sách phẳng (khi
    // KHÔNG gom nhóm) lẫn bên trong từng `Collapse.Panel` (khi CÓ gom nhóm,
    // xem JSDoc đầu file). `index` LUÔN là vị trí trong TOÀN BỘ trang `items`
    // (tra qua `itemIndexById`, KHÔNG phải vị trí trong nhóm) để 2 nút "Lên"/
    // "Xuống" disable đúng đầu/cuối TRANG như hành vi cũ, không lệch khi
    // item nằm giữa 1 nhóm nhưng lại là đầu/cuối trang. `isLast` chỉ quyết
    // định có vẽ `borderBottom` hay không (đầu/cuối NHÓM khi gom, đầu/cuối
    // TRANG khi không gom).
    const renderItemRow = (item: PeriodicTaskChecklistItem, index: number, isLast: boolean) => {
        const isEditing = editingItemId === item.id;
        const isBusy =
            (updateMutation.isPending && updateMutation.variables?.itemId === item.id) ||
            (removeMutation.isPending && removeMutation.variables?.itemId === item.id) ||
            moveMutation.isPending;

        return (
            <div
                key={item.id}
                style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '10px 12px',
                    borderBottom: isLast ? 'none' : `1px solid ${themeBorder('#f0f0f0')}`,
                    opacity: isBusy ? 0.6 : 1,
                }}
            >
                <Checkbox
                    checked={item.isDone}
                    // C-TASK-13: khoá checkbox khi item đang lưu (trước đây chỉ mờ đi, vẫn bấm được -> gửi tick lặp).
                    disabled={!canEdit || isBusy}
                    onChange={() => handleToggleDone(item)}
                    style={{ marginTop: 3 }}
                />

                {isEditing ? (
                    <ChecklistTextArea
                        reserveCountSpace
                        autoFocus
                        autoSize={{ minRows: 1, maxRows: 8 }}
                        value={editingContent}
                        onChange={(e) => setEditingContent(e.target.value)}
                        onPressEnter={(e) => {
                            if (!e.shiftKey) {
                                e.preventDefault();
                                handleSaveEdit(item);
                            }
                        }}
                        style={{ flex: 1 }}
                    />
                ) : (
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <Text
                                style={{
                                    display: 'block',
                                    textDecoration: item.isDone ? 'line-through' : undefined,
                                    color: item.isDone ? themeText('rgba(0,0,0,0.45)') : undefined,
                                    cursor: canEdit ? 'pointer' : undefined,
                                }}
                                onClick={() => canEdit && startEdit(item)}
                            >
                                <LinkifiedText text={item.content} />
                            </Text>
                            <Text type="secondary" style={{ display: 'block', fontSize: 11, marginTop: 2 }}>
                                {formatChecklistTimestampLine(item)}
                            </Text>
                        </div>
                )}

                {canEdit && (
                    <Space size={4} style={{ marginTop: 1 }}>
                        {isEditing ? (
                            <>
                                <Button
                                    size="small"
                                    type="text"
                                    icon={<CheckOutlined />}
                                    loading={updateMutation.isPending && updateMutation.variables?.itemId === item.id}
                                    onClick={() => handleSaveEdit(item)}
                                />
                                <Button size="small" type="text" icon={<CloseOutlined />} onClick={cancelEdit} />
                            </>
                        ) : (
                            <>
                                <Button
                                    size="small"
                                    type="text"
                                    icon={<ArrowUpOutlined />}
                                    disabled={reorderDisabled || (itemPage === 1 && index === 0)}
                                    onClick={() => handleMove(item, 'up')}
                                />
                                <Button
                                    size="small"
                                    type="text"
                                    icon={<ArrowDownOutlined />}
                                    disabled={reorderDisabled || (itemPage === itemTotalPages && index === items.length - 1)}
                                    onClick={() => handleMove(item, 'down')}
                                />
                                <Popconfirm
                                    title="Xoá checklist item này?"
                                    onConfirm={() => handleRemove(item)}
                                    okText="Xoá"
                                    cancelText="Huỷ"
                                >
                                    <Button
                                        size="small"
                                        danger
                                        type="text"
                                        icon={<DeleteOutlined />}
                                        loading={removeMutation.isPending && removeMutation.variables?.itemId === item.id}
                                    />
                                </Popconfirm>
                            </>
                        )}
                    </Space>
                )}
            </div>
        );
    };

    return (
        <Modal
            title={`Checklist${task ? ` - "${task.title}"` : ''}`}
            open={open}
            onCancel={resetAndClose}
            footer={<Button onClick={resetAndClose}>Đóng</Button>}
            width={640}
        >
            {task && (
                <>
                    {totalCount > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                            <Progress percent={percent} style={{ flex: 1 }} />
                            <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                                {totalDoneCount}/{totalCount} hoàn thành
                            </Text>
                        </div>
                    )}

                    {itemsTotal > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8, flexWrap: 'wrap' }}>
                            <Space size={8}>
                                <Text type="secondary" style={{ fontSize: 12 }}>Sắp xếp:</Text>
                                <Select<ChecklistSortMode>
                                    size="small"
                                    value={sortMode}
                                    style={{ width: 150 }}
                                    onChange={(v) => {
                                        setSortMode(v);
                                        setItemPage(1);
                                    }}
                                    options={[
                                        { value: 'position', label: 'Thứ tự tay' },
                                        { value: 'newest', label: 'Mới nhất' },
                                        { value: 'oldest', label: 'Cũ nhất' },
                                    ]}
                                />
                            </Space>
                            <Space size={6}>
                                <Switch
                                    size="small"
                                    checked={hideDone}
                                    onChange={(v) => {
                                        setHideDone(v);
                                        setItemPage(1);
                                    }}
                                />
                                <Text style={{ fontSize: 12 }}>Ẩn đã hoàn thành</Text>
                                {reorderDisabled && canEdit && (
                                    <Tooltip title='Nút Lên/Xuống chỉ dùng được khi sắp xếp "Thứ tự tay" và không ẩn item hoàn thành'>
                                        <Text type="secondary" style={{ fontSize: 12, cursor: 'help' }}>ⓘ</Text>
                                    </Tooltip>
                                )}
                            </Space>
                        </div>
                    )}

                    <Spin spinning={itemsLoading || (itemsFetching && !itemsData)}>
                        {itemsTotal === 0 ? (
                            <Empty description="Chưa có checklist item nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                        ) : itemsFilteredTotal === 0 ? (
                            <Empty description="Tất cả checklist item đã hoàn thành (đang ẩn)" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                        ) : shouldGroupByCreator ? (
                            <Collapse
                                key={itemPage}
                                size="small"
                                defaultActiveKey={orderedCreatorGroups.map(([k]) => k)}
                                items={orderedCreatorGroups.map(([creatorKey, groupItems]) => {
                                    const creatorId = creatorKey === 'unknown' ? null : Number(creatorKey);
                                    const creatorName =
                                        creatorId != null
                                            ? userNameById.get(creatorId) ?? `User #${creatorId}`
                                            : 'Không xác định';
                                    const doneInGroup = groupItems.filter((i) => i.isDone).length;
                                    return {
                                        key: creatorKey,
                                        label: (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <UserMiniCard
                                                    name={creatorName}
                                                    hideRoleTag
                                                    nameFontSize={11}
                                                    borderRadius={6}
                                                    avatarShape="square"
                                                    getRoleColor={getRoleColor}
                                                    getRoleName={() => ''}
                                                />
                                                {(() => {
                                                    const r = creatorRoleInTask(creatorId, task);
                                                    const role = r ? CREATOR_ROLE_TAG[r] : null;
                                                    return role ? (
                                                        <Tag color={role.color} style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>
                                                            {role.label}
                                                        </Tag>
                                                    ) : null;
                                                })()}
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    Tạo {groupItems.length} mục · {doneInGroup}/{groupItems.length} hoàn thành
                                                </Text>
                                            </div>
                                        ),
                                        children: (
                                            <div style={{ border: `1px solid ${themeBorder('#f0f0f0')}`, borderRadius: 8, overflow: 'hidden' }}>
                                                {groupItems.map((item, idxInGroup) =>
                                                    renderItemRow(
                                                        item,
                                                        itemIndexById.get(item.id) ?? 0,
                                                        idxInGroup === groupItems.length - 1,
                                                    ),
                                                )}
                                            </div>
                                        ),
                                    };
                                })}
                                />
                            ) : (
                                <div style={{ border: `1px solid ${themeBorder('#f0f0f0')}`, borderRadius: 8, overflow: 'hidden' }}>
                                    {items.map((item, index) => renderItemRow(item, index, index === items.length - 1))}
                            </div>
                        )}
                    </Spin>

                    {itemsFilteredTotal > CHECKLIST_PAGE_SIZE && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                            <Pagination
                                size="small"
                                current={itemPage}
                                pageSize={CHECKLIST_PAGE_SIZE}
                                total={itemsFilteredTotal}
                                showSizeChanger={false}
                                onChange={setItemPage}
                            />
                        </div>
                    )}

                    {canEdit && (
                        <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                            <ChecklistTextArea
                                placeholder="Thêm checklist item mới..."
                                autoSize={{ minRows: 1, maxRows: 8 }}
                                        value={newContent}
                                onChange={(e) => setNewContent(e.target.value)}
                                onPressEnter={(e) => {
                                    if (!e.shiftKey) {
                                        e.preventDefault();
                                        handleAdd();
                                    }
                                }}
                                style={{ flex: 1 }}
                            />
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                disabled={!newContent.trim()}
                                loading={addMutation.isPending}
                                onClick={handleAdd}
                            >
                                Thêm
                            </Button>
                        </div>
                    )}

                    {!canEdit && (
                        <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                            {lockBlocksEdit && hasEditPermission
                                ? 'Công việc đang bị khoá - cần quyền "Sửa khi đang khoá" để sửa Checklist.'
                                : 'Bạn chỉ có quyền xem - cần quyền "Sửa Công việc định kỳ" để thêm/sửa/xoá Checklist.'}
                        </Text>
                    )}

                    <Divider style={{ margin: '20px 0 12px' }} />

                    <div style={{ marginBottom: 8 }}>
                        <Text strong>Task con liên kết ({childrenTotal}):</Text>
                        <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                            Tự động tick khi Task con chuyển sang trạng thái hoàn thành - CHỈ hiển thị, không
                            sửa/xoá được ở đây.
                        </Text>
                    </div>
                    <SimpleList
                        loading={childrenLoading}
                        size="small"
                        bordered
                        dataSource={linkedChildren}
                        rowKey={(c) => c.childTaskId}
                        emptyText="Chưa liên kết Task con nào"
                        renderMeta={(c) => ({
                            avatar: <Checkbox checked={c.isDone} disabled />,
                            title: (
                                <Text
                                    style={{
                                        textDecoration: c.isDone ? 'line-through' : undefined,
                                        color: c.isDone ? themeText('rgba(0,0,0,0.45)') : undefined,
                                    }}
                                >
                                    {c.title}
                                </Text>
                            ),
                            description: (
                                <Space size={4} wrap>
                                    <PeriodTypeTag type={c.periodType} />
                                    <Tag color={c.status.color}>{c.status.name}</Tag>
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        {dayjs(c.periodStartDate).format('DD/MM/YYYY')}
                                        {c.periodStartDate !== c.periodEndDate &&
                                            ` → ${dayjs(c.periodEndDate).format('DD/MM/YYYY')}`}
                                    </Text>
                                </Space>
                            ),
                        })}
                    />
                    {childrenTotal > CHECKLIST_PAGE_SIZE && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                            <Pagination
                                size="small"
                                current={childPage}
                                pageSize={CHECKLIST_PAGE_SIZE}
                                total={childrenTotal}
                                showSizeChanger={false}
                                onChange={setChildPage}
                            />
                        </div>
                    )}
                </>
            )}
        </Modal>
    );
}