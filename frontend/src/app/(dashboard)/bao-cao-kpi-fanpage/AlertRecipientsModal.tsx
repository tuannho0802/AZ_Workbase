'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Modal, Select, Space, Typography } from 'antd';
import { fanpageKpiApi } from '@/lib/api/fanpage-kpi.api';
import { getApiErrorMessage, hasGlobalErrorToast } from '@/lib/utils/error-message.util';

const { Text } = Typography;

/**
 * Chỉ định NGƯỜI NHẬN thông báo bot (tài khoản Facebook của bot bị đăng xuất / bắt xác minh, sự cố bot: lượt lỗi, lỡ lịch,
 * mất liên lạc). Không chọn ai = chỉ Admin gốc nhận (không gửi cho mọi người có quyền).
 */
export default function AlertRecipientsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['fanpage-kpi', 'alert-recipients'], queryFn: fanpageKpiApi.getAlertRecipients, enabled: open });
  const [picked, setPicked] = useState<number[] | null>(null);
  const value = picked ?? query.data?.userIds ?? [];
  const save = useMutation({
    mutationFn: (ids: number[]) => fanpageKpiApi.updateAlertRecipients(ids),
    onSuccess: (r) => {
      queryClient.setQueryData(['fanpage-kpi', 'alert-recipients'], r);
      message.success(r.userIds.length ? `Đã lưu: ${r.userIds.length} người nhận thông báo bot` : 'Đã lưu: chỉ Admin gốc nhận thông báo bot');
      setPicked(null);
      onClose();
    },
    onError: (e) => {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Lưu người nhận thất bại'));
    },
  });
  const defaults = (query.data?.users ?? []).filter((u) => query.data?.defaultUserIds.includes(u.id)).map((u) => u.name);

  return (
    <Modal
      open={open}
      title="Người nhận thông báo bot"
      okText="Lưu"
      cancelText="Đóng"
      onOk={() => save.mutate(value)}
      confirmLoading={save.isPending}
      onCancel={() => {
        setPicked(null);
        onClose();
      }}
      destroyOnHidden
    >
      <Space orientation="vertical" style={{ width: '100%' }}>
        <Text type="secondary">
          Chỉ những người được chọn mới nhận thông báo của bot KPI Fanpage: tài khoản Facebook của bot bị đăng xuất / bắt xác
          minh, lượt quét lỗi (gom 10 phút thành 1 thông báo), lỡ lịch quét, bot mất liên lạc.
        </Text>
        <Select
          mode="multiple"
          allowClear
          showSearch
          loading={query.isLoading}
          style={{ width: '100%' }}
          placeholder="Chưa chọn ai - chỉ Admin gốc nhận"
          value={value}
          onChange={(v) => setPicked(v)}
          optionFilterProp="label"
          options={(query.data?.users ?? []).map((u) => ({ value: u.id, label: `${u.name}${u.email ? ` (${u.email})` : ''}${u.isRootAdmin ? ' - Admin gốc' : ''}` }))}
        />
        {!value.length && (
          <Alert type="info" showIcon title={`Chưa chọn ai: chỉ Admin gốc nhận${defaults.length ? ` (${defaults.join(', ')})` : ''}.`} />
        )}
      </Space>
    </Modal>
  );
}
