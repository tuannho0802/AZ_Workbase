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
import { Alert, Button, Card, Col, Dropdown, Empty, Input, Menu, Popconfirm, Row, Space, Switch, Tag, Tooltip, Typography, theme } from 'antd';
import {
    AppstoreOutlined,
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    HolderOutlined,
    HomeOutlined,
    PlusOutlined,
    SwapOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import type { NavItem } from '@/lib/nav-config';
import {
    OTHER_GROUP_ID,
    OTHER_GROUP_NAME,
    groupItems,
    newGroupId,
    normalizeSidebarConfig,
    orderItems,
    resolveSidebar,
    type SidebarConfig,
    type SidebarGroupConfig,
} from '@/lib/user-settings/sidebar';
import { useIsMobile } from '@/lib/hooks/useIsMobile';

const { Text } = Typography;
const FLAT = '__flat__';

interface EditorState {
    groupsEnabled: boolean;
    flat: string[];
    groups: SidebarGroupConfig[];
}

function buildEditor(items: NavItem[], cfg: SidebarConfig | null): EditorState {
    const c = normalizeSidebarConfig(cfg);
    const groups = groupItems(items, c.groups, true).map((g) => ({ id: g.id, name: g.name, keys: g.items.map((i) => i.key) }));
    if (!groups.some((g) => g.id === OTHER_GROUP_ID)) groups.push({ id: OTHER_GROUP_ID, name: OTHER_GROUP_NAME, keys: [] });
    return { groupsEnabled: c.groupsEnabled, flat: orderItems(items, c.order).map((i) => i.key), groups };
}

function editorToConfig(e: EditorState): SidebarConfig {
    return { order: e.flat, groupsEnabled: e.groupsEnabled, groups: e.groups.map((g) => ({ id: g.id, name: g.name.trim() || 'Nhóm', keys: g.keys })) };
}

/** 1 dòng mục menu kéo được (tay nắm bên trái) + nút lên/xuống + chuyển nhóm (cho người không tiện kéo thả). */
function SortableRow({
    id,
    item,
    onUp,
    onDown,
    moveTargets,
    onMoveTo,
}: {
    id: string;
    item: NavItem;
    onUp?: () => void;
    onDown?: () => void;
    moveTargets?: { id: string; name: string }[];
    onMoveTo?: (groupId: string) => void;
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
function DroppableList({ id, children, empty }: { id: string; children: ReactNode; empty: boolean }) {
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
            {empty ? <Text type="secondary" style={{ fontSize: 12 }}>Kéo mục vào đây</Text> : children}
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
}: {
    items: NavItem[];
    value: SidebarConfig | null;
    saving: boolean;
    onSave: (cfg: SidebarConfig | null) => Promise<void>;
}) {
    const isMobile = useIsMobile();
    const { token } = theme.useToken();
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
        if (id === FLAT || ed.groups.some((g) => g.id === id)) return id;
        if (!ed.groupsEnabled) return ed.flat.includes(id) ? FLAT : null;
        return ed.groups.find((g) => g.keys.includes(id))?.id ?? null;
    };
    const listOf = (cid: string) => (cid === FLAT ? ed.flat : ed.groups.find((g) => g.id === cid)?.keys ?? []);
    const setList = (s: EditorState, cid: string, keys: string[]): EditorState =>
        cid === FLAT ? { ...s, flat: keys } : { ...s, groups: s.groups.map((g) => (g.id === cid ? { ...g, keys } : g)) };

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
        if (!from || !to || from === to || !ed.groupsEnabled) return;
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

    const renderList = (cid: string, keys: string[]) => {
        const visible = keys.filter((k) => byKey.has(k));
        const moveTargets = ed.groupsEnabled ? ed.groups.filter((g) => g.id !== cid).map((g) => ({ id: g.id, name: g.name || 'Nhóm' })) : undefined;
        return (
            <SortableContext id={cid} items={visible} strategy={verticalListSortingStrategy}>
                <DroppableList id={cid} empty={visible.length === 0}>
                    {visible.map((k, i) => (
                        <SortableRow
                            key={k}
                            id={k}
                            item={byKey.get(k)!}
                            onUp={i > 0 ? () => moveWithin(cid, keys.indexOf(k), keys.indexOf(visible[i - 1])) : undefined}
                            onDown={i < visible.length - 1 ? () => moveWithin(cid, keys.indexOf(k), keys.indexOf(visible[i + 1])) : undefined}
                            moveTargets={moveTargets}
                            onMoveTo={(gid) => moveToGroup(k, gid)}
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
    const previewItems = [
        { key: 'home', icon: <HomeOutlined />, label: 'Trang chủ' },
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
                    styles={{ body: { padding: 0, background: '#001529', borderRadius: '0 0 8px 8px', overflow: 'auto', maxHeight: isMobile ? 420 : 'calc(100vh - 160px)' } }}
                >
                    <Menu
                        theme="dark"
                        mode="inline"
                        selectable={false}
                        openKeys={preview.mode === 'groups' ? preview.groups.map((g) => `grp:${g.id}`) : []}
                        items={previewItems}
                        style={{ borderInlineEnd: 0, pointerEvents: 'none' }}
                    />
                </Card>
            </Col>
        </Row>
    );
}
