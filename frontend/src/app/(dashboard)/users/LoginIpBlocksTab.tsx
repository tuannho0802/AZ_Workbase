'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Space } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LockOutlined, ReloadOutlined, SafetyOutlined, StopOutlined, UnlockOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { securityApi, type IpBlockItem } from '@/lib/api/security.api';
import { formatCountdown, useCountdown } from '@/lib/hooks/useCountdown';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { formatAgo } from '@/lib/utils/format-ago';
import { IpWithFlag } from '@/components/security/IpWithFlag';
import { IpBanModal } from '@/components/security/IpBanModal';
import { LoginIpBlacklistSection, BLACKLIST_QUERY_KEY } from './LoginIpBlacklistSection';
import { LoginIpWhitelistSection, WHITELIST_QUERY_KEY } from './LoginIpWhitelistSection';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';


const QUERY_KEY = ['security-ip-blocks'];

// Giữ export cũ (nơi khác có thể import từ đây); logic nằm ở lib/utils/format-ago.ts.
export { formatAgo };

function IpLockStatus({ seconds, onExpire }: { seconds: number; onExpire: () => void }) {
    const remaining = useCountdown(seconds, onExpire);
    if (seconds <= 0 || remaining <= 0) return <Tag>Chưa khoá</Tag>;
    return (
        <Tag color="volcano" icon={<LockOutlined />}>
            Đang khoá {formatCountdown(remaining)}
        </Tag>
    );
}

/**
 * Tab "IP bị khoá" (PLAN_RETENTION_SECURITY_ROADMAP P3.3): xem IP đang bị khoá đăng nhập + IP sai gần đây (24 giờ),
 * mở khoá 1 chạm. Chỉ render khi có `users.manage` phạm vi `all` (BE chặn 403 nếu thiếu — FE ẩn trước để không lộ
 * UI rồi báo lỗi). Văn phòng dùng chung 1 IP có thể chạm ngưỡng khi nhiều người gõ nhầm: mở khoá ở đây.
 */
