'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Drawer, 
  Tabs, 
  Space, 
  Typography, 
  Button, 
  Spin, 
  App
} from 'antd';
import { 
  TeamOutlined, 
  ReloadOutlined,
  InfoCircleOutlined,
  FileTextOutlined,
  DollarOutlined,
  MinusCircleOutlined,
  UsergroupAddOutlined,
  ApartmentOutlined,
  HistoryOutlined
} from '@ant-design/icons';
import { Customer, CustomerNote } from '@/lib/types/customer.types';
import { useAuthStore } from '@/lib/stores/auth.store';
import { customersApi } from '@/lib/api/customers.api';
import { useMyHiddenElements } from '@/lib/hooks/useUiVisibility';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { CustomerDepositTable } from './CustomerDepositTable';
import { CustomerInfoTab } from './CustomerInfoTab';
import { CustomerNotesTab } from './CustomerNotesTab';
import { CustomerAssignmentsTab } from './CustomerAssignmentsTab';
import { CustomerGroupMembershipsTab } from './CustomerGroupMembershipsTab';
import { DepositForm } from './DepositForm';
import { WithdrawalForm } from './WithdrawalForm';
import { CustomerWithdrawalTable } from './CustomerWithdrawalTable';
import { CustomerFinanceSummary } from './CustomerFinanceSummary';
import { CustomerForm } from './CustomerForm';
import { CustomerHistoryTab } from './CustomerHistoryTab';

// const { TabPane } = Tabs; // Removed for antd 5.x items prop
const { Text } = Typography;

interface CustomerDetailDrawerProps {
  open: boolean;
  customerId: number | null;
  onClose: () => void;
  onUpdate?: () => void;
  /** CLICK-DRAWER-01: mở từ trong 1 Modal thống kê -> đặt cao hơn Modal (1000) để Drawer nằm trên, đóng Drawer là thấy lại Modal. */
  zIndex?: number;
}

