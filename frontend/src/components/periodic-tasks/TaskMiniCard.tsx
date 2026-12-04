'use client';

import { Card, Progress, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { ExclamationCircleOutlined, FlagFilled, LockOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { TaskAssignees } from './TaskAssignees';
import { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { DEFAULT_ENTITY_COLOR, darkenColor, getTaskCardBackground, lightenColor, resolveEntityColor } from '@/lib/utils/entityColor';
import { useUsersList } from '@/lib/hooks/useUsers';
import { TaskTitlePill, TaskChainBadge } from './TaskTitlePill';
import { TaskChainInfo } from '@/lib/utils/taskLinkChains';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { PeriodTypeTag } from './PeriodTypeTag';
import { getChecklistProgress, getChecklistTone } from '@/lib/utils/checklistProgress';
import { getOverdueDays, isManualOverdueActive, isTaskOverdue } from '@/lib/utils/periodicTaskOverdue';
import { themeBg, themeText } from '@/lib/user-settings/themed-colors';

const TONE_COLOR = { red: '#ff4d4f', gold: '#faad14', green: '#52c41a' } as const;

/**
 * Mật độ hiển thị (Kanban, 2026-09-28):
 *  - 'full'    : đầy đủ (mặc định - Agenda/Table/Kanban Task chưa xong nhiều).
 *  - 'compact' : ẩn Mô tả/Ghi chú, giữ tiêu đề + thẻ + ngày + phụ trách + thao tác.
 *  - 'mini'    : 1-2 dòng (tiêu đề + tiến độ checklist + ngày), không có thao tác.
 */
export type TaskCardDensity = 'full' | 'compact' | 'mini';

const { Text } = Typography;

/**
 * TaskMiniCard - card thu gọn 1 `PeriodicTask`, mirror ĐÚNG nội dung 3 cột
 * "Công việc"/"Kỳ hạn"/"Trạng thái"/"Phụ trách chính"/"Phòng ban" ở Table gốc
 * (`cong-viec-dinh-ky/page.tsx`), gộp lại thành 1 khối để dùng ở Agenda (Phase
 * 8, View 1) và Kanban (Phase 8, View 2) - view nào cần thêm phần riêng
 * (Popconfirm kéo-thả, nút Thao tác...) tự bọc thêm bên ngoài qua `extra`/
 * `footer`, KHÔNG sửa trực tiếp file này để tránh lệch UI giữa 2 view.
 */
export interface TaskMiniCardProps {
    task: PeriodicTask;
    /** Nội dung thêm ở góc phải tiêu đề card (vd: handle kéo-thả ở Kanban). */
    extra?: React.ReactNode;
    /** Nội dung thêm bên dưới cùng card (vd: `TaskActionsBar`). */
    footer?: React.ReactNode;
    size?: 'small' | 'default';
    style?: React.CSSProperties;
    /** Kanban card cần chặn onClick lan ra khi đang kéo - cho phép view cha
     * tự bọc thêm listener/style qua đây thay vì phải fork component. */
    onClick?: () => void;
    className?: string;
    /** Phase 8 - thông tin chuỗi liên kết của CHÍNH `task` này (nếu có),
     * `undefined` = Task không thuộc chuỗi nào -> KHÔNG hiện badge. */
    chainInfo?: TaskChainInfo;
    /** Tra tiêu đề/ngày của từng thành viên trong chuỗi (mirror
     * `TaskChainBadgeProps.resolveTask`) - bắt buộc truyền cùng `chainInfo`. */
    resolveChainTask?: (taskId: number) => Pick<PeriodicTask, 'title' | 'periodStartDate'> | undefined;
    /** Mật độ hiển thị, mặc định 'full' (giữ nguyên hành vi cũ ở mọi nơi khác). */
    density?: TaskCardDensity;
    /** Hiện thanh tiến độ checklist (chỉ khi Task có checklist). */
    showProgress?: boolean;
    /** Đánh cờ ĐỎ mọi Task quá hạn (qua hạn kỳ + chưa in_review/done), kể cả khi chưa ai
     * "Đánh dấu quá hạn" thủ công. Mặc định false = giữ nguyên hành vi cũ (chỉ Tag khi có dấu thủ công). */
    flagOverdue?: boolean;
}

/** Prop riêng của bản trình bày thuần (`TaskMiniCardView`): dữ liệu mà bản thật tự tra bằng hook. */
export interface TaskMiniCardViewProps extends TaskMiniCardProps {
    /** Tên người khoá cho Tooltip "Đã khoá" (bản thật tra qua `useUsersList()`). */
    lockedByName?: string;
    /** Thay phần Phụ trách (bản thật = `TaskAssignees`; mẫu minh hoạ truyền `TaskAssigneesView`). */
    assigneesSlot?: React.ReactNode;
}

/**
 * Bản thật: tự tra tên người khoá bằng hook rồi giao cho `TaskMiniCardView`. Hành vi y hệt trước khi tách.
 */
export function TaskMiniCard(props: TaskMiniCardProps) {
    const { users } = useUsersList();
    // `lockedById` KHÔNG kèm object quan hệ từ BE (xem JSDoc `PeriodicTask.lockedById` ở periodic-tasks.api.ts) - tự tra tên
    // qua `useUsersList()`, mirror ĐÚNG `userNameById` ở page gốc.
    const lockedByName = props.task.lockedById
        ? (users as Array<{ id: number; name: string }>).find((u) => u.id === props.task.lockedById)?.name
        : undefined;
    return <TaskMiniCardView {...props} lockedByName={lockedByName} />;
}

/**
 * Bản TRÌNH BÀY THUẦN (không gọi hook/API) - dùng chung cho `TaskMiniCard` (trang thật) và mẫu minh hoạ trong Hướng dẫn
 * (`lib/guides/demos/periodic-tasks.demos.tsx`) để mẫu không lệch (drift) so với giao diện thật.
 */
export function TaskMiniCardView({
    task,
    extra,
    footer,
    size = 'small',
    style,
    onClick,
    className,
    chainInfo,
    resolveChainTask,
    density = 'full',
    showProgress = false,
    flagOverdue = false,
    lockedByName,
    assigneesSlot,
}: TaskMiniCardViewProps) {
    const autoOverdue = flagOverdue && isTaskOverdue(task);
    const overdueDays = autoOverdue || isManualOverdueActive(task) ? getOverdueDays(task) : 0;
    const isMini = density === 'mini';
    const isCompact = density === 'compact';
    const checklist = getChecklistProgress(task);
    const checklistPercent = checklist ? Math.round((checklist.done / checklist.total) * 100) : 0;
    const checklistColor = checklist ? TONE_COLOR[getChecklistTone(checklist)] : undefined;
    // BUG THẬT (2026-09-16, chữ tràn ra ngoài Card ở Kanban - xem ảnh chủ dự
    // án gửi): `Space` cũ bọc khối tiêu đề/ghi chú KHÔNG co được (flex item
    // mặc định `min-width: auto`), khiến div con cứ nới rộng theo chữ dài
    // thay vì co lại theo bề rộng Card 300px rồi mới wrap/ellipsis bên trong.
    // Đổi sang flex row tự viết tay: cột nội dung có `flex: 1, minWidth: 0`
    // (bắt buộc để flex item CHO PHÉP co nhỏ hơn nội dung của nó - đây là chỗ
    // hay bị quên nhất khi debug tràn chữ trong flexbox), cột `extra` giữ
    // nguyên kích thước (`flexShrink: 0`).
    const hasNote = !!task.note && !isCompact && !isMini;
    const hasDescription = !!task.description && !isCompact && !isMini;

    // BUG THẬT #2 (2026-09-16, chủ dự án gửi ảnh 2 - vẫn tràn chữ dù đã fix
    // #1 ở trên, xảy ra khi Ghi chú/Mô tả là 1 "từ" dài liền không có
    // khoảng trắng để trình duyệt tự ngắt dòng, vd test data toàn "aaaa..."):
    // `Typography.Text ellipsis` của AntD tự set `display: inline-block` nội
    // bộ cho span - với `width: auto`, `inline-block` tính kích thước theo
    // kiểu "shrink-to-fit" (co theo NỘI DUNG, không theo bề rộng cha), nên 1
    // từ dài không chỗ ngắt cứ đẩy span rộng ra vô hạn, `overflow: hidden`
    // hoàn toàn không kịp cắt vì span đã tự nới rộng trước khi bị cắt. Bắt
    // buộc thêm `maxWidth: '100%'` (khác hẳn `width: '100%'` - `maxWidth`
    // mới thật sự GIỚI HẠN trần cho kiểu tính "shrink-to-fit", `width: 100%`
    // không có tác dụng với `inline-block` auto-sizing) thì `overflow:hidden`
    // + `textOverflow:ellipsis` mới có cửa để cắt chữ hiện "...".
    //
    // BUG THẬT #3 (2026-09-16, chủ dự án gửi ảnh 3 - Tooltip nổi LỆCH hẳn
    // khỏi vị trí con trỏ chuột đang hover): dùng `display: 'block'` khiến
    // span chiếm ĐỦ 100% bề rộng div cha (block auto-width = lấp đầy khung
    // cha) dù chữ hiển thị (đã bị ellipsis cắt) chỉ chiếm 1 phần nhỏ bên
    // trái - AntD `Tooltip` định vị theo TOÀN BỘ khung của phần tử trigger
    // (span rộng cả khung, phần lớn là khoảng trống vô hình bên phải), nên
    // Tooltip luôn canh giữa theo khung ĐÓ chứ không theo chữ thật đang thấy,
    // trông như "trôi" sang phải. Đổi `display: 'block'` -> `'inline-block'`
    // (giữ nguyên `maxWidth: '100%'` để không tái phát bug #2) - giờ span co
    // đúng theo ĐỘ RỘNG CHỮ THẬT (bị cắt), Tooltip bám sát đúng vị trí hover.
    const ellipsisTextStyle: React.CSSProperties = {
        fontSize: 12,
        display: 'inline-block',
        maxWidth: '100%',
        verticalAlign: 'top',
    };

    // MỚI (2026-09-25, chủ dự án phản hồi "màu/nút bấm/element trong Card
    // đang rời rạc với BG" - đã research cách Trello xử lý màu Task/Card):
    // Trello KHÔNG tô nguyên khối Card 1 màu bão hoà rồi để mọi thứ tự xoay
    // xở - Label (tương đương `task.color` ở đây) LUÔN là 1 dải màu THUẦN
    // (không pha loãng/làm tối) đặt Ở NGOÀI RÌA card (dải nhỏ phía trên tên
    // card), còn phần thân Card + toàn bộ badge/icon (ngày hết hạn, checklist,
    // avatar) giữ nền TRUNG TÍNH (trắng/xám nhạt) không ăn theo màu Label -
    // đây là lý do UI Trello dù mỗi Card 1 màu khác nhau vẫn không bao giờ
    // "chỏi" nhau: chỉ CÓ 1 điểm neo màu rõ, mọi thứ còn lại trung tính.
    // Áp dụng: thêm dải viền trái 4px dùng ĐÚNG `task.color` gốc (không pha
    // loãng/làm tối, giữ nguyên độ bão hoà) làm điểm neo màu DUY NHẤT thật rõ
    // - border 3 cạnh còn lại làm NHẠT hơn trước (0.35 thay 0.4, do giờ nền
    // Card đã có màu chứ không còn trắng thuần, viền không cần gắt bằng lúc
    // trước mới nổi được) để không tạo 1 vòng viền đậm bao quanh cạnh tranh
    // với dải neo bên trái.
    const resolvedTaskColor = resolveEntityColor(task.color);
    const borderColor = darkenColor(resolvedTaskColor, 0.35);
    // MỚI (2026-09-25, yêu cầu chủ dự án - lượt 2 sau khi xem ảnh Kanban thật):
    // BG từng Task Card dùng `getTaskCardBackground(task.color)` - sáng hơn màu
    // gốc 90% (không phải 50% như lượt đầu, ảnh chụp cho thấy 50% còn đậm, đè
    // chữ đen trong Card), riêng màu quá đậm/gần Đen thì hàm này tự ép về xám
    // trung tính gần trắng thay vì tiếp tục trộn theo tỉ lệ (xem JSDoc hàm).
    const bgColor = themeBg(getTaskCardBackground(task.color)); // Tối: giữ sắc nhẹ trên nền tối (themed-colors)

    const cardStyle: React.CSSProperties = {
        marginBottom: isMini ? 6 : isCompact ? 10 : 14,
        border: `1px solid ${borderColor}`,
        // Đặt SAU `border` trong object để override riêng cạnh trái (React set
        // style theo thứ tự key trong object - key sau ghi đè key trước cho
        // cùng 1 thuộc tính CSS cuối cùng, ở đây là cạnh trái của border).
        borderLeft: `4px solid ${resolvedTaskColor}`,
        borderRadius: 10,
        boxShadow: autoOverdue ? '0 0 0 1px #ff4d4f, 0 1px 3px rgba(255, 77, 79, 0.25)' : '0 1px 3px rgba(16, 24, 40, 0.06)',
        backgroundColor: bgColor,
        ...style,
    };

    if (isMini) {
        return (
            <Card size={size} style={cardStyle} onClick={onClick} className={className} styles={{ body: { padding: '6px 10px' } }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <TaskTitlePill title={task.title} color={task.color} />
                    </div>
                    {extra && <div style={{ flexShrink: 0 }}>{extra}</div>}
                </div>
                <div style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {(autoOverdue || isManualOverdueActive(task)) && (
                        <Tooltip title={`Hạn kỳ: ${dayjs(task.periodEndDate).format('DD/MM/YYYY')}${overdueDays > 0 ? ` - đã quá hạn ${overdueDays} ngày, chưa hoàn thành` : ''}`}>
                            <Tag color="error" icon={<FlagFilled />} style={{ marginInlineEnd: 0 }}>
                                {overdueDays > 0 ? `Quá hạn ${overdueDays} ngày` : 'Quá hạn'}
                            </Tag>
                        </Tooltip>
                    )}
                    {checklist && <Tag color="success" style={{ marginInlineEnd: 0 }}>✓ {checklist.done}/{checklist.total}</Tag>}
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        {dayjs(task.periodStartDate).format('DD/MM/YYYY')}
                        {task.periodStartDate !== task.periodEndDate && ` → ${dayjs(task.periodEndDate).format('DD/MM/YYYY')}`}
                    </Text>
                </div>
            </Card>
        );
    }

    return (
        <Card size={size} style={cardStyle} onClick={onClick} className={className}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 4 }}>
                        <TaskTitlePill title={task.title} color={task.color} />
                        {chainInfo && resolveChainTask && (
                            <TaskChainBadge chain={chainInfo} currentTaskId={task.id} resolveTask={resolveChainTask} />
                        )}
                    </div>
                    {/* Trước đây CHỈ hiện `task.note`, thiếu hẳn `task.description`,
                        và chỉ hiện 1 trong 2 (bug chủ dự án báo 2026-09-16) - giờ
                        hiện RIÊNG từng dòng cho Mô tả và Ghi chú (không ưu tiên/ẩn
                        cái nào), mỗi dòng 1 Tooltip RIÊNG y hệt hành vi hover cũ
                        (hover đúng dòng nào hiện đúng nội dung đầy đủ dòng đó,
                        không gộp chung 1 Tooltip to dễ hiểu lầm là của Task khác
                        khi dòng bị cắt/tràn). Dùng NHÃN CHỮ "Mô tả:"/"Ghi chú:"
                        (không dùng Emoji - phản hồi chủ dự án 2026-09-16: Emoji
                        khó hiểu, hiện thành ô vuông/icon lạ tuỳ font hệ điều
                        hành) ở CẢ dòng xem trước lẫn trong Tooltip.

                        MỚI (2026-09-16, yêu cầu chủ dự án qua ảnh chụp "Xem theo
                        Ngày"): tách riêng nhãn "Mô tả:"/"Ghi chú:" ra `<span>` đậm
                        (fontWeight 600) + to hơn nội dung 1px (13 so với 12) để dễ
                        phân biệt nhãn với nội dung khi lướt nhanh - áp dụng ở CẢ
                        dòng xem trước lẫn Tooltip. Nhãn "Ghi chú:" ép
                        `fontStyle: 'normal'` vì `<Text italic>` cha làm nghiêng cả
                        chữ - nhãn đậm nghiêng cùng lúc khó đọc hơn không nghiêng. */}
                    {hasDescription && (
                        <div style={{ minWidth: 0 }}>
                            <Tooltip
                                title={
                                    <div style={{ maxWidth: 280, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                        <span style={{ fontWeight: 600, fontSize: 13 }}>Mô tả:</span> <LinkifiedText text={task.description ?? ''} linkColor="#69b1ff" />
                                    </div>
                                }
                            >
                                <Text type="secondary" style={ellipsisTextStyle} ellipsis>
                                    <span style={{ fontWeight: 600, fontSize: 13, color: themeText('rgba(0,0,0,0.75)') }}>Mô tả:</span>{' '}
                                    <LinkifiedText text={task.description ?? ''} />
                                </Text>
                            </Tooltip>
                        </div>
                    )}
                    {hasNote && (
                        <div style={{ minWidth: 0 }}>
                            <Tooltip
                                title={
                                    <div style={{ maxWidth: 280, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                        <span style={{ fontWeight: 600, fontSize: 13 }}>Ghi chú:</span> <LinkifiedText text={task.note ?? ''} linkColor="#69b1ff" />
                                    </div>
                                }
                            >
                                <Text type="secondary" italic style={ellipsisTextStyle} ellipsis>
                                    <span style={{ fontWeight: 600, fontSize: 13, color: themeText('rgba(0,0,0,0.75)'), fontStyle: 'normal' }}>
                                        Ghi chú:
                                    </span>{' '}
                                    <LinkifiedText text={task.note ?? ''} />
                                </Text>
                            </Tooltip>
                        </div>
                    )}
                </div>
                {extra && <div style={{ flexShrink: 0 }}>{extra}</div>}
            </div>

            <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                <PeriodTypeTag type={task.periodType} />
                <Tag color={task.status?.color ?? DEFAULT_ENTITY_COLOR}>{task.status?.name ?? '—'}</Tag>
                {task.department && (
                    <Tag color={resolveEntityColor(task.department.color)}>{task.department.name}</Tag>
                )}
                {(autoOverdue || isManualOverdueActive(task)) && (
                    <Tooltip
                        title={
                            <>
                                <div>Hạn kỳ: {dayjs(task.periodEndDate).format('DD/MM/YYYY')}</div>
                                {overdueDays > 0 && <div>Đã quá hạn {overdueDays} ngày, chưa hoàn thành</div>}
                                {isManualOverdueActive(task) && (
                                    <div>
                                        Đánh dấu quá hạn thủ công
                                        {task.overdueMarkedAt && ` lúc ${dayjs(task.overdueMarkedAt).format('HH:mm DD/MM/YYYY')}`}
                                    </div>
                                )}
                            </>
                        }
                    >
                        <Tag color="error" icon={autoOverdue || overdueDays > 0 ? <FlagFilled /> : <ExclamationCircleOutlined />}>
                            {overdueDays > 0 ? `Quá hạn ${overdueDays} ngày` : 'Quá hạn'}
                        </Tag>
                    </Tooltip>
                )}
                {task.isLocked && (
                    <Tooltip
                        title={
                            <>
                                <div>Khoá bởi: {lockedByName ?? (task.lockedById == null ? 'Hệ thống (tự động)' : '—')}</div>
                                {task.lockedAt && <div>Lúc: {dayjs(task.lockedAt).format('HH:mm DD/MM/YYYY')}</div>}
                                {task.lockNote && <div>Ghi chú: {task.lockNote}</div>}
                            </>
                        }
                    >
                        <Tag color="red" icon={<LockOutlined />}>
                            Đã khoá
                        </Tag>
                    </Tooltip>
                )}
            </div>

            <div style={{ marginTop: 6 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {dayjs(task.periodStartDate).format('DD/MM/YYYY')}
                    {task.periodStartDate !== task.periodEndDate &&
                        ` → ${dayjs(task.periodEndDate).format('DD/MM/YYYY')}`}
                </Text>
            </div>
            {showProgress && checklist && (
                <Tooltip title={`Checklist ${checklist.done}/${checklist.total} (${checklistPercent}%)`}>
                    <div style={{ marginTop: 4 }}>
                        <Progress percent={checklistPercent} size="small" strokeColor={checklistColor} format={() => `${checklist.done}/${checklist.total}`} />
                    </div>
                </Tooltip>
            )}
            <div style={{ marginTop: 6 }}>
                {assigneesSlot ?? <TaskAssignees task={task} />}
            </div>

            {/* MỚI (2026-09-25, research Trello - xem comment `cardStyle` ở
                trên): mọi nút bấm/Select thao tác (Liên kết/Checklist/Sửa/
                Khoá/Xoá ở `TaskActionsBar`, Select "Đổi trạng thái nhanh" +
                checklist inline ở `UserTasksPanel`) đi qua `footer` prop, gộp
                CHUNG 1 điểm bọc DUY NHẤT ở đây - đúng tinh thần "sửa 1 chỗ",
                không phải sửa riêng từng nơi gọi `TaskMiniCard`. Bọc 1 lớp
                nền trắng bán trong suốt (KHÔNG trắng tuyệt đối - vẫn thấy lờ
                mờ màu Card bên dưới, không bị "cắt rời" khỏi Card) làm 1 "khay"
                trung tính riêng cho khu thao tác, mirror ĐÚNG cách Trello giữ
                icon/badge (ngày hết hạn, checklist, avatar) luôn trung tính
                bất kể màu cover Card - chỉ dải màu neo bên trái mới giữ màu
                thật, còn khu vực dày đặc nút bấm/control thì KHÔNG. */}
            {footer && (
                <div
                    style={{
                        marginTop: 10,
                        background: 'color-mix(in srgb, var(--az-c-bg-container, #fff) 60%, transparent)',
                        border: `1px solid ${lightenColor(resolvedTaskColor, 0.85)}`,
                        borderRadius: 8,
                        padding: 8,
                    }}
                >
                    {footer}
                </div>
            )}
        </Card>
    );
}