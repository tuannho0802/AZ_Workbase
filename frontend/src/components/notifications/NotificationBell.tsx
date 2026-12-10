'use client';

import { useState } from 'react';
import { useAppBadge } from '@/lib/hooks/useAppBadge';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { Badge, Button, Popover } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useNotificationPoll } from '@/lib/hooks/useNotificationPoll';
import { NotificationPanel } from './NotificationPanel';

/**
 * Chuông ở Header (giữa ngày và avatar). ĐÂY là nơi DUY NHẤT gọi
 * `useNotificationPoll()` - polling 60s + toast thông báo mới.
 */
export function NotificationBell() {
  const { unread } = useNotificationPoll();
  useAppBadge(unread); // số chưa đọc trên biểu tượng app đã cài (thông báo đẩy GĐ 5)
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();

  return (
    <Popover
      trigger="click"
      // Mobile: chuông sát mép phải, popover gần rộng bằng màn hình. 'bottomRight' chỉ "lật" chứ không "đẩy"
      // vào trong nên mép trái bị cắt (x âm); 'bottom' được antd tự dịch ngang cho vừa màn hình.
      placement={isMobile ? 'bottom' : 'bottomRight'}
      open={open}
      onOpenChange={setOpen}
      content={<NotificationPanel onClose={() => setOpen(false)} />}
    >
      <Badge count={unread} overflowCount={99} size="small" offset={[-2, 4]}>
        <Button
          type="text"
          shape="circle"
          icon={<BellOutlined style={{ fontSize: 18 }} />}
          aria-label={unread > 0 ? `Thông báo (${unread} chưa đọc)` : 'Thông báo'}
        />
      </Badge>
    </Popover>
  );
}
