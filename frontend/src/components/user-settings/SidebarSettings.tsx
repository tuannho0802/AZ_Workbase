'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
    DndContext,
    DragOverlay,
    KeyboardSensor,
    PointerSensor,
    TouchSensor,
    closestCorners,
    useDroppable,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Alert, Button, Card, Col, ConfigProvider, Dropdown, Empty, Input, Menu, Popconfirm, Row, Segmented, Space, Switch, Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
    AppstoreOutlined,
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    EyeInvisibleOutlined,
    EyeOutlined,
    HolderOutlined,
    HomeOutlined,
    PlusOutlined,
    StarFilled,
    StarOutlined,
    SwapOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import type { NavItem } from '@/lib/nav-config';
import {
    MAX_FAVORITES,
    OTHER_GROUP_ID,
    OTHER_GROUP_NAME,
    groupItems,
    newGroupId,
    normalizeSidebarConfig,
    orderItems,
    resolveSidebar,
    type SidebarConfig,
    canHide,
    type SidebarGroupConfig,
} from '@/lib/user-settings/sidebar';
import { SIDEBAR_THEME_OPTIONS, sidebarColors, type SidebarThemeKind } from '@/lib/user-settings/sidebar-theme';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';
import { useIsMobile } from '@/lib/hooks/useIsMobile';

const { Text } = Typography;
const FLAT = '__flat__';
const FAV = '__fav__';

interface EditorState {
    groupsEnabled: boolean;
    flat: string[];
    groups: SidebarGroupConfig[];
    /** GĐ D: mục ẩn khỏi Sidebar / mục ghim (Yêu thích, theo thứ tự). */
    hidden: string[];
    favorites: string[];
}

function buildEditor(items: NavItem[], cfg: SidebarConfig | null): EditorState {
    const c = normalizeSidebarConfig(cfg);
    const groups = groupItems(items, c.groups, true).map((g) => ({ id: g.id, name: g.name, keys: g.items.map((i) => i.key) }));
    if (!groups.some((g) => g.id === OTHER_GROUP_ID)) groups.push({ id: OTHER_GROUP_ID, name: OTHER_GROUP_NAME, keys: [] });
    return { groupsEnabled: c.groupsEnabled, flat: orderItems(items, c.order).map((i) => i.key), groups, hidden: c.hidden, favorites: c.favorites };
}

function editorToConfig(e: EditorState): SidebarConfig {
    return {
        v: 2,
        order: e.flat,
        groupsEnabled: e.groupsEnabled,
        groups: e.groups.map((g) => ({ id: g.id, name: g.name.trim() || 'Nhóm', keys: g.keys })),
        hidden: e.hidden,
        favorites: e.favorites,
    };
}

