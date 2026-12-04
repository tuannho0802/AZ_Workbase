'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Alert, Button } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { PUSH_CONFIG_QUERY_KEY, pushApi } from '@/lib/api/push.api';
import { detectPushEnv, pushReminderKey, readPushEnv, shouldShowPushReminder, type PushEnvState } from '@/lib/push/push-support';

/**
 * Lời nhắc nhẹ ở Trang chủ (PLAN_PUSH GĐ 5): "Bật thông báo để không bỏ lỡ việc được giao" -> mở Cài đặt > Thông báo đẩy.
 * KHÔNG tự bật hộp xin quyền (trình duyệt chặn / người dùng dễ bấm "Chặn"). Tắt 1 lần là thôi (lưu theo người dùng).
 * Chỉ gọi API khi thiết bị đủ điều kiện (chưa hỏi quyền / iPhone chưa cài) - phần lớn lượt mở Trang chủ không tốn request.
 */
export function PushReminderBanner({ userId }: { userId: number | undefined }) {
    const router = useRouter();
    const [env, setEnv] = useState<PushEnvState | null>(null);
    const [dismissed, setDismissed] = useState(true);

    useEffect(() => {
        if (!userId) return;
        let alive = true;
        void Promise.resolve().then(() => {
            if (!alive) return;
            let off = false;
            try {
                off = localStorage.getItem(pushReminderKey(userId)) === '1';
            } catch {
                off = true; // không lưu được "đã tắt" -> đừng làm phiền
            }
            setDismissed(off);
            setEnv(detectPushEnv(readPushEnv()));
        });
        return () => {
            alive = false;
        };
    }, [userId]);

    const eligible = !!userId && !dismissed && (env === 'default' || env === 'ios-needs-install');
    const config = useQuery({ queryKey: PUSH_CONFIG_QUERY_KEY, queryFn: pushApi.getConfig, staleTime: 5 * 60_000, enabled: eligible });
    if (!shouldShowPushReminder(env, dismissed, config.data?.available)) return null;

    const dismiss = () => {
        setDismissed(true);
        try {
            if (userId) localStorage.setItem(pushReminderKey(userId), '1');
        } catch {
            // bỏ qua
        }
    };
    const ios = env === 'ios-needs-install';

    return (
        <Alert
            type="info"
            showIcon
            icon={<BellOutlined />}
            closable={{ closeIcon: true, 'aria-label': 'Tắt lời nhắc' }}
            onClose={dismiss}
            style={{ marginBottom: 16 }}
            title="Bật thông báo để không bỏ lỡ việc được giao"
            description={
                <>
                    <div>
                        {ios
                            ? 'Trên iPhone/iPad: thêm Workbase vào Màn hình chính rồi bật thông báo trong Cài đặt - xem hướng dẫn từng bước.'
                            : 'Nhận thông báo Task, khách hàng, nhắc hạn... ngay trên thiết bị này kể cả khi không mở Workbase.'}
                    </div>
                    <Button size="small" type="primary" style={{ marginTop: 8 }} onClick={() => router.push('/cai-dat?tab=push')}>
                        {ios ? 'Xem hướng dẫn' : 'Bật ngay'}
                    </Button>
                </>
            }
        />
    );
}