export const LoginIpBlocksTab = () => {
    const { message, modal } = App.useApp();
    const queryClient = useQueryClient();

    const { data, isLoading, isFetching, refetch } = useQuery({
        queryKey: QUERY_KEY,
        queryFn: () => securityApi.getIpBlocks(),
        staleTime: 15_000,
    });

    // P3.7: chặn chủ động ngay từ dòng này. `myIp` lấy chung query với khối blacklist (react-query gộp request).
    const [banTarget, setBanTarget] = useState<IpBlockItem | null>(null);
    const { data: blacklistData } = useQuery({
        queryKey: BLACKLIST_QUERY_KEY,
        queryFn: () => securityApi.getIpBlacklist(),
        staleTime: 15_000,
    });

    const handleUnblock = (record: IpBlockItem) => {
        modal.confirm({
            title: `Mở khoá IP ${record.ip}?`,
            content:
                record.lockedSeconds > 0
                    ? 'IP này sẽ đăng nhập lại được ngay và bộ đếm sai được đặt về 0.'
                    : 'Bộ đếm sai của IP này sẽ được đặt về 0.',
            okText: 'Mở khoá',
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    await securityApi.unblockIp(record.ip);
                    message.success(`Đã mở khoá IP ${record.ip}`);
                    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
                } catch (err) {
                    message.error(getApiErrorMessage(err, 'Mở khoá IP thất bại'));
                }
            },
        });
    };

    // P3.5: đưa IP vào whitelist ngay từ dòng này (BE đồng thời gỡ khoá/bộ đếm của IP đó).
    const handleWhitelist = (record: IpBlockItem) => {
        modal.confirm({
            title: `Miễn khoá IP ${record.ip}?`,
            content:
                'IP này sẽ không bị khoá theo IP nữa (tài khoản/email vẫn bị khoá nếu sai mật khẩu quá ngưỡng). Chỉ làm với IP bạn tin tưởng, vd văn phòng.',
            okText: 'Thêm vào whitelist',
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    await securityApi.addIpWhitelist(
                        record.ip,
                        record.lastEmail ? `Từ tab IP bị khoá (email thử: ${record.lastEmail})` : 'Từ tab IP bị khoá',
                    );
                    message.success(`Đã thêm ${record.ip} vào whitelist`);
                    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
                    await queryClient.invalidateQueries({ queryKey: WHITELIST_QUERY_KEY });
                } catch (err) {
                    message.error(getApiErrorMessage(err, 'Thêm vào whitelist thất bại'));
                }
            },
        });
    };

    const cfg = data?.config;

    const columns: ColumnsType<IpBlockItem> = [
        {
            title: 'Địa chỉ IP', dataIndex: 'ip', key: 'ip',
            render: (ip: string, r) => <IpWithFlag ip={ip} countryCode={r.countryCode} ipKind={r.ipKind} geoSource={r.geoSource} onChanged={() => void refetch()} />,
        },
        {
            title: 'Trạng thái',
            key: 'status',
            render: (_: unknown, r) => <IpLockStatus seconds={r.lockedSeconds} onExpire={() => void refetch()} />,
        },
        {
            title: 'Số lần sai',
            dataIndex: 'failedCount',
            key: 'failedCount',
            render: (n: number) => (cfg ? `${n} / ${cfg.ipMaxFailedAttempts}` : n),
        },
        {
            title: 'Email thử gần nhất',
            dataIndex: 'lastEmail',
            key: 'lastEmail',
            ellipsis: true,
            render: (e: string | null) => e || '-',
        },
        {
            title: 'Cập nhật',
            dataIndex: 'updatedAgoSeconds',
            key: 'updatedAgoSeconds',
            render: (s: number) => formatAgo(s),
        },
        {
            title: 'Thao tác',
            key: 'action',
            render: (_: unknown, r) => (
                <Space wrap>
                <Button
                    type={r.lockedSeconds > 0 ? 'primary' : 'default'}
                    icon={<UnlockOutlined />}
                    onClick={() => handleUnblock(r)}
                >
                    {r.lockedSeconds > 0 ? 'Mở khoá' : 'Xoá bộ đếm'}
                </Button>
                <Button icon={<SafetyOutlined />} onClick={() => handleWhitelist(r)}>
                    Miễn khoá
                </Button>
                <Button
                    danger
                    icon={<StopOutlined />}
                    disabled={r.ipKind === 'private' || r.ip === blacklistData?.myIp}
                    title={r.ipKind === 'private' ? 'Không chặn IP nội bộ' : r.ip === blacklistData?.myIp ? 'IP hiện tại của bạn' : undefined}
                    onClick={() => setBanTarget(r)}
                >
                    Chặn IP
                </Button>
                </Space>
            ),
        },
    ];

    return (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Alert
                type="info"
                showIcon
                title={
                    cfg
                        ? `IP bị khoá ${cfg.ipLockMinutes} phút sau ${cfg.ipMaxFailedAttempts} lần đăng nhập sai trong ${cfg.ipWindowMinutes} phút (mọi email). Hiển thị IP đang khoá và IP sai trong 24 giờ gần đây.`
                        : 'Hiển thị IP đang bị khoá đăng nhập và IP sai trong 24 giờ gần đây.'
                }
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button icon={<ReloadOutlined />} loading={isFetching} onClick={() => void refetch()}>
                    Làm mới
                </Button>
            </div>
            <ResponsiveTable<IpBlockItem>
                rowKey="id"
                columns={columns}
                dataSource={data?.items ?? []}
                loading={isLoading}
                pagination={{ pageSize: 20, hideOnSinglePage: true }}
                locale={{ emptyText: 'Không có IP nào bị khoá hoặc sai gần đây' }}
                scroll={{ x: 'max-content' }}
            />
            <LoginIpBlacklistSection />
            <LoginIpWhitelistSection />
            <IpBanModal
                open={!!banTarget}
                ip={banTarget?.ip ?? null}
                defaultReason={banTarget?.lastEmail ? `Từ tab IP bị khoá (email thử: ${banTarget.lastEmail})` : 'Từ tab IP bị khoá'}
                myIp={blacklistData?.myIp}
                onClose={() => setBanTarget(null)}
                onDone={async () => {
                    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
                    await queryClient.invalidateQueries({ queryKey: BLACKLIST_QUERY_KEY });
                    await queryClient.invalidateQueries({ queryKey: WHITELIST_QUERY_KEY });
                }}
            />
        </Space>
    );
};