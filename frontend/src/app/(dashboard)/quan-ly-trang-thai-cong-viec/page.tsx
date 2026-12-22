'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Table,
  Button,
  Space,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  App,
  Typography,
  Alert,
  ColorPicker,
  Switch,
  Tooltip,
  Card,
  Empty,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    LockOutlined,
    InfoCircleOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
    usePeriodicTaskStatuses,
    useCreatePeriodicTaskStatus,
    useUpdatePeriodicTaskStatus,
    useDeletePeriodicTaskStatus,
} from '@/lib/hooks/usePeriodicTaskStatuses';
import { PeriodicTaskStatus } from '@/lib/api/periodic-task-statuses.api';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useInFlightGuard } from '@/lib/periodic-tasks/in-flight-guard';

const { Title, Text, Paragraph } = Typography;

/**
 * Trang quản trị "Trạng thái Công việc định kỳ" - mirror ĐÚNG cấu trúc
 * `quan-ly-status-khach/page.tsx` (CustomerStatusesPage). Khác 2 điểm do BE
 * khác nhau (xem `periodic-task-statuses.service.ts`):
 *  1. `fallbackStatusId` truyền khi xoá là ID (number), không phải code.
 *  2. Có thêm 2 field `isDoneState`/`isExcludedFromRollup` phục vụ % rollup
 *     ở Phase 2 - cấu hình sẵn từ Phase 1 để không phải sửa lại dữ liệu.
 */