/** 1 dòng mục menu kéo được (tay nắm bên trái) + nút lên/xuống + chuyển nhóm (cho người không tiện kéo thả). */
function SortableRow({
    id,
    item,
    onUp,
    onDown,
    moveTargets,
    onMoveTo,
    isFav,
    favFull,
    onToggleFav,
    onHide,
}: {
    id: string;
    item: NavItem;
    onUp?: () => void;
    onDown?: () => void;
    moveTargets?: { id: string; name: string }[];
    onMoveTo?: (groupId: string) => void;
    isFav: boolean;
    favFull: boolean;
    onToggleFav: () => void;
    onHide?: () => void;
}) {
    const { token } = theme.useToken();
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
    return (
        <div
            ref={setNodeRef}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
                opacity: isDragging ? 0.4 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 8px',
                marginBottom: 6,
                borderRadius: 6,
                border: `1px solid ${token.colorBorderSecondary}`,
                background: token.colorBgContainer,
            }}
        >
            <span
                {...attributes}
                {...listeners}
                aria-label={`Kéo để di chuyển "${item.label}"`}
                style={{ cursor: 'grab', color: token.colorTextTertiary, padding: '4px 2px', touchAction: 'none', display: 'flex' }}
            >
                <HolderOutlined />
            </span>
            <span style={{ color: token.colorTextSecondary, display: 'flex' }}>{item.icon}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
            <Space size={0}>
                <Tooltip title={isFav ? 'Bỏ ghim' : favFull ? `Đã ghim đủ ${MAX_FAVORITES} trang` : 'Ghim lên Yêu thích'}>
                    <Button
                        type="text"
                        size="small"
                        icon={isFav ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />}
                        disabled={!isFav && favFull}
                        onClick={onToggleFav}
                        aria-label={isFav ? 'Bỏ ghim' : 'Ghim'}
                        aria-pressed={isFav}
                    />
                </Tooltip>
                {!isFav && (
                    <Tooltip title={onHide ? 'Ẩn khỏi Sidebar (vẫn mở được từ Trang chủ và Ctrl+K)' : 'Luôn hiện để quay lại chỉnh'}>
                        <Button type="text" size="small" icon={<EyeInvisibleOutlined />} disabled={!onHide} onClick={onHide} aria-label="Ẩn khỏi Sidebar" />
                    </Tooltip>
                )}
                {moveTargets && moveTargets.length > 0 && onMoveTo && (
                    <Dropdown
                        trigger={['click']}
                        menu={{ items: moveTargets.map((g) => ({ key: g.id, label: g.name })), onClick: ({ key }) => onMoveTo(key) }}
                    >
                        <Tooltip title="Chuyển sang nhóm khác">
                            <Button type="text" size="small" icon={<SwapOutlined />} aria-label="Chuyển nhóm" />
                        </Tooltip>
                    </Dropdown>
                )}
                <Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={!onUp} onClick={onUp} aria-label="Lên" />
                <Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={!onDown} onClick={onDown} aria-label="Xuống" />
            </Space>
        </div>
    );
}

/** Vùng thả của 1 nhóm (để kéo được mục vào cả nhóm đang rỗng). */
function DroppableList({ id, children, empty, emptyText = 'Kéo mục vào đây' }: { id: string; children: ReactNode; empty: boolean; emptyText?: string }) {
    const { setNodeRef, isOver } = useDroppable({ id });
    const { token } = theme.useToken();
    return (
        <div
            ref={setNodeRef}
            style={{
                minHeight: 44,
                borderRadius: 6,
                padding: empty ? 8 : 0,
                border: empty ? `1px dashed ${isOver ? token.colorPrimary : token.colorBorder}` : undefined,
                background: isOver && empty ? token.colorPrimaryBg : undefined,
            }}
        >
            {empty ? <Text type="secondary" style={{ fontSize: 12 }}>{emptyText}</Text> : children}
        </div>
    );
}

/**
 * Cài đặt > Sidebar: kéo thả sắp xếp mục menu; bật "Nhóm theo vùng" (mặc định TẮT) để chia menu thành các nhóm
 * (có sẵn nhóm mặc định của hệ thống), đổi tên / thêm / xoá / sắp xếp nhóm, kéo mục giữa các nhóm.
 * Chỉ các mục BẠN được phép thấy mới hiện ở đây - cấu hình chỉ sắp xếp, không đổi quyền.
 */
