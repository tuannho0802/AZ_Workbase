'use client';

import { useState } from 'react';
import { Alert, App, Button, Card, ColorPicker, Empty, Input, Modal, Popconfirm, Select, Space, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined, TeamOutlined } from '@ant-design/icons';
import type { FanpageTeam, FanpageTeamUserOption } from '@/lib/api/fanpages.api';
import {
    useCreateFanpageTeam,
    useDeleteFanpageTeam,
    useFanpageTeamUserOptions,
    useFanpageTeams,
    useUpdateFanpageTeam,
} from '@/lib/hooks/useFanpages';
import { toastApiError } from '@/lib/utils/error-message.util';
import { OwnerTag } from './OwnerTag';
import { TeamTag } from './TeamTag';

const { Text } = Typography;
const PALETTE = ['#1677ff', '#52c41a', '#fa8c16', '#eb2f96', '#722ed1', '#13c2c2', '#fadb14', '#f5222d'];

interface Props {
    open: boolean;
    onClose: () => void;
}

/** Bản nháp đang sửa của 1 team (chưa lưu). */
interface Draft {
    name: string;
    color: string;
    memberIds: number[];
}

/** Bỏ bản nháp của 1 team (sau khi lưu / xoá). */
const dropDraft = (d: Record<number, Draft>, id: number) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== id)) as Record<number, Draft>;

