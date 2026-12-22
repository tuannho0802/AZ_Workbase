'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Space,
  Modal,
  Form,
  Input,
  InputNumber,
  App,
  Popconfirm,
  Typography,
  ColorPicker,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
  PlusOutlined,
  EditOutlined,
  LockOutlined,
  UnlockOutlined,
  DeleteOutlined,
  LinkOutlined,
  TeamOutlined,
  CrownOutlined,
} from '@ant-design/icons';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
  useLinkCategories,
  useCreateLinkCategory,
  useUpdateLinkCategory,
  useLockLinkCategory,
  useUnlockLinkCategory,
  useDeleteLinkCategory,
  useAllLinkGroups,
  useCreateLinkGroup,
  useUpdateLinkGroup,
  useActivateLinkGroup,
  useDeactivateLinkGroup,
  useDeleteLinkGroup,
} from '@/lib/hooks/useLinkGroups';
import { LinkCategory, LinkGroup } from '@/lib/api/link-groups.api';
import { GroupManagersModal } from '@/components/link-groups/GroupManagersModal';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useAssignmentGroupUsers } from '@/lib/hooks/useAssignmentGroups';
import { SalesUserSelect, type UserOption } from '@/components/customers/SalesUserSelect';
import { PageHeader } from '@/components/common/PageHeader';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';

const { Text } = Typography;