export function SidebarSettings({
    items,
    value,
    saving,
    onSave,
    sidebarTheme,
    onThemeChange,
}: {
    items: NavItem[];
    value: SidebarConfig | null;
    saving: boolean;
    onSave: (cfg: SidebarConfig | null) => Promise<void>;
    sidebarTheme: SidebarThemeKind;
    onThemeChange: (v: SidebarThemeKind) => void;
}) {
    const isMobile = useIsMobile();
    const { token } = theme.useToken();
    const accordion = useUiPrefsStore((s) => s.sidebarAccordion);
    const setAccordion = useUiPrefsStore((s) => s.setSidebarAccordion);
    const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
    const initial = useMemo(() => buildEditor(items, value), [items, value]);
    const [ed, setEd] = useState<EditorState>(initial);
    const [activeId, setActiveId] = useState<string | null>(null);
    // Cấu hình đã lưu / danh sách mục đổi (lưu xong, quyền tải xong) -> nạp lại bản chỉnh sửa (điều chỉnh state lúc render).
    const [baseline, setBaseline] = useState(initial);
    if (baseline !== initial) {
        setBaseline(initial);
        setEd(initial);
    }

    const dirty = JSON.stringify(editorToConfig(ed)) !== JSON.stringify(editorToConfig(initial));

    const sensors = useSensors(
        useSensor(isMobile ? TouchSensor : PointerSensor, isMobile ? { activationConstraint: { delay: 200, tolerance: 6 } } : { activationConstraint: { distance: 4 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    // ---- thao tác trên state ----
    const containerOf = (id: string): string | null => {
        if (id === FLAT || id === FAV || ed.groups.some((g) => g.id === id)) return id;
        if (ed.favorites.includes(id)) return FAV;
        if (!ed.groupsEnabled) return ed.flat.includes(id) ? FLAT : null;
        return ed.groups.find((g) => g.keys.includes(id))?.id ?? null;
    };
    const listOf = (cid: string) => (cid === FLAT ? ed.flat : cid === FAV ? ed.favorites : ed.groups.find((g) => g.id === cid)?.keys ?? []);
    const setList = (s: EditorState, cid: string, keys: string[]): EditorState =>
        cid === FLAT
            ? { ...s, flat: keys }
            : cid === FAV
              ? { ...s, favorites: keys }
              : { ...s, groups: s.groups.map((g) => (g.id === cid ? { ...g, keys } : g)) };
    const favFull = ed.favorites.length >= MAX_FAVORITES;
    const toggleFav = (key: string) =>
        setEd((s) =>
            s.favorites.includes(key)
                ? { ...s, favorites: s.favorites.filter((k) => k !== key) }
                : s.favorites.length >= MAX_FAVORITES
                  ? s
                  : { ...s, favorites: [...s.favorites, key], hidden: s.hidden.filter((k) => k !== key) },
        );
    const setHidden = (key: string, hide: boolean) =>
        setEd((s) => ({ ...s, hidden: hide ? [...s.hidden.filter((k) => k !== key), key] : s.hidden.filter((k) => k !== key) }));

    const moveWithin = (cid: string, from: number, to: number) => setEd((s) => setList(s, cid, arrayMove(listOf(cid), from, to)));
    const moveToGroup = (key: string, target: string) =>
        setEd((s) => ({
            ...s,
            groups: s.groups.map((g) => (g.id === target ? { ...g, keys: [...g.keys.filter((k) => k !== key), key] } : { ...g, keys: g.keys.filter((k) => k !== key) })),
        }));

    const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
    const onDragOver = (e: DragOverEvent) => {
        if (!e.over) return;
        const a = String(e.active.id);
        const o = String(e.over.id);
        const from = containerOf(a);
        const to = containerOf(o);
        // Khối Yêu thích chỉ sắp xếp trong khối (ghim/bỏ ghim bằng nút ⭐).
        if (!from || !to || from === to || !ed.groupsEnabled || from === FAV || to === FAV) return;
        setEd((s) => {
            const src = s.groups.find((g) => g.id === from)!.keys.filter((k) => k !== a);
            const dstKeys = s.groups.find((g) => g.id === to)!.keys;
            const idx = dstKeys.indexOf(o);
            const dst = [...dstKeys];
            dst.splice(idx >= 0 ? idx : dst.length, 0, a);
            return { ...s, groups: s.groups.map((g) => (g.id === from ? { ...g, keys: src } : g.id === to ? { ...g, keys: dst } : g)) };
        });
    };
    const onDragEnd = (e: DragEndEvent) => {
        setActiveId(null);
        if (!e.over) return;
        const a = String(e.active.id);
        const o = String(e.over.id);
        const cid = containerOf(a);
        if (!cid || cid !== containerOf(o)) return;
        const list = listOf(cid);
        const from = list.indexOf(a);
        const to = list.indexOf(o);
        if (from >= 0 && to >= 0 && from !== to) moveWithin(cid, from, to);
    };

    const renderList = (cid: string, keys: string[], emptyText?: string) => {
        // Mục ghim nằm ở khối Yêu thích, mục ẩn nằm ở khối "Đã ẩn" - vẫn giữ chỗ trong danh sách gốc để bỏ ghim/hiện lại
        // là về đúng vị trí cũ.
        const visible = keys.filter((k) => byKey.has(k) && (cid === FAV || (!ed.favorites.includes(k) && !ed.hidden.includes(k))));
        const moveTargets = ed.groupsEnabled && cid !== FAV ? ed.groups.filter((g) => g.id !== cid).map((g) => ({ id: g.id, name: g.name || 'Nhóm' })) : undefined;
        return (
            <SortableContext id={cid} items={visible} strategy={verticalListSortingStrategy}>
                <DroppableList id={cid} empty={visible.length === 0} emptyText={emptyText}>
                    {visible.map((k, i) => (
                        <SortableRow
                            key={k}
                            id={k}
                            item={byKey.get(k)!}
                            onUp={i > 0 ? () => moveWithin(cid, keys.indexOf(k), keys.indexOf(visible[i - 1])) : undefined}
                            onDown={i < visible.length - 1 ? () => moveWithin(cid, keys.indexOf(k), keys.indexOf(visible[i + 1])) : undefined}
                            moveTargets={moveTargets}
                            onMoveTo={(gid) => moveToGroup(k, gid)}
                            isFav={ed.favorites.includes(k)}
                            favFull={favFull}
                            onToggleFav={() => toggleFav(k)}
                            onHide={canHide(k) ? () => setHidden(k, true) : undefined}
                        />
                    ))}
                </DroppableList>
            </SortableContext>
        );
    };

    const moveGroup = (idx: number, dir: -1 | 1) =>
        setEd((s) => {
            const movable = s.groups.filter((g) => g.id !== OTHER_GROUP_ID);
            const other = s.groups.filter((g) => g.id === OTHER_GROUP_ID);
            return { ...s, groups: [...arrayMove(movable, idx, idx + dir), ...other] };
        });
    const removeGroup = (gid: string) =>
        setEd((s) => {
            const g = s.groups.find((x) => x.id === gid)!;
            return {
                ...s,
                groups: s.groups.filter((x) => x.id !== gid).map((x) => (x.id === OTHER_GROUP_ID ? { ...x, keys: [...x.keys, ...g.keys] } : x)),
            };
        });
    const addGroup = () =>
        setEd((s) => {
            const movable = s.groups.filter((g) => g.id !== OTHER_GROUP_ID);
            const other = s.groups.filter((g) => g.id === OTHER_GROUP_ID);
            return { ...s, groups: [...movable, { id: newGroupId(s.groups), name: `Nhóm mới ${movable.length + 1}`, keys: [] }, ...other] };
        });
    const renameGroup = (gid: string, name: string) => setEd((s) => ({ ...s, groups: s.groups.map((g) => (g.id === gid ? { ...g, name: name.slice(0, 40) } : g)) }));
    const resetGroupsToSystem = () =>
        setEd((s) => {
            const groups = groupItems(items, null, true).map((g) => ({ id: g.id, name: g.name, keys: g.items.map((i) => i.key) }));
            if (!groups.some((g) => g.id === OTHER_GROUP_ID)) groups.push({ id: OTHER_GROUP_ID, name: OTHER_GROUP_NAME, keys: [] });
            return { ...s, groups };
        });

    // ---- xem trước ----
    const preview = resolveSidebar(items, editorToConfig(ed));
    const sbc = sidebarColors(sidebarTheme, token);
    const hiddenItems = ed.hidden.map((k) => byKey.get(k)).filter((i): i is NavItem => !!i);
    const previewItems = [
        { key: 'home', icon: <HomeOutlined />, label: 'Trang chủ' },
        ...(preview.favorites.length
            ? [{ type: 'group' as const, key: 'grp-fav', label: 'Yêu thích', children: preview.favorites.map((i) => ({ key: i.key, icon: i.icon, label: i.label })) }]
            : []),
        ...(preview.mode === 'flat'
            ? preview.items.map((i) => ({ key: i.key, icon: i.icon, label: i.label }))
            : preview.groups.map((g) => ({
                  key: `grp:${g.id}`,
                  icon: <AppstoreOutlined />,
                  label: g.name,
                  children: g.items.map((i) => ({ key: i.key, icon: i.icon, label: i.label })),
              }))),
    ];

    const movableGroups = ed.groups.filter((g) => g.id !== OTHER_GROUP_ID);
    const otherGroup = ed.groups.find((g) => g.id === OTHER_GROUP_ID);
    const activeItem = activeId ? byKey.get(activeId) : undefined;

    return (
        <Row gutter={[16, 16]}>
            <Col xs={24} lg={15}>
                {/* GĐ D #5 + #8: kiểu Sidebar (áp ngay, lưu BE) + "Chỉ mở 1 nhóm" (chỉ lưu trên máy này). */}
                <Card size="small" style={{ marginBottom: 12 }}>
                    <Text strong style={{ display: 'block', marginBottom: 6 }}>
                        Kiểu Sidebar
                    </Text>
                    <Segmented
                        value={sidebarTheme}
                        disabled={saving}
                        onChange={(v) => onThemeChange(v as SidebarThemeKind)}
                        options={SIDEBAR_THEME_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    />
                    <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
                        {SIDEBAR_THEME_OPTIONS.find((o) => o.value === sidebarTheme)?.note} - xem thử ngay, bấm "Lưu thay đổi" để giữ lại.
                    </Text>
                </Card>
                <Card size="small">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                            <Text strong>Nhóm menu theo vùng</Text>
                            <div>
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    Chia Sidebar thành các nhóm thu gọn được (Khách hàng, Công việc, Báo cáo...). Tắt = danh sách phẳng như cũ.
                                </Text>
                            </div>
                        </div>
                        <Switch checked={ed.groupsEnabled} onChange={(v) => setEd((s) => ({ ...s, groupsEnabled: v }))} checkedChildren="Bật" unCheckedChildren="Tắt" />
                    </div>
                    {ed.groupsEnabled && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
                            <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                                <Text>Chỉ mở 1 nhóm một lúc</Text>
                                <div>
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        Mở nhóm này thì nhóm khác tự đóng. Nhóm đang mở được nhớ lại sau khi tải lại trang (lưu trên máy này).
                                    </Text>
                                </div>
                            </div>
                            <Switch size="small" checked={accordion} onChange={setAccordion} aria-label="Chỉ mở 1 nhóm một lúc" />
                        </div>
                    )}
                </Card>

                <Alert
                    style={{ margin: '12px 0' }}
                    type="info"
                    showIcon
                    title={
                        isMobile
                            ? 'Giữ nút ⋮⋮ khoảng nửa giây rồi kéo để di chuyển, hoặc dùng nút ↑ ↓ / ⇄ ở mỗi dòng.'
                            : 'Kéo nút ⋮⋮ để sắp xếp (kéo được cả sang nhóm khác), hoặc dùng nút ↑ ↓ / ⇄ ở mỗi dòng.'
                    }
                />

                <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
                    <Card
                        size="small"
                        style={{ marginBottom: 12 }}
                        title={
                            <Space>
                                <StarFilled style={{ color: '#faad14' }} />
                                Yêu thích
                                <Tag>
                                    {ed.favorites.filter((k) => byKey.has(k)).length}/{MAX_FAVORITES}
                                </Tag>
                            </Space>
                        }
                    >
                        {renderList(FAV, ed.favorites, 'Bấm ☆ ở một mục bên dưới để ghim - trang ghim hiện ngay dưới "Trang chủ".')}
                    </Card>
                    {!ed.groupsEnabled ? (
                        <Card size="small" title="Thứ tự mục menu">
                            {items.length ? renderList(FLAT, ed.flat) : <Empty />}
                        </Card>
                    ) : (
                        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                            {movableGroups.map((g, idx) => (
                                <Card
                                    key={g.id}
                                    size="small"
                                    title={
                                        <Input
                                            value={g.name}
                                            onChange={(e) => renameGroup(g.id, e.target.value)}
                                            maxLength={40}
                                            variant="borderless"
                                            prefix={<AppstoreOutlined style={{ color: token.colorTextTertiary }} />}
                                            style={{ fontWeight: 600, paddingInline: 0 }}
                                            aria-label="Tên nhóm"
                                        />
                                    }
                                    extra={
                                        <Space size={0}>
                                            <Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={idx === 0} onClick={() => moveGroup(idx, -1)} aria-label="Đưa nhóm lên" />
                                            <Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={idx === movableGroups.length - 1} onClick={() => moveGroup(idx, 1)} aria-label="Đưa nhóm xuống" />
                                            <Popconfirm title="Xoá nhóm này?" description="Các mục trong nhóm sẽ chuyển sang nhóm Khác." onConfirm={() => removeGroup(g.id)} okText="Xoá" cancelText="Huỷ">
                                                <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xoá nhóm" />
                                            </Popconfirm>
                                        </Space>
                                    }
                                >
                                    {renderList(g.id, g.keys)}
                                </Card>
                            ))}
                            {otherGroup && (
                                <Card size="small" title={<Space><AppstoreOutlined />{otherGroup.name}<Tag>Mục chưa xếp nhóm</Tag></Space>}>
                                    {renderList(OTHER_GROUP_ID, otherGroup.keys)}
                                </Card>
                            )}
                            <Space wrap>
                                <Button icon={<PlusOutlined />} onClick={addGroup} disabled={ed.groups.length >= 20}>
                                    Thêm nhóm
                                </Button>
                                <Popconfirm title="Dùng lại các nhóm mặc định của hệ thống?" description="Tên nhóm và cách xếp mục hiện tại sẽ bị thay." onConfirm={resetGroupsToSystem} okText="Đồng ý" cancelText="Huỷ">
                                    <Button icon={<UndoOutlined />}>Nhóm mặc định hệ thống</Button>
                                </Popconfirm>
                            </Space>
                        </Space>
                    )}
                    {hiddenItems.length > 0 && (
                        <Card size="small" style={{ marginTop: 12 }} title={<Space><EyeInvisibleOutlined />Đã ẩn ({hiddenItems.length})</Space>}>
                            <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>
                                Không hiện trên Sidebar nhưng vẫn mở được từ Trang chủ và ô tìm trang (Ctrl + K).
                            </Text>
                            <Space wrap>
                                {hiddenItems.map((i) => (
                                    <Button key={i.key} icon={<EyeOutlined />} onClick={() => setHidden(i.key, false)}>
                                        {i.label}
                                    </Button>
                                ))}
                            </Space>
                        </Card>
                    )}
                    <DragOverlay>
                        {activeItem ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 6, background: token.colorBgElevated, boxShadow: token.boxShadowSecondary, border: `1px solid ${token.colorPrimary}` }}>
                                <HolderOutlined />
                                {activeItem.icon}
                                {activeItem.label}
                            </div>
                        ) : null}
                    </DragOverlay>
                </DndContext>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16, position: 'sticky', bottom: 0, padding: '10px 0', background: token.colorBgContainer, zIndex: 2 }}>
                    <Button type="primary" loading={saving} disabled={!dirty} onClick={() => void onSave(editorToConfig(ed))}>
                        Lưu Sidebar
                    </Button>
                    <Button disabled={!dirty || saving} onClick={() => setEd(initial)}>
                        Huỷ thay đổi
                    </Button>
                    <Popconfirm title="Đưa Sidebar về như mặc định?" description="Thứ tự gốc, tắt nhóm." onConfirm={() => void onSave(null)} okText="Đồng ý" cancelText="Huỷ">
                        <Button danger disabled={saving || value === null}>
                            Khôi phục mặc định
                        </Button>
                    </Popconfirm>
                    {dirty && <Text type="warning" style={{ alignSelf: 'center' }}>Có thay đổi chưa lưu</Text>}
                </div>
            </Col>
            <Col xs={24} lg={9}>
                {/* Desktop: dính khi cuộn để vừa kéo thả vừa thấy kết quả. */}
                <Card
                    size="small"
                    title="Xem trước Sidebar"
                    style={isMobile ? undefined : { position: 'sticky', top: 0 }}
                    styles={{ body: { padding: 0, background: sbc.bg, borderRadius: '0 0 8px 8px', overflow: 'auto', maxHeight: isMobile ? 420 : 'calc(100vh - 160px)' } }}
                >
                    <ConfigProvider theme={sbc.menuTokens ? { components: { Menu: sbc.menuTokens } } : undefined}>
                        <Menu
                            theme={sbc.menuTheme}
                            mode="inline"
                            selectable={false}
                            openKeys={preview.mode === 'groups' ? preview.groups.map((g) => `grp:${g.id}`) : []}
                            items={previewItems}
                            style={{ borderInlineEnd: 0, pointerEvents: 'none', background: sbc.bg }}
                        />
                    </ConfigProvider>
                </Card>
            </Col>
        </Row>
    );
}