const sameIds = (a: number[], b: number[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * Ô chọn nhân sự: CHỈ người đang phụ trách CHÍNH ít nhất 1 Page (BE lọc sẵn) - hiển thị bằng `OwnerTag` (màu ổn định theo
 * người, giống cột Người phụ trách ở danh sách Page). Gợi ý kèm mã NV, số Page và team hiện tại (chọn = chuyển sang team này).
 */
function MemberSelect({
    value,
    onChange,
    users,
    teams,
    teamId,
    loading,
}: {
    value: number[];
    onChange: (v: number[]) => void;
    users: FanpageTeamUserOption[];
    teams: FanpageTeam[];
    teamId: number | null;
    loading?: boolean;
}) {
    const teamName = new Map(teams.map((t) => [t.id, t.name]));
    const byId = new Map(users.map((u) => [u.id, u]));
    return (
        <Select
            mode="multiple"
            allowClear
            showSearch
            loading={loading}
            style={{ width: '100%' }}
            placeholder="Chọn người phụ trách chính Page (ít nhất 1 người)"
            notFoundContent="Không có nhân sự nào đang phụ trách chính Page"
            value={value}
            onChange={onChange}
            optionFilterProp="searchText"
            maxTagCount="responsive"
            status={value.length === 0 ? 'warning' : undefined}
            tagRender={({ value: v, closable, onClose }) => {
                const id = Number(v);
                const u = byId.get(id);
                return (
                    <OwnerTag
                        user={{ id, name: u?.name ?? `#${id}` }}
                        closable={closable}
                        onClose={onClose}
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        style={{ marginBlock: 2 }}
                    />
                );
            }}
            options={users
                // Người không còn phụ trách chính Page nào: chỉ hiện nếu ĐANG ở team này (để bỏ ra được), không chọn mới.
                .filter((u) => u.ownsPage !== false || value.includes(u.id))
                .map((u) => {
                    const other = u.teamId != null && u.teamId !== teamId ? teamName.get(u.teamId) : null;
                    return {
                        value: u.id,
                        disabled: u.ownsPage === false && !value.includes(u.id),
                        searchText: `${u.name} ${u.employeeCode ?? ''}`,
                        label: (
                            <Space size={4} wrap={false}>
                                <OwnerTag user={u} />
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    {u.employeeCode ? `${u.employeeCode} · ` : ''}
                                    {u.ownsPage === false ? 'không còn phụ trách Page' : `${u.pageCount ?? 0} Page`}
                                </Text>
                                {other ? (
                                    <Text type="warning" style={{ fontSize: 12 }}>
                                        (đang ở {other})
                                    </Text>
                                ) : null}
                            </Space>
                        ),
                    };
                })}
        />
    );
}

/**
 * Quản lý Team nhân sự Fanpage (Team A, B, C...) - chỉ người có `fanpage_teams.manage` (mặc định Admin).
 * Mỗi người chỉ ở 1 team; mỗi team cần ít nhất 1 người. Page thuộc team của người phụ trách CHÍNH.
 */
export function FanpageTeamsModal({ open, onClose }: Props) {
    const { message } = App.useApp();
    const { teams, isLoading } = useFanpageTeams(open);
    const { users, isLoading: usersLoading } = useFanpageTeamUserOptions(open);
    const createMut = useCreateFanpageTeam();
    const updateMut = useUpdateFanpageTeam();
    const deleteMut = useDeleteFanpageTeam();
    const [drafts, setDrafts] = useState<Record<number, Draft>>({});
    const [adding, setAdding] = useState<Draft | null>(null);

    const draftOf = (t: FanpageTeam): Draft => drafts[t.id] ?? { name: t.name, color: t.color, memberIds: t.members.map((m) => m.id) };
    const setDraft = (t: FanpageTeam, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [t.id]: { ...draftOf(t), ...patch } }));
    const dirty = (t: FanpageTeam) => {
        const d = drafts[t.id];
        return !!d && (d.name.trim() !== t.name || d.color !== t.color || !sameIds(d.memberIds, t.members.map((m) => m.id)));
    };
    const emptyTeams = teams.filter((t) => t.members.length === 0);

    const save = async (t: FanpageTeam) => {
        const d = draftOf(t);
        if (!d.name.trim()) return message.error('Nhập tên team');
        if (!d.memberIds.length) return message.error(`${t.name} cần ít nhất 1 nhân sự`);
        try {
            await updateMut.mutateAsync({ id: t.id, data: { name: d.name.trim(), color: d.color, memberIds: d.memberIds } });
            setDrafts((d) => dropDraft(d, t.id));
            message.success(`Đã lưu ${d.name.trim()}`);
        } catch (err) {
            toastApiError(message, err, 'Không thể lưu team');
        }
    };

    const create = async () => {
        if (!adding) return;
        if (!adding.name.trim()) return message.error('Nhập tên team');
        if (!adding.memberIds.length) return message.error('Team cần ít nhất 1 nhân sự');
        try {
            const nextOrder = teams.reduce((m, t) => Math.max(m, t.sortOrder), 0) + 1;
            await createMut.mutateAsync({ name: adding.name.trim(), color: adding.color, memberIds: adding.memberIds, sortOrder: nextOrder });
            setAdding(null);
            message.success('Đã thêm team');
        } catch (err) {
            toastApiError(message, err, 'Không thể thêm team');
        }
    };

    const remove = async (t: FanpageTeam) => {
        try {
            await deleteMut.mutateAsync(t.id);
            setDrafts((d) => dropDraft(d, t.id));
            message.success(`Đã xoá ${t.name}`);
        } catch (err) {
            toastApiError(message, err, 'Không thể xoá team');
        }
    };

    return (
        <Modal
            title={
                <Space>
                    <TeamOutlined />
                    Team nhân sự Fanpage
                </Space>
            }
            open={open}
            onCancel={onClose}
            footer={null}
            width={760}
            destroyOnHidden
        >
            <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                <Text type="secondary">
                    Chỉ phân được nhân sự đang là <b>người phụ trách chính</b> của ít nhất 1 Page (Page thuộc team của người phụ trách chính). Mỗi
                    người chỉ ở 1 team, mỗi team cần ít nhất 1 người. Chọn người đang ở team khác = chuyển người đó sang team này.
                </Text>
                {emptyTeams.length > 0 && (
                    <Alert
                        type="warning"
                        showIcon
                        title={`${emptyTeams.map((t) => t.name).join(', ')} chưa có nhân sự nào`}
                        description="Chọn ít nhất 1 người cho mỗi team rồi bấm Lưu. Team chưa có người sẽ không có Page nào trong thống kê so sánh."
                    />
                )}
                {!isLoading && teams.length === 0 && !adding && <Empty description="Chưa có team nào" />}
                {teams.map((t) => {
                    const d = draftOf(t);
                    return (
                        <Card
                            key={t.id}
                            size="small"
                            loading={isLoading}
                            title={
                                <Space>
                                    <ColorPicker
                                        size="small"
                                        value={d.color}
                                        presets={[{ label: 'Màu gợi ý', colors: PALETTE }]}
                                        onChangeComplete={(c) => setDraft(t, { color: c.toHexString() })}
                                    />
                                    <Input
                                        value={d.name}
                                        maxLength={50}
                                        style={{ width: 180 }}
                                        onChange={(e) => setDraft(t, { name: e.target.value })}
                                        aria-label={`Tên ${t.name}`}
                                    />
                                    <TeamTag team={{ name: d.name.trim() || t.name, color: d.color }} />
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        {t.members.length} người · {t.pageCount} Page
                                    </Text>
                                </Space>
                            }
                            extra={
                                <Space>
                                    <Button type="primary" size="small" disabled={!dirty(t)} loading={updateMut.isPending && updateMut.variables?.id === t.id} onClick={() => save(t)}>
                                        Lưu
                                    </Button>
                                    <Popconfirm
                                        title={`Xoá ${t.name}?`}
                                        description="Nhân sự của team sẽ thành 'chưa có team'. Không ảnh hưởng Page hay số liệu."
                                        okText="Xoá"
                                        cancelText="Huỷ"
                                        onConfirm={() => remove(t)}
                                    >
                                        <Button size="small" danger icon={<DeleteOutlined />} aria-label={`Xoá ${t.name}`} />
                                    </Popconfirm>
                                </Space>
                            }
                        >
                            <MemberSelect value={d.memberIds} onChange={(v) => setDraft(t, { memberIds: v })} users={users} teams={teams} teamId={t.id} loading={usersLoading} />
                        </Card>
                    );
                })}
                {adding ? (
                    <Card
                        size="small"
                        title={
                            <Space>
                                <ColorPicker size="small" value={adding.color} presets={[{ label: 'Màu gợi ý', colors: PALETTE }]} onChangeComplete={(c) => setAdding({ ...adding, color: c.toHexString() })} />
                                <Input autoFocus placeholder="Tên team mới" value={adding.name} maxLength={50} style={{ width: 180 }} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
                            </Space>
                        }
                        extra={
                            <Space>
                                <Button size="small" onClick={() => setAdding(null)}>
                                    Huỷ
                                </Button>
                                <Button type="primary" size="small" loading={createMut.isPending} onClick={create}>
                                    Thêm team
                                </Button>
                            </Space>
                        }
                    >
                        <MemberSelect value={adding.memberIds} onChange={(v) => setAdding({ ...adding, memberIds: v })} users={users} teams={teams} teamId={null} loading={usersLoading} />
                    </Card>
                ) : (
                    <Button
                        icon={<PlusOutlined />}
                        onClick={() => setAdding({ name: `Team ${String.fromCharCode(65 + Math.min(teams.length, 25))}`, color: PALETTE[teams.length % PALETTE.length], memberIds: [] })}
                    >
                        Thêm team
                    </Button>
                )}
            </Space>
        </Modal>
    );
}