export default function PeriodicTaskStatusesPage() {
    const { can, isLoading: permissionsLoading } = useMyPermissions();

    const { message } = App.useApp();
    const router = useRouter();
    const user = useAuthStore((s) => s.user);

    // Khớp @RequirePermission('periodic_task_statuses.manage'/'.delete') ở
    // periodic-task-statuses.controller.ts. GET /periodic-task-statuses
    // KHÔNG bị BE chặn theo permission (mọi user đăng nhập gọi được để load
    // dropdown), permission `.view` ở đây CHỈ dùng để FE gate TRANG QUẢN LÝ
    // này (mirror đúng comment trong Controller).
    useEffect(() => {
        if (!permissionsLoading && user && !can('periodic_task_statuses.view')) {
            router.replace('/cong-viec-dinh-ky');
        }
    }, [user, router]);

    const canManage = can('periodic_task_statuses.manage');
    const canDelete = can('periodic_task_statuses.delete');

    const { statuses, isLoading } = usePeriodicTaskStatuses({ alwaysFresh: true });
    const createMutation = useCreatePeriodicTaskStatus();
    const updateMutation = useUpdatePeriodicTaskStatus();
    const deleteMutation = useDeletePeriodicTaskStatus();

    // Filter nhẹ CLIENT-SIDE (danh mục trạng thái luôn rất ít, hook trả toàn
    // bộ không phân trang - mirror quan-ly-status-khach).
    const [searchText, setSearchText] = useState('');
    const [filterIsSystem, setFilterIsSystem] = useState<boolean | undefined>(undefined);
    const filteredStatuses = useMemo(() => {
        return statuses.filter((s) => {
            if (filterIsSystem !== undefined && s.isSystem !== filterIsSystem) return false;
            if (searchText.trim()) {
                const q = searchText.trim().toLowerCase();
                if (!(s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))) return false;
            }
            return true;
        });
    }, [statuses, searchText, filterIsSystem]);

    // ---- Modal Thêm/Sửa ----
    const [modalOpen, setModalOpen] = useState(false);
    const [editingStatus, setEditingStatus] = useState<PeriodicTaskStatus | null>(null);
    const [form] = Form.useForm();

    const openCreateModal = () => {
        setEditingStatus(null);
        form.resetFields();
        form.setFieldsValue({ color: '#1890ff', sortOrder: 0, isDoneState: false, isExcludedFromRollup: false, isTimeTracked: false, isOverdueTracked: false, stateAuto: false, stateLabel: undefined, stateColor: null });
        setModalOpen(true);
    };

    const openEditModal = (status: PeriodicTaskStatus) => {
        setEditingStatus(status);
        form.setFieldsValue({
            code: status.code,
            name: status.name,
            description: status.description ?? undefined,
            color: status.color,
            sortOrder: status.sortOrder,
            isDoneState: status.isDoneState,
            isExcludedFromRollup: status.isExcludedFromRollup,
            isTimeTracked: status.isTimeTracked,
            isOverdueTracked: status.isOverdueTracked,
            stateAuto: !status.stateLabel,
            stateLabel: status.stateLabel ?? undefined,
            stateColor: status.stateColor ?? null,
        });
        setModalOpen(true);
    };

    // C-TASK-11: double-click OK trước khi `confirmLoading` kịp render -> 2 lần POST (lần 2 lỗi "Mã đã tồn tại") / 2 PATCH.
    const inFlight = useInFlightGuard();
    const handleSubmit = async () => {
        if (!inFlight.tryStart('save')) return;
        let handedOff = false;
        try {
            const { stateAuto, ...raw } = await form.validateFields();
            // "Tình trạng" tự động theo deadline = lưu NULL; ngược lại lưu nhãn + màu (để trống màu = dùng màu trạng thái).
            const values = {
                ...raw,
                stateLabel: stateAuto ? null : raw.stateLabel?.trim() || null,
                stateColor: stateAuto ? null : raw.stateColor || null,
            };
            if (editingStatus) {
                const { code, ...rest } = values; // code bất biến - không gửi lên khi update
                handedOff = true;
                updateMutation.mutate(
                    { id: editingStatus.id, data: rest },
                    {
                        onSettled: () => inFlight.finish('save'),
                        onSuccess: (saved) => {
                            const n = saved?.backfilledLogs ?? 0;
                            message.success(
                                n > 0
                                    ? `Đã cập nhật trạng thái - tự điền ${n} mốc giờ từ lịch sử thay đổi của Task`
                                    : 'Đã cập nhật trạng thái',
                            );
                            setModalOpen(false);
                        },
                        onError: (err: any) => {
                            message.error(err?.response?.data?.message || 'Cập nhật thất bại');
                        },
                    },
                );
            } else {
                handedOff = true;
                createMutation.mutate(values, {
                    onSettled: () => inFlight.finish('save'),
                    onSuccess: () => {
                        message.success('Đã thêm trạng thái mới');
                        setModalOpen(false);
                    },
                    onError: (err: any) => {
                        message.error(err?.response?.data?.message || 'Thêm trạng thái thất bại');
                    },
                });
            }
        } catch {
            // lỗi validate form - antd tự hiển thị, không cần xử lý thêm
        } finally {
            if (!handedOff) inFlight.finish('save');
        }
    };

    // ---- Modal Xoá (kèm chọn fallback nếu đang có Task dùng) ----
    const [deletingStatus, setDeletingStatus] = useState<PeriodicTaskStatus | null>(null);
    const [fallbackStatusId, setFallbackStatusId] = useState<number | null>(null);

    const openDeleteModal = (status: PeriodicTaskStatus) => {
        setDeletingStatus(status);
        setFallbackStatusId(null);
    };

    const closeDeleteModal = () => {
        setDeletingStatus(null);
        setFallbackStatusId(null);
    };

    // Danh sách chọn fallback: mọi trạng thái KHÁC trạng thái đang xoá (kể cả
    // trạng thái hệ thống - hợp lệ để fallback VỀ status hệ thống, chỉ không
    // được XOÁ status hệ thống - xem BE `remove()`).
    const fallbackOptions = useMemo(
        () =>
            statuses
                .filter((s) => s.id !== deletingStatus?.id)
                .map((s) => ({ value: s.id, label: s.name, color: s.color })),
        [statuses, deletingStatus],
    );

    const needsFallback = (deletingStatus?.inUseCount ?? 0) > 0;

    const handleConfirmDelete = () => {
        if (!deletingStatus) return;
        if (needsFallback && !fallbackStatusId) {
            message.warning('Vui lòng chọn trạng thái thay thế trước khi xoá');
            return;
        }
        if (!inFlight.tryStart('delete')) return;
        deleteMutation.mutate(
            { id: deletingStatus.id, fallbackStatusId: fallbackStatusId ?? undefined },
            {
                onSettled: () => inFlight.finish('delete'),
                onSuccess: (res) => {
                    message.success(
                        res.reassignedCount > 0
                            ? `Đã xoá "${deletingStatus.name}" và chuyển ${res.reassignedCount} Công việc định kỳ sang trạng thái thay thế`
                            : `Đã xoá "${deletingStatus.name}"`,
                    );
                    closeDeleteModal();
                },
                onError: (err: any) => {
                    message.error(err?.response?.data?.message || 'Xoá thất bại');
                },
            },
        );
    };

    const isMobile = useIsMobile();

    const columns = [
        {
            title: 'Trạng thái',
            dataIndex: 'name',
            key: 'name',
            render: (name: string, record: PeriodicTaskStatus) => (
                <Space>
                    <Tag color={record.color} style={{ marginRight: 0 }}>
                        {name}
                    </Tag>
                    {record.isSystem && (
                        <Tooltip title="Trạng thái hệ thống - không xoá được, chỉ sửa tên/màu/mô tả">
                            <LockOutlined style={{ color: '#faad14' }} />
                        </Tooltip>
                    )}
                </Space>
            ),
        },
        {
            title: 'Mã (code)',
            dataIndex: 'code',
            key: 'code',
            width: 160,
            render: (code: string) => <Text code>{code}</Text>,
        },
        {
            title: 'Mô tả',
            dataIndex: 'description',
            key: 'description',
            ellipsis: true,
            render: (desc?: string) => desc || <Text type="secondary">-</Text>,
        },
        {
            title: (
                <Space size={4}>
                    Tính % hoàn thành
                    <Tooltip title="Task ở trạng thái này có tính vào TỬ SỐ % rollup không">
                        <InfoCircleOutlined style={{ color: '#8c8c8c' }} />
                    </Tooltip>
                </Space>
            ),
            dataIndex: 'isDoneState',
            key: 'isDoneState',
            width: 150,
            render: (v: boolean) => (v ? <Tag color="success">Hoàn thành</Tag> : <Tag>Chưa tính</Tag>),
        },
        {
            title: (
                <Space size={4}>
                    Tình trạng
                    <Tooltip title="Chữ hiện ở cột TÌNH TRẠNG của bảng Task khi Task ở trạng thái này. 'Tự động' = theo deadline (Trong hạn / Quá deadline / Quá hạn N ngày).">
                        <InfoCircleOutlined style={{ color: '#8c8c8c' }} />
                    </Tooltip>
                </Space>
            ),
            dataIndex: 'stateLabel',
            key: 'stateLabel',
            width: 160,
            render: (v: string | null, record: PeriodicTaskStatus) =>
                v ? (
                    <Tag color={record.stateColor || record.color} style={{ marginRight: 0 }}>{v}</Tag>
                ) : (
                    <Tooltip title="Trong hạn / Quá deadline / Quá hạn N ngày">
                        <Tag style={{ marginRight: 0 }}>{record.isDoneState ? 'Tự động: Đã xong' : 'Tự động theo deadline'}</Tag>
                    </Tooltip>
                ),
        },
        {
            title: (
                <Space size={4}>
                    Quá Deadline = hết hạn
                    <Tooltip title="Bật = Task ở trạng thái này mà quá Deadline thì cột Tình trạng tự hiện 'Quá deadline / Quá hạn N ngày' (đè lên Tình trạng cấu hình), hệ thống tự đánh dấu quá hạn và bộ lọc 'Chỉ Task quá hạn' có tính.">
                        <InfoCircleOutlined style={{ color: '#8c8c8c' }} />
                    </Tooltip>
                </Space>
            ),
            dataIndex: 'isOverdueTracked',
            key: 'isOverdueTracked',
            width: 150,
            render: (v: boolean) => (v ? <Tag color="volcano">Có tính</Tag> : <Text type="secondary">Không</Text>),
        },
        {
            title: 'Ghi log giờ',
            dataIndex: 'isTimeTracked',
            key: 'isTimeTracked',
            width: 110,
            render: (v: boolean, record: PeriodicTaskStatus) =>
                v ? <Tag color="geekblue">Bật</Tag> : record.isDoneState ? <Tag color="geekblue">Tự động</Tag> : <Text type="secondary">Tắt</Text>,
        },
        {
            title: 'Đang dùng',
            dataIndex: 'inUseCount',
            key: 'inUseCount',
            width: 100,
            render: (count: number) => (count > 0 ? <Tag color="blue">{count} Task</Tag> : <Text type="secondary">0</Text>),
        },
        {
            title: 'Thứ tự hiển thị',
            dataIndex: 'sortOrder',
            key: 'sortOrder',
            width: 140,
        },
        ...((canManage || canDelete)
            ? [
                {
                    title: 'Thao tác',
                    key: 'action',
                    width: 200,
                    render: (_: any, record: PeriodicTaskStatus) => (
                        <Space>
                            {canManage && (
                                <Button size="small" icon={<EditOutlined />} onClick={() => openEditModal(record)}>
                                    Sửa
                                </Button>
                            )}
                            {canDelete && !record.isSystem && (
                                <Button
                                    size="small"
                                    danger
                                    icon={<DeleteOutlined />}
                                    onClick={() => openDeleteModal(record)}
                                >
                                    Xoá
                                </Button>
                            )}
                        </Space>
                    ),
                },
            ]
            : []),
    ];

    return (
        <div style={{ padding: 24 }}>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 16,
                    flexWrap: 'wrap',
                    gap: 12,
                }}
            >
                <div>
                    <Title level={4} style={{ margin: 0 }}>
                        Quản lý Trạng thái Công việc định kỳ
                    </Title>
                    {/* Mô tả dài: mobile thu gọn 2 dòng + "Xem thêm". */}
                    <Paragraph type="secondary" style={{ margin: 0 }} ellipsis={isMobile ? { rows: 2, expandable: 'collapsible', symbol: (open: boolean) => (open ? 'Thu gọn' : 'Xem thêm') } : false}>
                        Danh sách trạng thái hiển thị trong dropdown "Trạng thái" khi thêm/sửa Công việc định kỳ. 3
                        trạng thái hệ thống mặc định (Chưa hoàn thành/Hoàn thành/Không hoàn thành) chỉ sửa được tên/
                        màu/mô tả, không xoá được. Trạng thái tuỳ chỉnh có thể xoá, nhưng nếu đang có Task dùng sẽ
                        cần chọn trạng thái thay thế để chuyển dữ liệu trước khi xoá.
                    </Paragraph>
                </div>
                {canManage && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal} block={isMobile}>
                        Thêm trạng thái mới
                    </Button>
                )}
            </div>

            <ListFilterBar
                searchValue={searchText}
                onSearchChange={setSearchText}
                searchPlaceholder="Tìm theo tên hoặc mã trạng thái..."
                dropdowns={[
                    {
                        key: 'isSystem',
                        placeholder: 'Loại',
                        value: filterIsSystem,
                        onChange: setFilterIsSystem,
                        options: [
                            { value: true, label: <Tag color="gold" style={{ marginInlineEnd: 0 }}>Hệ thống</Tag> },
                            { value: false, label: <Tag style={{ marginInlineEnd: 0 }}>Tuỳ chỉnh</Tag> },
                        ],
                    },
                ]}
            />

            {isMobile ? (
                // Mobile: mỗi trạng thái 1 thẻ - đủ thông tin của 9 cột bảng, có nhãn, nút Sửa/Xoá to rõ (trước: bảng cuộn ngang).
                <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                    {!isLoading && filteredStatuses.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có trạng thái nào" />}
                    {filteredStatuses.map((record) => {
                        const field = (label: string, node: React.ReactNode) => (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '3px 0' }}>
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    {label}
                                </Text>
                                <span>{node}</span>
                            </div>
                        );
                        return (
                            <Card key={record.id} size="small" loading={isLoading}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                                    <Space size={6}>
                                        <Tag color={record.color} style={{ marginRight: 0 }}>
                                            {record.name}
                                        </Tag>
                                        {record.isSystem && <LockOutlined style={{ color: '#faad14' }} />}
                                    </Space>
                                    {record.code && <Text code>{record.code}</Text>}
                                </div>
                                {record.description && (
                                    <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 6 }} ellipsis={{ rows: 2 }}>
                                        {record.description}
                                    </Paragraph>
                                )}
                                {field('Tính % hoàn thành', record.isDoneState ? <Tag color="success" style={{ marginInlineEnd: 0 }}>Hoàn thành</Tag> : <Tag style={{ marginInlineEnd: 0 }}>Chưa tính</Tag>)}
                                {field('Tình trạng', record.stateLabel ? <Tag color={record.stateColor || record.color} style={{ marginRight: 0 }}>{record.stateLabel}</Tag> : <Tag style={{ marginRight: 0 }}>{record.isDoneState ? 'Tự động: Đã xong' : 'Tự động theo deadline'}</Tag>)}
                                {field('Quá Deadline = hết hạn', record.isOverdueTracked ? <Tag color="volcano" style={{ marginRight: 0 }}>Có tính</Tag> : <Text type="secondary">Không</Text>)}
                                {field('Ghi log giờ', record.isTimeTracked ? <Tag color="geekblue" style={{ marginRight: 0 }}>Bật</Tag> : record.isDoneState ? <Tag color="geekblue" style={{ marginRight: 0 }}>Tự động</Tag> : <Text type="secondary">Tắt</Text>)}
                                {field('Đang dùng', record.inUseCount > 0 ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>{record.inUseCount} Task</Tag> : <Text type="secondary">0</Text>)}
                                {field('Thứ tự hiển thị', record.sortOrder)}
                                {(canManage || (canDelete && !record.isSystem)) && (
                                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                                        {canManage && (
                                            <Button style={{ flex: 1 }} icon={<EditOutlined />} onClick={() => openEditModal(record)}>
                                                Sửa
                                            </Button>
                                        )}
                                        {canDelete && !record.isSystem && (
                                            <Button style={{ flex: 1 }} danger icon={<DeleteOutlined />} onClick={() => openDeleteModal(record)}>
                                                Xoá
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </Card>
                        );
                    })}
                </Space>
            ) : (
            <Table
                rowKey="id"
                loading={isLoading}
                columns={columns}
                dataSource={filteredStatuses}
                pagination={false}
                scroll={{ x: 'max-content' }}
            />
            )}

            {/* Modal Thêm/Sửa */}
            <Modal
                title={editingStatus ? `Sửa trạng thái "${editingStatus.name}"` : 'Thêm trạng thái mới'}
                open={modalOpen}
                onCancel={() => setModalOpen(false)}
                onOk={handleSubmit}
                confirmLoading={createMutation.isPending || updateMutation.isPending}
            >
                {editingStatus?.isSystem && (
                    <Alert
                        type="info"
                        showIcon
                        style={{ marginBottom: 16 }}
                        title="Đây là trạng thái hệ thống - chỉ sửa được tên/màu/mô tả/thứ tự/cấu hình rollup, mã (code) giữ nguyên."
                    />
                )}
                <Form form={form} layout="vertical">
                    <Form.Item
                        name="code"
                        label="Mã trạng thái (code)"
                        tooltip="Giá trị THẬT lưu vào dữ liệu Công việc định kỳ - không đổi được sau khi tạo"
                        rules={[
                            { required: true, message: 'Vui lòng nhập mã trạng thái' },
                            {
                                pattern: /^[a-z0-9_]+$/,
                                message: 'Chỉ chữ thường, số và dấu gạch dưới (vd: in_review)',
                            },
                            { max: 50, message: 'Mã trạng thái tối đa 50 ký tự' },
                        ]}
                    >
                        <Input placeholder="vd: in_review" disabled={!!editingStatus} />
                    </Form.Item>
                    <Form.Item
                        name="name"
                        label="Tên hiển thị"
                        rules={[
                            { required: true, message: 'Vui lòng nhập tên trạng thái' },
                            { max: 100, message: 'Tên trạng thái tối đa 100 ký tự' },
                        ]}
                    >
                        <Input placeholder="Ví dụ: Đang xem xét" />
                    </Form.Item>
                    <Form.Item
                        name="description"
                        label="Mô tả"
                        rules={[{ max: 255, message: 'Mô tả tối đa 255 ký tự' }]}
                    >
                        <Input.TextArea placeholder="Ghi chú ngắn về ý nghĩa trạng thái này (không bắt buộc)" rows={2} />
                    </Form.Item>
                    <Form.Item
                        name="color"
                        label="Màu hiển thị"
                        rules={[{ required: true, message: 'Vui lòng chọn màu' }]}
                        getValueFromEvent={(color) =>
                            typeof color === 'string' ? color : color?.toHexString?.() ?? color
                        }
                    >
                        <ColorPicker showText format="hex" />
                    </Form.Item>
                    <Form.Item
                        name="stateAuto"
                        label="Tình trạng tự động theo deadline"
                        valuePropName="checked"
                        tooltip="Chỉ bật cho vài trạng thái đặc biệt (vd 'Chưa hoàn thành', 'Đang làm'): cột TÌNH TRẠNG tự hiện Trong hạn / Quá deadline / Quá hạn N ngày. Tắt = luôn hiện đúng chữ bạn đặt bên dưới (vd 'Xem xét' -> 'Đang xem xét')."
                    >
                        <Switch />
                    </Form.Item>
                    <Form.Item noStyle shouldUpdate={(a, b) => a.stateAuto !== b.stateAuto || a.color !== b.color || a.stateLabel !== b.stateLabel || a.stateColor !== b.stateColor}>
                        {({ getFieldValue }) =>
                            getFieldValue('stateAuto') ? null : (
                                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                                    <Form.Item
                                        name="stateLabel"
                                        label="Tình trạng hiển thị"
                                        style={{ flex: 1 }}
                                        rules={[
                                            { required: true, whitespace: true, message: 'Nhập tình trạng (vd: Đang xem xét) hoặc bật "tự động theo deadline"' },
                                            { max: 100, message: 'Tối đa 100 ký tự' },
                                        ]}
                                        extra={
                                            <span>
                                                Xem trước:{' '}
                                                <Tag color={getFieldValue('stateColor') || getFieldValue('color')} style={{ marginInlineEnd: 0 }}>
                                                    {getFieldValue('stateLabel')?.trim() || '...'}
                                                </Tag>
                                            </span>
                                        }
                                    >
                                        <Input placeholder="vd: Đang xem xét" maxLength={100} />
                                    </Form.Item>
                                    <Form.Item
                                        name="stateColor"
                                        label="Màu tình trạng"
                                        tooltip="Để trống = dùng màu của trạng thái"
                                        getValueFromEvent={(color) =>
                                            color == null ? null : typeof color === 'string' ? color : color?.toHexString?.() ?? null
                                        }
                                    >
                                        <ColorPicker showText format="hex" allowClear />
                                    </Form.Item>
                                </div>
                            )
                        }
                    </Form.Item>
                    <Form.Item name="sortOrder" label="Thứ tự hiển thị (số nhỏ hơn hiện trước)">
                        <InputNumber style={{ width: '100%' }} min={0} placeholder="0" />
                    </Form.Item>
                    <Form.Item
                        name="isDoneState"
                        label="Tính là Hoàn thành (cho % rollup)"
                        valuePropName="checked"
                        tooltip="Bật nếu Task ở trạng thái này được tính là ĐÃ XONG khi tính % hoàn thành theo phòng ban/kỳ (Phase 2)"
                    >
                        <Switch />
                    </Form.Item>
                    <Form.Item
                        name="isExcludedFromRollup"
                        label="Loại khỏi % rollup"
                        valuePropName="checked"
                        tooltip="Bật nếu Task ở trạng thái này KHÔNG được tính vào cả tử số lẫn mẫu số % rollup (vd trạng thái 'Đã huỷ')"
                    >
                        <Switch />
                    </Form.Item>
                    <Form.Item
                        name="isTimeTracked"
                        label="Ghi log thời gian (giờ/phút)"
                        valuePropName="checked"
                        tooltip="Bật = mỗi lần Task chuyển SANG trạng thái này, hệ thống ghi lại ngày + giờ + phút + người đổi (vd trạng thái 'Đang làm' = lúc User nhận và bắt đầu làm). Trạng thái 'Tính là hoàn thành' LUÔN được ghi giờ, kể cả khi tắt"
                    >
                        <Switch />
                    </Form.Item>
                    <Form.Item
                        name="isOverdueTracked"
                        label="Tính là hết hạn nếu quá Deadline"
                        valuePropName="checked"
                        tooltip="Bật = Task đang ở trạng thái này mà qua Deadline thì cột TÌNH TRẠNG tự đổi sang 'Quá deadline / Quá hạn N ngày' (đè lên Tình trạng hiển thị bên trên), hệ thống tự đánh dấu quá hạn và bộ lọc 'Chỉ Task quá hạn' có tính. Mặc định bật cho 'Đang làm' (in_progress) và 'Chưa hoàn thành' (not_started). Trạng thái 'Tính là hoàn thành' không bao giờ hết hạn."
                    >
                        <Switch />
                    </Form.Item>
                </Form>
            </Modal>

            {/* Modal Xoá - kèm chọn fallback nếu đang có Task dùng */}
            <Modal
                title={`Xoá trạng thái "${deletingStatus?.name ?? ''}"?`}
                open={!!deletingStatus}
                onCancel={closeDeleteModal}
                onOk={handleConfirmDelete}
                okButtonProps={{ danger: true, disabled: needsFallback && !fallbackStatusId }}
                okText="Xoá"
                cancelText="Huỷ"
                confirmLoading={deleteMutation.isPending}
            >
                {needsFallback ? (
                    <>
                        <Alert
                            type="warning"
                            showIcon
                            style={{ marginBottom: 16 }}
                            title={`Đang có ${deletingStatus?.inUseCount} Công việc định kỳ dùng trạng thái này`}
                            description="Chọn trạng thái thay thế bên dưới - toàn bộ Task đang dùng trạng thái này sẽ được tự động chuyển sang trạng thái bạn chọn trước khi trạng thái cũ bị xoá."
                        />
                        <Text strong>Chuyển sang trạng thái:</Text>
                        <Select
                            style={{ width: '100%', marginTop: 8 }}
                            placeholder="Chọn trạng thái thay thế"
                            value={fallbackStatusId ?? undefined}
                            onChange={(value) => setFallbackStatusId(value)}
                            options={fallbackOptions.map((opt) => ({
                                value: opt.value,
                                label: (
                                    <Tag color={opt.color} style={{ marginRight: 0 }}>
                                        {opt.label}
                                    </Tag>
                                ),
                            }))}
                        />
                    </>
                ) : (
                    <Text>Không có Công việc định kỳ nào đang dùng trạng thái này. Bạn có chắc muốn xoá?</Text>
                )}
            </Modal>
        </div>
    );
}