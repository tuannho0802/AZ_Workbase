'use client';

import { Tooltip, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LinkOutlined } from '@ant-design/icons';
import { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { TaskChainInfo } from '@/lib/utils/taskLinkChains';
import dayjs from 'dayjs';
import { PERIOD_TYPE_LABELS } from '@/lib/api/periodic-tasks.api';
import { getChainRunFlags } from '@/lib/utils/taskLinkChains';

export interface TaskTitlePillProps {
    title: string;
    /** `task.color` (hex) - "màu được chọn" của chính Task (xem JSDoc field
     * ở `periodic-tasks.api.ts`: "CHỈ dùng hiển thị UI (Card/Kanban/
     * Calendar...)") - gộp thẳng vào tên thay vì tách riêng 1 chấm tròn như
     * trước, style Pill nhưng bo góc NHẸ (không tròn hẳn như viên thuốc) -
     * đúng yêu cầu chủ dự án 2026-09-15. */
    color?: string | null;
    style?: React.CSSProperties;
    /** Giới hạn số ký tự hiển thị - vượt quá sẽ cắt và thêm "…", kèm Tooltip
     * hiện đầy đủ tiêu đề khi hover. Chỉ dùng ở nơi cần TRIM cứng (vd Tab
     * "Bảng" - cột "Công việc" rộng cố định 260px, tiêu đề rất dài từng đẩy
     * hàng cao bất thường do `whiteSpace: 'normal'` tự xuống dòng không giới
     * hạn). Không truyền = giữ hành vi cũ (wrap tự do, không cắt) - dùng cho
     * TaskMiniCard (Agenda/Kanban/Calendar) nơi Card đã tự co giãn theo nội
     * dung, không cần trim. */
    maxLength?: number;
}

/** TaskTitlePill - dùng CHUNG cho Table/TaskMiniCard (Agenda/Kanban)/Calendar
 * (Phase 8) để tên Task hiển thị ĐỒNG NHẤT 1 kiểu Pill màu ở mọi View, thay
 * cho cách cũ mỗi nơi 1 kiểu (chấm tròn ở Table/Card, Tag riêng ở Calendar). */
export function TaskTitlePill({ title, color, style, maxLength }: TaskTitlePillProps) {
    const isTruncated = typeof maxLength === 'number' && title.length > maxLength;
    const displayTitle = isTruncated ? `${title.slice(0, maxLength)}…` : title;

    const tag = (
        <Tag
            color={resolveEntityColor(color)}
            style={{
                fontWeight: 500,
                borderRadius: 4, // "không tròn lắm" - bo nhẹ, không phải hình viên thuốc (pill tròn hẳn)
                margin: 0,
                whiteSpace: 'normal',
                lineHeight: 1.4,
                padding: '2px 8px',
                // BUG THẬT (2026-09-16, chữ tràn ra ngoài Card ở Kanban): `Tag`
                // mặc định là `inline-block`, không tự co theo bề rộng cha dù
                // đã có `whiteSpace: normal` - khi tiêu đề dài, Tag cứ nới rộng
                // theo chữ thay vì XUỐNG DÒNG, tràn khỏi mép Card 300px. Bắt
                // buộc `maxWidth: 100%` + `boxSizing: border-box` để Tag tự
                // giới hạn theo cha rồi mới wrap chữ bên trong đúng như kỳ vọng.
                maxWidth: '100%',
                boxSizing: 'border-box',
                ...style,
            }}
        >
            {displayTitle}
        </Tag>
    );

    if (!isTruncated) return tag;

    return (
        <Tooltip title={<div style={{ maxWidth: 280, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{title}</div>}>
            {tag}
        </Tooltip>
    );
}

/** Thành viên chuỗi đã tra được: tiêu đề/ngày + (nếu có) Phụ trách chính/phụ. */
export type ChainTaskRef = Pick<PeriodicTask, 'title' | 'periodStartDate'> & Partial<Pick<PeriodicTask, 'primaryAssignee' | 'secondaryAssignees' | 'periodType'>>;

/** "Chính: A · Phụ: B, C" - chữ thuần cho Tooltip nền tối (Chuỗi liên kết ở mọi view). Trả null khi chưa biết người phụ trách. */
export function ChainAssigneeText({ task }: { task: Partial<Pick<PeriodicTask, 'primaryAssignee' | 'secondaryAssignees'>> }) {
    const primary = task.primaryAssignee?.name;
    const secondary = task.secondaryAssignees ?? [];
    if (!primary && secondary.length === 0) return null;
    return (
        <span style={{ opacity: 0.8 }}>
            {' · '}Chính: {primary ?? '—'}
            {secondary.length > 0 && <> · Phụ: {secondary.map((u) => u.name).join(', ')}</>}
        </span>
    );
}

export interface TaskChainBadgeProps {
    chain: TaskChainInfo;
    /** ID của chính Task đang hiển thị badge này - dùng để loại trừ khỏi
     * danh sách "liên kết với" trong Tooltip (không cần tự liệt kê chính nó). */
    currentTaskId: number;
    /** Tra tiêu đề/ngày hiển thị cho từng `memberId` trong chuỗi - CHỈ có dữ
     * liệu cho thành viên đang nằm trong `tasks` đã tải của View hiện tại
     * (thành viên khác trang/khác bộ lọc sẽ hiện "Task #id" trơn, KHÔNG ẩn
     * hẳn khỏi danh sách vì vẫn muốn người dùng biết chuỗi có bao nhiêu Task). */
    resolveTask: (taskId: number) => ChainTaskRef | undefined;
}

/** TaskChainBadge - chấm nhỏ + icon 🔗, hover hiện Tooltip liệt kê CẢ chuỗi
 * (Phase 8) - dùng cho những nơi không tiện vẽ đường nối liên tục (Calendar,
 * hoặc khi các thành viên KHÔNG nằm cùng 1 khối hiển thị liền kề - vd khác
 * ngày ở Agenda, khác cột Trạng thái ở Kanban). */
/** Danh sách thành viên chuỗi dạng CÂY CHA/CON - DÙNG CHUNG cho Tooltip của TaskChainBadge và Calendar.
 * - Thụt lề + đường kẻ nối theo cấp thật (tái dùng `getChainRunFlags` - cùng thuật toán với Bảng/Agenda nên đồng nhất).
 * - Nhãn quan hệ TÍNH THEO Task đang xem: Cha / Tổ tiên (cha gián tiếp) / Con / Cháu (con gián tiếp) / Đang xem.
 * - Chuỗi dài (20+ Task): rộng cố định, cuộn NỘI BỘ, Task đang xem được tô nền và tự cuộn vào giữa.
 * - Không có `chain.edges` (chuỗi dựng tay) -> rơi về danh sách phẳng, không đường kẻ. */
const CHAIN_STEP = 14; // bước thụt lề mỗi cấp
const CHAIN_TRUNK = 6; // vị trí trục dọc so với mép trái của cấp đó
const CHAIN_LINE = 'rgba(255,255,255,0.45)';
const REL_STYLE: Record<'self' | 'parent' | 'ancestor' | 'child' | 'descendant', { label: string; bg: string; fg: string }> = {
    self: { label: 'Đang xem', bg: '#1677ff', fg: '#fff' },
    parent: { label: 'Cha', bg: 'rgba(250,173,20,0.28)', fg: '#ffd666' },
    ancestor: { label: 'Tổ tiên', bg: 'rgba(250,173,20,0.16)', fg: '#ffd666' },
    child: { label: 'Con', bg: 'rgba(82,196,26,0.28)', fg: '#95de64' },
    descendant: { label: 'Cháu', bg: 'rgba(82,196,26,0.16)', fg: '#95de64' },
};

export function ChainMembersList({ chain, currentTaskId, resolveTask }: Pick<TaskChainBadgeProps, 'chain' | 'currentTaskId' | 'resolveTask'>) {
    const clamp2: React.CSSProperties = { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' };
    const edges = chain.edges ?? [];
    const hasTree = edges.length > 0;

    // Quan hệ với Task đang xem + cờ vẽ cây.
    const parentsOf = new Map<number, number[]>();
    const childrenOf = new Map<number, number[]>();
    for (const e of edges) {
        parentsOf.set(e.childTaskId, [...(parentsOf.get(e.childTaskId) ?? []), e.parentTaskId]);
        childrenOf.set(e.parentTaskId, [...(childrenOf.get(e.parentTaskId) ?? []), e.childTaskId]);
    }
    const walk = (start: number, next: Map<number, number[]>) => {
        const seen = new Set<number>();
        const stack = [...(next.get(start) ?? [])];
        while (stack.length) {
            const id = stack.pop() as number;
            if (seen.has(id)) continue;
            seen.add(id);
            stack.push(...(next.get(id) ?? []));
        }
        return seen;
    };
    const ancestors = walk(currentTaskId, parentsOf);
    const descendants = walk(currentTaskId, childrenOf);
    const directParents = new Set(parentsOf.get(currentTaskId) ?? []);
    const directChildren = new Set(childrenOf.get(currentTaskId) ?? []);
    const relationOf = (id: number): keyof typeof REL_STYLE | null => {
        if (id === currentTaskId) return 'self';
        if (directParents.has(id)) return 'parent';
        if (ancestors.has(id)) return 'ancestor';
        if (directChildren.has(id)) return 'child';
        if (descendants.has(id)) return 'descendant';
        return null;
    };
    const flags = hasTree
        ? getChainRunFlags(
              chain.memberIds.map((id) => ({ id }) as PeriodicTask),
              new Map(chain.memberIds.map((id) => [id, chain])),
              edges,
          )
        : new Map();

    return (
        <div style={{ width: 'min(340px, 70vw)' }}>
            <div style={{ fontWeight: 500 }}>Chuỗi liên kết ({chain.memberIds.length} Công việc)</div>
            {hasTree && (
                <div style={{ fontSize: 11, opacity: 0.8, margin: '2px 0 6px' }}>
                    Theo Task đang xem: {ancestors.size} cha/tổ tiên · {descendants.size} con/cháu
                </div>
            )}
            <div
                ref={(el) => {
                    // Cuộn Task đang xem vào giữa vùng cuộn (chỉ chỉnh scrollTop của chính vùng này, không kéo cuộn cả trang).
                    const cur = el?.querySelector<HTMLElement>('[data-current="true"]');
                    if (el && cur) el.scrollTop = cur.offsetTop - el.clientHeight / 2 + cur.offsetHeight / 2;
                }}
                style={{ position: 'relative', maxHeight: 'min(300px, 50vh)', overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 4 }}
            >
                {chain.memberIds.map((id) => {
                    const t = resolveTask(id);
                    const isCurrent = id === currentTaskId;
                    const titleText = t ? t.title : `Công việc #${id}`;
                    const flag = flags.get(id);
                    const depth = flag?.depth ?? 0;
                    const rel = relationOf(id);
                    const otherParents = (parentsOf.get(id) ?? []).length - (flag && !flag.isRoot ? 1 : 0);
                    const trunkX = (d: number) => d * CHAIN_STEP + CHAIN_TRUNK;
                    return (
                        <div
                            key={id}
                            data-current={isCurrent ? 'true' : undefined}
                            style={{
                                position: 'relative',
                                padding: '3px 6px 3px 6px',
                                paddingLeft: hasTree ? depth * CHAIN_STEP + CHAIN_TRUNK + 12 : 6, // chấm nút nằm đúng trục cấp `depth`, chữ cách chấm 12px
                                borderRadius: 4,
                                background: isCurrent ? 'rgba(22,119,255,0.28)' : undefined,
                                opacity: isCurrent ? 1 : 0.92,
                            }}
                        >
                            {flag && (
                                <>
                                    {/* Trục của tổ tiên còn nhánh phía dưới - kẻ xuyên suốt dòng */}
                                    {(flag.passThroughDepths as number[]).map((d) => (
                                        <span key={d} style={{ position: 'absolute', left: trunkX(d), top: 0, bottom: 0, borderLeft: `1px solid ${CHAIN_LINE}` }} />
                                    ))}
                                    {/* Nhánh bẻ góc từ trục cha tới dòng này (con cuối: dừng ở giữa dòng, còn lại: chạy hết) */}
                                    {!flag.isRoot && (
                                        <>
                                            <span style={{ position: 'absolute', left: trunkX(depth - 1), top: 0, height: flag.isLastChild ? '50%' : '100%', borderLeft: `1px solid ${CHAIN_LINE}` }} />
                                            <span style={{ position: 'absolute', left: trunkX(depth - 1), top: '50%', width: CHAIN_STEP, borderTop: `1px solid ${CHAIN_LINE}` }} />
                                        </>
                                    )}
                                    {/* Trục của chính dòng này đi xuống các con */}
                                    {flag.hasVisibleChildren && (
                                        <span style={{ position: 'absolute', left: trunkX(depth), top: '50%', bottom: 0, borderLeft: `1px solid ${CHAIN_LINE}` }} />
                                    )}
                                    {/* Chấm nút */}
                                    <span style={{ position: 'absolute', left: trunkX(depth) - 3, top: '50%', width: 7, height: 7, marginTop: -3, borderRadius: '50%', background: isCurrent ? '#69b1ff' : CHAIN_LINE }} />
                                </>
                            )}
                            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div title={titleText} style={{ ...clamp2, fontWeight: isCurrent ? 600 : 500 }}>{titleText}</div>
                                    {t && (
                                        <div style={{ ...clamp2, fontSize: 11, opacity: 0.75 }}>
                                            {t.periodType ? `${PERIOD_TYPE_LABELS[t.periodType]} · ` : ''}
                                            {dayjs(t.periodStartDate).format('DD/MM')}
                                            <ChainAssigneeText task={t} />
                                            {otherParents > 0 && ` · +${otherParents} cha khác`}
                                        </div>
                                    )}
                                </div>
                                {rel && (
                                    <span style={{ flex: '0 0 auto', fontSize: 10, lineHeight: '16px', padding: '0 6px', borderRadius: 8, fontWeight: 600, background: REL_STYLE[rel].bg, color: REL_STYLE[rel].fg }}>
                                        {REL_STYLE[rel].label}
                                    </span>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export function TaskChainBadge({ chain, currentTaskId, resolveTask }: TaskChainBadgeProps) {
    const { token } = theme.useToken();
    const others = chain.memberIds.filter((id) => id !== currentTaskId);
    return (
        <Tooltip
            // maxWidth mặc định của Tooltip là 250px -> nới ra vừa đủ cho danh sách; mouseLeaveDelay để rê chuột vào cuộn được;
            // thêm 'click' để chạm trên mobile cũng mở được.
            styles={{ root: { maxWidth: 380 } }}
            mouseLeaveDelay={0.25}
            trigger={['hover', 'click']}
            title={<ChainMembersList chain={chain} currentTaskId={currentTaskId} resolveTask={resolveTask} />}
        >
            {/* BUG UI (2026-12-09, chủ dự án báo): trước đây `<Tag color={chain.color}>` - chain.color lấy từ bảng màu PASTEL, antd 6
                tô nền nhạt + chữ CÙNG tông, cỡ 11px -> số liên kết gần như chìm vào nền, không thấy. Nay: chữ/nền theo token
                (luôn đọc được ở cả Sáng/Tối), màu chuỗi chỉ ở viền + icon để vẫn nhận ra cùng 1 chuỗi. */}
            <span
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    flexShrink: 0,
                    cursor: 'default',
                    fontSize: 12,
                    fontWeight: 600,
                    lineHeight: '18px',
                    padding: '0 6px',
                    borderRadius: 10,
                    color: token.colorText,
                    background: token.colorBgContainer,
                    border: `1.5px solid ${chain.color}`,
                }}
            >
                <LinkOutlined style={{ color: chain.color, fontSize: 12 }} />
                {others.length}
            </span>
        </Tooltip>
    );
}