export const CustomerDetailDrawer = ({ open, customerId, onClose, onUpdate, zIndex }: CustomerDetailDrawerProps) => {
  const [loading, setLoading] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [activeTab, setActiveTab] = useState('info');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { message } = App.useApp();
  const [depositRefreshTrigger, setDepositRefreshTrigger] = useState(0);
  // [W4] Rút tiền: trigger riêng cho bảng phiếu rút + trigger chung cho 3 chỉ số (đổi khi thêm/xoá phiếu NẠP hoặc RÚT).
  const [withdrawalRefreshTrigger, setWithdrawalRefreshTrigger] = useState(0);
  const [financeRefreshTrigger, setFinanceRefreshTrigger] = useState(0);
  // Bấm "Làm mới" ở đầu Drawer -> dựng lại tab Lịch sử cập nhật (tải lại log mới nhất).
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const { can } = useMyPermissions();

  // ⚠️ FIX BUG THẬT: các tab "Nạp tiền"/"Gán data"/"Nhóm" trước đây LUÔN
  // render cứng trong mảng `items` bên dưới - component này CHƯA BAO GIỜ
  // gọi `useMyHiddenElements('customers')`, nên dù Admin đã cấu hình ẩn
  // `tab:deposits`/`tab:assignments`/`tab:groups` qua Position/Department
  // override (trang /vi-tri, PositionVisibilityDrawer.tsx), rule đó KHÔNG
  // có tác dụng gì ở đây - Employee/role bị ẩn vẫn thấy đủ cả 3 tab. BE đã
  // strip đúng field (`stripHiddenCustomerFields`) nhưng đó chỉ áp dụng cho
  // `field:*` (dữ liệu trên object Customer), còn `tab:*` được BE ghi chú
  // rõ là "ẩn THUẦN Ở FE" (xem CUSTOMER_ELEMENT_KEYS) - phần FE đó bị bỏ sót.
  const { hiddenKeys } = useMyHiddenElements('customers');
  const isTabHidden = (elementKey: string) => hiddenKeys.includes(elementKey);
  // [W4] 3 chỉ số đầu Drawer lộ số tiền NẠP + RÚT -> chỉ hiện khi Admin KHÔNG ẩn tab:deposits lẫn tab:withdrawals.
  const hideFinanceSummary = isTabHidden('tab:deposits') || isTabHidden('tab:withdrawals');

  // [AGENT] FIX đồng bộ ghi chú: đếm thứ tự request để CHỈ áp dụng response của
  // lần fetch MỚI NHẤT. Trước đây fetch chậm (vd lúc mở drawer) về SAU fetch
  // refetch-sau-khi-thêm-ghi-chú sẽ ghi đè state bằng dữ liệu cũ (chưa có note).
  const fetchSeqRef = useRef(0);
  const currentUser = useAuthStore((s) => s.user);

  const fetchDetail = useCallback(async () => {
    if (!customerId) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const data = await customersApi.getCustomer(customerId);
      if (seq !== fetchSeqRef.current) return; // response cũ -> bỏ
      setCustomer(data);
    } catch {
      if (seq !== fetchSeqRef.current) return;
      // ⚠️ FIX BUG THẬT (2026-09-22): trước đây gọi `onClose()` ở đây - dù chỉ
      // 1 lần fetch/refetch (vd bấm "Làm mới", hoặc 1 API phụ trong Drawer)
      // lỗi thoáng qua (network blip, 401 đang refresh token...), `onClose`
      // của Drawer ở `customers/page.tsx` KHÔNG chỉ đóng Drawer mà còn gọi
      // `clearFocus()` - xoá luôn highlight "mục tiêu" đến từ thông báo. Hệ
      // quả: đang xem đúng khách hàng từ thông báo, gặp 1 lỗi mạng thoáng
      // qua là Drawer tự đóng + mất sạch highlight mà người dùng không hề
      // chủ động đóng gì cả - đúng nguyên nhân hàng bị mất viền cam dù data-
      // row-key vẫn khớp, dù không hề bấm đóng Drawer. Chỉ báo lỗi, KHÔNG tự
      // đóng Drawer - để người dùng tự bấm "Làm mới" thử lại hoặc tự đóng.
      message.error('Không thể lấy thông tin khách hàng');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
    // [AGENT] OLD deps: [customerId, message, onClose] - `onClose` KHÔNG được dùng
    // trong hàm, nhưng parent truyền arrow inline nên đổi identity mỗi render ->
    // useEffect bên dưới refetch liên tục mỗi lần parent render lại.
  }, [customerId, message]);

  useEffect(() => {
    if (open && customerId) {
      fetchDetail();
    } else {
      setCustomer(null);
      setActiveTab('info');
      setIsModalOpen(false);
    }
  }, [open, customerId, fetchDetail]);

  const handleNoteAdded = (created?: CustomerNote) => {
    // [AGENT] Optimistic: hiện NGAY ghi chú vừa tạo (dùng response của POST) thay vì
    // chờ refetch cả customer (nặng: join deposits/assignments...) - tránh khoảng
    // trống user thấy toast "Đã thêm" nhưng danh sách vẫn "Chưa có ghi chú nào".
    if (created) {
      setCustomer((prev) => {
        if (!prev) return prev;
        const exists = (prev.notes || []).some((n) => n.id === created.id);
        if (exists) return prev;
        const enriched: CustomerNote = {
          ...created,
          createdByUser: created.createdByUser ?? (currentUser
            ? { id: currentUser.id, name: currentUser.name, fullName: (currentUser as { fullName?: string }).fullName, email: currentUser.email }
            : undefined),
          createdAt: created.createdAt ?? new Date().toISOString(),
        };
        return { ...prev, notes: [enriched, ...(prev.notes || [])] };
      });
    }
    fetchDetail(); // đối soát với server (nguồn sự thật)
    onUpdate?.();
  };

  const handleDepositSuccess = () => {
    setDepositRefreshTrigger(prev => prev + 1);
    setFinanceRefreshTrigger(prev => prev + 1);
    fetchDetail();
    onUpdate?.();
  };

  const handleWithdrawalChanged = () => {
    setFinanceRefreshTrigger(prev => prev + 1);
    onUpdate?.(); // cập nhật thẻ thống kê (Đã rút / Nạp thực) ở trang danh sách
  };

  const handleWithdrawalSuccess = () => {
    setWithdrawalRefreshTrigger(prev => prev + 1);
    handleWithdrawalChanged();
  };

  return (
    <Drawer
      title={
        <Space>
          <TeamOutlined />
          <span>Chi tiết khách hàng: <Text strong>{customer?.name || '...'}</Text></span>
        </Space>
      }
      size="large"
      zIndex={zIndex}
      onClose={onClose}
      open={open}
      extra={
        <Space>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              fetchDetail();
              setHistoryRefreshKey((k) => k + 1);
            }}
            loading={loading}
          >
            Làm mới
          </Button>
        </Space>
      }
    >
      {customerId && !hideFinanceSummary && (
        <CustomerFinanceSummary customerId={customerId} refreshTrigger={financeRefreshTrigger} />
      )}
      {loading && !customer ? (
        <div style={{ textAlign: 'center', padding: '50px' }}>
          <Spin size="large" />
        </div>
      ) : (
        <Tabs 
          activeKey={activeTab} 
          onChange={setActiveTab}
          items={[
            {
              key: 'info',
              label: (<span><InfoCircleOutlined />Chi tiết</span>),
              children: (
                <CustomerInfoTab 
                  customer={customer} 
                  onEdit={() => setIsModalOpen(true)} 
                />
              )
            },
            {
              key: 'notes',
              label: (<span><FileTextOutlined />Ghi chú ({customer?.notes?.length || 0})</span>),
              children: customerId ? (
                <CustomerNotesTab 
                  customerId={customerId} 
                  notes={customer?.notes || []} 
                  onNoteAdded={handleNoteAdded} 
                />
              ) : null
            },
            !isTabHidden('tab:deposits') && {
              key: 'deposits',
              label: (<span><DollarOutlined />Nạp tiền ({customer?.depositCount ?? customer?.deposits?.length ?? 0})</span>),
              children: customerId ? (
                <>
                  <DepositForm 
                    customerId={customerId} 
                    onSuccess={handleDepositSuccess} 
                  />
                  <CustomerDepositTable 
                    customerId={customerId} 
                    refreshTrigger={depositRefreshTrigger} 
                    onChanged={() => setFinanceRefreshTrigger(prev => prev + 1)}
                  />
                </>
              ) : null
            },
            !isTabHidden('tab:withdrawals') && {
              key: 'withdrawals',
              label: (<span><MinusCircleOutlined />Rút tiền</span>),
              children: customerId ? (
                <>
                  {can('customers.edit') && (
                    <WithdrawalForm customerId={customerId} onSuccess={handleWithdrawalSuccess} />
                  )}
                  <CustomerWithdrawalTable
                    customerId={customerId}
                    refreshTrigger={withdrawalRefreshTrigger}
                    onChanged={handleWithdrawalChanged}
                  />
                </>
              ) : null
            },
            !isTabHidden('tab:assignments') && {
              key: 'assignments',
              // ⚠️ MỚI - theo yêu cầu người dùng (ảnh chụp 14/09): đổi tên
              // "Gán data" -> "Chia data" cho khớp thuật ngữ dùng ở trang
              // /chia-data, và thêm số đếm bên cạnh (giống pattern "Ghi chú
              // (N)"/"Nạp tiền (N)" đã có). Số này = số User ĐANG được chia
              // (active) - dùng luôn `customer.activeAssignees` mà BE
              // findOne() đã populate sẵn (assignment.status = 'active'),
              // KHÔNG đếm cả các lượt đã thu hồi trong lịch sử.
              label: (<span><UsergroupAddOutlined />Chia data ({customer?.activeAssignees?.length || 0})</span>),
              children: customerId ? (
                <CustomerAssignmentsTab
                  customerId={customerId}
                  primarySalesUserId={customer?.salesUser?.id ?? null}
                  onUpdate={() => {
                    fetchDetail();
                    onUpdate?.();
                  }}
                />
              ) : null
            },
            !isTabHidden('tab:groups') && {
              key: 'groups',
              label: (<span><ApartmentOutlined />Nhóm</span>),
              children: customerId ? (
                <CustomerGroupMembershipsTab customerId={customerId} />
              ) : null
            },
            // Lịch sử cập nhật: log Nhật ký hệ thống của riêng khách này. Chỉ render khi đang mở tab -> mỗi lần
            // mở lại là tải mới (vừa thêm ghi chú / nạp tiền ở tab khác thì sang đây thấy ngay).
            !isTabHidden('tab:history') && {
              key: 'history',
              label: (<span><HistoryOutlined />Lịch sử cập nhật</span>),
              children: customerId && activeTab === 'history' ? (
                <CustomerHistoryTab key={historyRefreshKey} customerId={customerId} />
              ) : null
            }
          ].filter(Boolean) as any[]}
        />
      )}

      <CustomerForm
        open={isModalOpen}
        customer={customer}
        onClose={() => setIsModalOpen(false)}
        onSuccess={() => {
          setIsModalOpen(false);
          fetchDetail();
          onUpdate?.();
        }}
      />
    </Drawer>
  );
};