export default function LinkGroupsAdminPage() {
  const { can, isLoading: permissionsLoading } = useMyPermissions();

  const { message } = App.useApp();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  // Khớp PERMISSIONS.md §2.4 (đối chiếu trực tiếp code 2026-08-28): CRUD
  // Category/Group đã là @Roles(ADMIN, ASSISTANT) - Manager KHÔNG có quyền
  // ghi ở module này (quyết định chốt riêng, module chưa có khái niệm
  // phòng ban gắn với Category/Group). Delete tách riêng @Roles(ADMIN) -
  // xem canDelete ở các chỗ render nút Xoá bên dưới.
  // [B6-06] deps phải có permissionsLoading + kết quả can() (xem nguon-media/page.tsx): deps cũ [user, router] không chạy
  // lại khi /my-permissions tải xong -> user thiếu quyền vẫn ở lại trang.
  const canView = can('link_groups.view');
  useEffect(() => {
    if (!permissionsLoading && user && !canView) {
      router.replace('/customers');
    }
  }, [permissionsLoading, user, canView, router]);

  const canDelete = can('link_groups.delete');
  // ⚠️ FIX BUG THẬT (rà soát UI Permission - đợt kiểm tra Tabs/component/cột):
  // trước đây các nút Sửa/Thêm nhóm/Thêm category/Khoá-Mở KHÔNG gate theo
  // permission gì - hiện ra cho mọi user có `link_groups.view` (kể cả
  // Manager, dù §2.4 đã chốt Manager KHÔNG có quyền ghi ở module này). Bấm
  // vào sẽ dính 403 từ `link_groups.manage` ở BE.
  const canManage = can('link_groups.manage');
  const isAdmin = user?.role === 'admin';
  const currentUserId = user?.id;

  const { categories, isLoading: loadingCategories } = useLinkCategories(false);
  const { groups, isLoading: loadingGroups } = useAllLinkGroups();

  // Filter áp cho CẢ bảng Category lẫn bảng Group lồng bên trong - Category
  // (nền tảng: Zalo/Facebook/Threads...) thường chỉ vài dòng nhưng vẫn cần
  // ẩn category không liên quan khi đang tìm kiếm, để không gây rối mắt.
  //
  // ⚠️ FIX BUG THẬT (báo qua ảnh chụp 2026-09-14): 2 lỗi trước đây:
  // 1. Search chỉ so khớp tên/URL của Group - gõ đúng tên Category (vd "Zalo")
  //    không tìm ra gì vì component chỉ lọc bảng Group con, không đụng tới
  //    tên Category.
  // 2. Khi search ra ít nhóm, bảng Category ngoài vẫn hiện NGUYÊN cả 4 dòng
  //    Category (kể cả category rỗng, không liên quan gì tới từ khoá) vì
  //    `dataSource={categories}` không hề lọc theo `groupSearch`/
  //    `groupStatusFilter` - chỉ bảng Group lồng bên trong (`filteredGroups`)
  //    mới bị lọc.
  //
  // Cách sửa: 1 Category được GIỮ LẠI nếu (a) chính TÊN Category khớp từ
  // khoá tìm kiếm, HOẶC (b) có ít nhất 1 Group con khớp filter. Khi (a) đúng
  // (tên Category khớp), hiện TOÀN BỘ Group con của category đó (chỉ áp
  // Trạng thái, KHÔNG áp lại điều kiện text - vì user tìm theo Category chứ
  // không phải theo tên nhóm, không nên ẩn nhóm không khớp text bên trong).
  const [groupSearch, setGroupSearch] = useState('');
  const [groupStatusFilter, setGroupStatusFilter] = useState<'active' | 'inactive' | null>(null);

  const groupMatchesStatus = (g: LinkGroup) => {
    if (groupStatusFilter === 'active' && !g.isActive) return false;
    if (groupStatusFilter === 'inactive' && g.isActive) return false;
    return true;
  };

  const groupMatchesText = (g: LinkGroup) => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return true;
    return g.name.toLowerCase().includes(q) || !!g.url?.toLowerCase().includes(q);
  };

  const categoryNameMatches = (c: LinkCategory) => {
    const q = groupSearch.trim().toLowerCase();
    return !!q && c.name.toLowerCase().includes(q);
  };

  // Danh sách Group hiển thị BÊN TRONG 1 category cụ thể - nếu tên category
  // đó đã khớp từ khoá thì bỏ qua điều kiện text (chỉ còn lọc Trạng thái).
  const groupsOfCategory = (categoryId: number) => {
    const skipTextMatch = categoryNameMatches(categories.find((c) => c.id === categoryId) as LinkCategory);
    return groups.filter(
      (g) => g.categoryId === categoryId && groupMatchesStatus(g) && (skipTextMatch || groupMatchesText(g)),
    );
  };

  const filteredCategories = useMemo(() => {
    if (!groupSearch.trim() && !groupStatusFilter) return categories;
    return categories.filter((c) => categoryNameMatches(c) || groupsOfCategory(c.id).length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, groups, groupSearch, groupStatusFilter]);

  // Tự động mở rộng (expand) toàn bộ category còn lại khi đang có filter -
  // nếu không, category dù đã lọc đúng vẫn ở trạng thái thu gọn (mặc định
  // của Table) khiến người dùng tưởng "tìm không ra gì" cho tới khi tự bấm
  // dấu "+". Khi KHÔNG filter, trả về trạng thái expand THỦ CÔNG bình
  // thường (giữ nguyên hành vi cũ).
  const [manualExpandedIds, setManualExpandedIds] = useState<number[]>([]);
  const isFilteringGroups = !!groupSearch.trim() || !!groupStatusFilter;
  const expandedCategoryIds = isFilteringGroups ? filteredCategories.map((c) => c.id) : manualExpandedIds;

  // ⚠️ SỬA (2026-09-10, theo phản hồi người dùng - "Filter ở đây check là
  // nhân viên phòng ban marketing, không check positions"): dropdown "Quản
  // lý chính" trước đây gọi thẳng `usersApi.getAllForSelect()` - hiện TẤT
  // CẢ nhân viên (kể cả Admin/Sales), không lọc gì, và vẽ bằng `<Select>`
  // trơn chỉ hiện tên - không đồng bộ với "Quản lý phụ"/"Nhân viên Content"
  // bên dưới đã đổi sang `SalesUserSelect`.
  // ⚠️ SỬA TIẾP (cùng ngày, theo xác nhận chủ dự án): LÚC ĐẦU dùng chung key
  // `marketing` (share với "Marketing phụ trách" ở form Khách hàng) - nhưng
  // chủ dự án muốn 2 dropdown này ĐỘC LẬP (sửa filter 1 bên không ảnh hưởng
  // bên kia) nên tách sang key RIÊNG `link_group_primary_manager` (seed ở
  // migration `1781200000000-AddLinkGroupManagerAssignmentConfigs.ts`, mặc
  // định = Phòng Marketing, không lọc Vị trí - Admin sửa độc lập qua trang
  // /quan-ly-phu-trach mà không đụng tới config `marketing`).
  const { users: primaryManagerCandidatesRaw } = useAssignmentGroupUsers('link_group_primary_manager');
  const primaryManagerCandidates: UserOption[] = useMemo(
    () =>
      primaryManagerCandidatesRaw.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department ?? undefined,
        position: u.position ?? undefined,
      })),
    [primaryManagerCandidatesRaw],
  );

  const createCategoryMutation = useCreateLinkCategory();
  const updateCategoryMutation = useUpdateLinkCategory();
  const lockCategoryMutation = useLockLinkCategory();
  const unlockCategoryMutation = useUnlockLinkCategory();
  const deleteCategoryMutation = useDeleteLinkCategory();

  const createGroupMutation = useCreateLinkGroup();
  const updateGroupMutation = useUpdateLinkGroup();
  const activateGroupMutation = useActivateLinkGroup();
  const deactivateGroupMutation = useDeactivateLinkGroup();
  const deleteGroupMutation = useDeleteLinkGroup();

  // [B6-02] Khoá/Mở, Ẩn/Hiện, Xoá theo dòng: 1 thao tác tại 1 thời điểm (bấm đúp = request trùng; bấm dòng khác khi
  // request trước chưa xong -> react-query v5 bỏ onSuccess/onError của lần trước -> mất toast/lỗi).
  const rowBusy =
    lockCategoryMutation.isPending ||
    unlockCategoryMutation.isPending ||
    deleteCategoryMutation.isPending ||
    activateGroupMutation.isPending ||
    deactivateGroupMutation.isPending ||
    deleteGroupMutation.isPending;
  const pendingId = (m: { isPending: boolean; variables?: number }) => (m.isPending ? m.variables : undefined);
  const togglingCategoryId = pendingId(lockCategoryMutation) ?? pendingId(unlockCategoryMutation);
  const togglingGroupId = pendingId(activateGroupMutation) ?? pendingId(deactivateGroupMutation);
  const deletingCategoryId = pendingId(deleteCategoryMutation);
  const deletingGroupId = pendingId(deleteGroupMutation);

  // ── Modal Category ──
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<LinkCategory | null>(null);
  const [categoryForm] = Form.useForm();

  const openCreateCategory = () => {
    setEditingCategory(null);
    categoryForm.resetFields();
    categoryForm.setFieldsValue({ color: '#1677ff' });
    setCategoryModalOpen(true);
  };

  const openEditCategory = (category: LinkCategory) => {
    setEditingCategory(category);
    categoryForm.setFieldsValue({
      name: category.name,
      color: category.color,
      sortOrder: category.sortOrder,
    });
    setCategoryModalOpen(true);
  };

  const handleSubmitCategory = async () => {
    try {
      const values = await categoryForm.validateFields();
      if (editingCategory) {
        updateCategoryMutation.mutate(
          { id: editingCategory.id, data: values },
          {
            onSuccess: () => {
              message.success('Đã cập nhật category');
              setCategoryModalOpen(false);
            },
            onError: (err: any) => message.error(err?.response?.data?.message || 'Cập nhật thất bại'),
          },
        );
      } else {
        createCategoryMutation.mutate(values, {
          onSuccess: () => {
            message.success('Đã thêm category mới');
            setCategoryModalOpen(false);
          },
          onError: (err: any) => message.error(err?.response?.data?.message || 'Thêm category thất bại'),
        });
      }
    } catch {
      // lỗi validate form - antd tự hiển thị
    }
  };

  const handleToggleLockCategory = (category: LinkCategory) => {
    if (rowBusy) return;
    const mutation = category.isLocked ? unlockCategoryMutation : lockCategoryMutation;
    mutation.mutate(category.id, {
      onSuccess: () => message.success(category.isLocked ? 'Đã mở khoá' : 'Đã khoá category'),
      onError: (err: any) => message.error(err?.response?.data?.message || 'Thao tác thất bại'),
    });
  };

  const handleDeleteCategory = (category: LinkCategory) => {
    if (rowBusy) return;
    deleteCategoryMutation.mutate(category.id, {
      onSuccess: () => message.success(`Đã xoá category "${category.name}"`),
      onError: (err: any) => message.error(err?.response?.data?.message || 'Xoá thất bại'),
    });
  };

  // ── Modal Group ──
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<LinkGroup | null>(null);
  const [groupCategoryId, setGroupCategoryId] = useState<number | null>(null);
  const [groupForm] = Form.useForm();

  const openCreateGroup = (categoryId: number) => {
    setEditingGroup(null);
    setGroupCategoryId(categoryId);
    groupForm.resetFields();
    setGroupModalOpen(true);
  };

  const openEditGroup = (group: LinkGroup) => {
    setEditingGroup(group);
    setGroupCategoryId(group.categoryId);
    groupForm.setFieldsValue({
      name: group.name,
      url: group.url,
      sortOrder: group.sortOrder,
      primaryManagerId: group.primaryManager?.id ?? null,
    });
    setGroupModalOpen(true);
  };

  // ── Modal xem/quản lý Quản lý phụ của 1 nhóm ──
  const [managingGroup, setManagingGroup] = useState<{ id: number; name: string } | null>(null);

  const handleSubmitGroup = async () => {
    try {
      const values = await groupForm.validateFields();
      if (editingGroup) {
        updateGroupMutation.mutate(
          { id: editingGroup.id, data: values },
          {
            onSuccess: () => {
              message.success('Đã cập nhật nhóm');
              setGroupModalOpen(false);
            },
            onError: (err: any) => message.error(err?.response?.data?.message || 'Cập nhật thất bại'),
          },
        );
      } else if (groupCategoryId) {
        createGroupMutation.mutate(
          { ...values, categoryId: groupCategoryId },
          {
            onSuccess: () => {
              message.success('Đã thêm nhóm mới');
              setGroupModalOpen(false);
            },
            onError: (err: any) => message.error(err?.response?.data?.message || 'Thêm nhóm thất bại'),
          },
        );
      }
    } catch {
      // lỗi validate form - antd tự hiển thị
    }
  };

  const handleToggleActiveGroup = (group: LinkGroup) => {
    if (rowBusy) return;
    const mutation = group.isActive ? deactivateGroupMutation : activateGroupMutation;
    mutation.mutate(group.id, {
      onSuccess: () => message.success(group.isActive ? 'Đã ẩn nhóm' : 'Đã hiện lại nhóm'),
      onError: (err: any) => message.error(err?.response?.data?.message || 'Thao tác thất bại'),
    });
  };

  const handleDeleteGroup = (group: LinkGroup) => {
    if (rowBusy) return;
    deleteGroupMutation.mutate(group.id, {
      onSuccess: () => message.success(`Đã xoá nhóm "${group.name}"`),
      onError: (err: any) => message.error(err?.response?.data?.message || 'Xoá thất bại'),
    });
  };

  const someGroupCanSeeManagers = (groups || []).some(
    (group) =>
      isAdmin ||
      group.primaryManagerId === currentUserId ||
      (group.secondaryManagers ?? []).some((m) => m.user.id === currentUserId) ||
      // ⚠️ BỔ SUNG: Nhân viên Content cũng được xem Modal "Quản lý chính/
      // phụ & Nhân viên Content" của đúng nhóm mình tham gia - khớp
      // `LinkGroupAccessHelper.canManage()` (BE) đã nhận thêm tham số
      // `contentStaffUserIds`.
      (group.contentStaff ?? []).some((m) => m.user.id === currentUserId)
  );

  const groupColumns = [
    {
      title: 'Tên nhóm',
      dataIndex: 'name',
      key: 'name',
    },
    {
      title: 'URL',
      dataIndex: 'url',
      key: 'url',
      render: (url: string) => (
        <a href={url} target="_blank" rel="noopener noreferrer">
          <LinkOutlined /> {url}
        </a>
      ),
    },
    {
      title: 'Thứ tự',
      dataIndex: 'sortOrder',
      key: 'sortOrder',
      width: 90,
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 130,
      render: (_: any, group: LinkGroup) =>
        !group.isActive ? <Tag color="red">Đang ẩn</Tag> : <Tag color="green">Đang hiện</Tag>,
    },
    {
      title: 'Quản lý chính/phụ',
      key: 'managers',
      width: 220,
      render: (_: any, group: LinkGroup) => (
        <Space size={4} wrap>
          {group.primaryManager ? (
            <Tag color="gold" icon={<CrownOutlined />}>
              {group.primaryManager.name}
            </Tag>
          ) : (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Chưa gán chính
            </Text>
          )}
          {(group.secondaryManagers?.length ?? 0) > 0 && (
            <Tag color="blue">+{group.secondaryManagers!.length} phụ</Tag>
          )}
        </Space>
      ),
    },
    {
      title: 'Nhân viên Content',
      key: 'contentStaff',
      width: 160,
      render: (_: any, group: LinkGroup) =>
        (group.contentStaff?.length ?? 0) > 0 ? (
          <Tag color="purple" icon={<EditOutlined />}>
            {group.contentStaff!.length} người
          </Tag>
        ) : (
          <Text type="secondary" style={{ fontSize: 12 }}>
            Chưa có
          </Text>
        ),
    },
    ...((canManage || canDelete || someGroupCanSeeManagers) ? [{
      title: 'Thao tác',
      key: 'action',
      width: 320,
      render: (_: any, group: LinkGroup) => {
        // Nút "Quản lý phụ" mở GroupManagersModal - BE (`getManagers()`,
        // LinkGroupAccessHelper.canManage()) chỉ cho admin/chính quản lý
        // chính/chính quản lý phụ CỦA ĐÚNG NHÓM ĐÓ xem, KHÁC hẳn permission
        // chung `link_groups.manage` (đây là quyền theo TỪNG resource cụ
        // thể - ngoại lệ có chủ đích, xem PERMISSIONS.md mục 1.6, giống hệt
        // cách GroupManagersModal.tsx tự tính `canEdit`). Trước đây nút này
        // hiện cho MỌI người có `link_groups.view` (vd 1 Manager không liên
        // quan gì tới nhóm này) - bấm vào Modal fetch `getManagers()` sẽ
        // dính 403 ngay, không phải bug permission chung mà là thiếu check
        // theo resource - phải tính riêng ở đây, không thể dùng `can()`.
        const isPrimaryOfThisGroup = group.primaryManagerId === currentUserId;
        const isSecondaryOfThisGroup = (group.secondaryManagers ?? []).some(
          (m) => m.user.id === currentUserId,
        );
        const isContentStaffOfThisGroup = (group.contentStaff ?? []).some(
          (m) => m.user.id === currentUserId,
        );
        const canSeeManagers =
          isAdmin || isPrimaryOfThisGroup || isSecondaryOfThisGroup || isContentStaffOfThisGroup;

        return (
          <Space>
            {canManage && (
              <Button size="small" icon={<EditOutlined />} onClick={() => openEditGroup(group)}>
                Sửa
              </Button>
            )}
            {canSeeManagers && (
              <Button
                size="small"
                icon={<TeamOutlined />}
                onClick={() => setManagingGroup({ id: group.id, name: group.name })}
              >
                Quản lý phụ / Content
              </Button>
            )}
            {canManage && (
              <Button
                size="small"
                loading={togglingGroupId === group.id}
                disabled={rowBusy && togglingGroupId !== group.id}
                onClick={() => handleToggleActiveGroup(group)}
              >
                {group.isActive ? 'Ẩn' : 'Hiện lại'}
              </Button>
            )}
            {canDelete && (
              <Popconfirm
                title={`Xoá nhóm "${group.name}"?`}
                description="Chỉ xoá được nếu chưa có khách hàng nào có dữ liệu join gắn với nhóm này."
                onConfirm={() => handleDeleteGroup(group)}
              >
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  loading={deletingGroupId === group.id}
                  disabled={rowBusy && deletingGroupId !== group.id}
                >
                  Xoá
                </Button>
              </Popconfirm>
            )}
          </Space>
        );
      },
    }] : []),
  ];

  const categoryColumns = [
    {
      title: 'Category (nền tảng)',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: LinkCategory) => <Tag color={record.color}>{name}</Tag>,
    },
    {
      title: 'Số nhóm',
      key: 'groupCount',
      width: 100,
      render: (_: any, record: LinkCategory) => groupsOfCategory(record.id).length,
    },
    {
      title: 'Thứ tự',
      dataIndex: 'sortOrder',
      key: 'sortOrder',
      width: 90,
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 130,
      render: (_: any, record: LinkCategory) =>
        record.isLocked ? <Tag color="red">Đã khoá</Tag> : <Tag color="green">Đang mở</Tag>,
    },
    ...((canManage || canDelete) ? [{
      title: 'Thao tác',
      key: 'action',
      width: 340,
      render: (_: any, record: LinkCategory) => (
        <Space>
          {canManage && (
            <>
              <Button size="small" icon={<PlusOutlined />} onClick={() => openCreateGroup(record.id)}>
                Thêm nhóm
              </Button>
              <Button size="small" icon={<EditOutlined />} onClick={() => openEditCategory(record)}>
                Sửa
              </Button>
              <Button
                size="small"
                icon={record.isLocked ? <UnlockOutlined /> : <LockOutlined />}
                loading={togglingCategoryId === record.id}
                disabled={rowBusy && togglingCategoryId !== record.id}
                onClick={() => handleToggleLockCategory(record)}
              >
                {record.isLocked ? 'Mở khoá' : 'Khoá'}
              </Button>
            </>
          )}
          {canDelete && (
            <Popconfirm
              title={`Xoá category "${record.name}"?`}
              description="Chỉ xoá được nếu chưa có nhóm nào thuộc category này."
              onConfirm={() => handleDeleteCategory(record)}
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={deletingCategoryId === record.id}
                disabled={rowBusy && deletingCategoryId !== record.id}
              >
                Xoá
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    }] : []),
  ];

  return (
    <div style={{ padding: 24 }}>
      <PageHeader
        title="Quản lý nhóm liên kết (Zalo/Facebook/Threads...)"
        description={<>Category là nền tảng (Zalo, Facebook, Instagram, Threads...). Mỗi Category có nhiều Group (nhóm cụ thể, mỗi nhóm 1 URL riêng). Tên Category nên đặt TRÙNG với tên trong "Quản lý nguồn" để checklist "đã join nhóm" tự lọc đúng khi thêm khách hàng theo nguồn tương ứng.</>}
        extra={
          <>
            {canManage && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreateCategory}>
                Thêm category mới
              </Button>
            )}
          </>
        }
      />

      <ListFilterBar
        searchValue={groupSearch}
        onSearchChange={setGroupSearch}
        searchPlaceholder="Tìm nhóm theo tên hoặc URL..."
        dropdowns={[
          {
            key: 'groupStatus',
            placeholder: 'Trạng thái nhóm',
            value: groupStatusFilter ?? undefined,
            onChange: (v) => setGroupStatusFilter(v ?? null),
            options: [
              { value: 'active', label: <Tag color="green" style={{ marginInlineEnd: 0 }}>Đang hiện</Tag> },
              { value: 'inactive', label: <Tag color="red" style={{ marginInlineEnd: 0 }}>Đang ẩn</Tag> },
            ],
          },
        ]}
      />

      <ResponsiveTable
        rowKey="id"
        loading={loadingCategories || loadingGroups}
        columns={categoryColumns}
        dataSource={filteredCategories}
        pagination={false}
        expandable={{
          expandedRowKeys: expandedCategoryIds,
          onExpandedRowsChange: (keys) => setManualExpandedIds(keys as number[]),
          expandedRowRender: (record: LinkCategory) => (
            <ResponsiveTable
              rowKey="id"
              size="small"
              columns={groupColumns}
              dataSource={groupsOfCategory(record.id)}
              pagination={false}
              locale={{ emptyText: 'Chưa có nhóm nào - bấm "Thêm nhóm" ở dòng category để tạo mới' }}
            />
          ),
        }}
      />

      <Modal
        title={editingCategory ? `Sửa category "${editingCategory.name}"` : 'Thêm category mới'}
        open={categoryModalOpen}
        onCancel={() => setCategoryModalOpen(false)}
        onOk={handleSubmitCategory}
        confirmLoading={createCategoryMutation.isPending || updateCategoryMutation.isPending}
      >
        <Form form={categoryForm} layout="vertical">
          <Form.Item
            name="name"
            label="Tên category"
            rules={[
              { required: true, message: 'Vui lòng nhập tên category' },
              { max: 100, message: 'Tên tối đa 100 ký tự' },
            ]}
          >
            <Input placeholder="Ví dụ: Zalo" />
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
          <Form.Item name="sortOrder" label="Thứ tự hiển thị (số nhỏ hơn hiện trước)">
            <InputNumber style={{ width: '100%' }} min={0} placeholder="0" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editingGroup ? `Sửa nhóm "${editingGroup.name}"` : 'Thêm nhóm mới'}
        open={groupModalOpen}
        onCancel={() => setGroupModalOpen(false)}
        onOk={handleSubmitGroup}
        confirmLoading={createGroupMutation.isPending || updateGroupMutation.isPending}
      >
        <Form form={groupForm} layout="vertical">
          <Form.Item
            name="name"
            label="Tên nhóm"
            rules={[
              { required: true, message: 'Vui lòng nhập tên nhóm' },
              { max: 255, message: 'Tên tối đa 255 ký tự' },
            ]}
          >
            <Input placeholder="Ví dụ: Nhóm Zalo Sales Hà Nội" />
          </Form.Item>
          <Form.Item
            name="url"
            label="URL nhóm"
            rules={[
              { required: true, message: 'Vui lòng nhập URL' },
              { type: 'url', message: 'URL không hợp lệ' },
            ]}
          >
            <Input placeholder="https://zalo.me/g/abcxyz" />
          </Form.Item>
          <Form.Item name="sortOrder" label="Thứ tự hiển thị trong category">
            <InputNumber style={{ width: '100%' }} min={0} placeholder="0" />
          </Form.Item>
          <Form.Item
            name="primaryManagerId"
            label="Quản lý chính"
            tooltip="Người chịu trách nhiệm chính cho nhóm này - chỉ admin gán/đổi được. Có thể thêm nhiều Quản lý phụ sau khi tạo, qua nút 'Quản lý phụ'. Danh sách lọc theo cấu hình 'Quản lý chính - Nhóm liên kết' ở trang Quản lý phụ trách."
          >
            <SalesUserSelect
              placeholder="Chưa gán ai làm Quản lý chính"
              users={primaryManagerCandidates}
              hidePreviewCard
            />
          </Form.Item>
        </Form>
      </Modal>

      <GroupManagersModal
        open={!!managingGroup}
        onClose={() => setManagingGroup(null)}
        groupId={managingGroup?.id ?? null}
        groupName={managingGroup?.name}
      />
    </div>
  );
}