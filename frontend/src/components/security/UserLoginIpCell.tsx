'use client';

import { App, Space, Typography } from 'antd';
import { StopOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { IpWithFlag } from './IpWithFlag';
import { securityApi } from '@/lib/api/security.api';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { formatAgo } from '@/lib/utils/format-ago';

const { Text, Link } = Typography;

interface IpPoint {
    ip: string;
    at: string | null;
    countryCode?: string | null;
    ipKind?: 'public' | 'private';
}

/** USERS-IP-01: IP của 1 tài khoản (BE chỉ trả cho người quản lý nhân viên phạm vi toàn hệ thống). */
export interface UserLoginIps {
    lastLogin: IpPoint | null;
    lastAttempt: (IpPoint & { outcome: string }) | null;
    register: IpPoint | null;
}

export const LOGIN_OUTCOME_LABEL: Record<string, string> = {
    success: 'thành công',
    wrong_password: 'sai mật khẩu',
    unknown_email: 'email không tồn tại',
    account_locked: 'tài khoản đang bị khoá',
    ip_locked: 'IP đang bị khoá',
    denied: 'bị từ chối (chờ duyệt / ngừng hoạt động)',
};

const agoOf = (at: string | null) => (at ? formatAgo(Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 1000))) : '');

/**
 * Ô "IP đăng nhập" ở trang Nhân viên (danh sách, chờ duyệt, đã xoá): IP đăng nhập thành công gần nhất, lần thử đăng
 * nhập gần nhất (kể cả bị từ chối / sai mật khẩu - thấy IP của tài khoản chưa vào được lần nào) và IP tự đăng ký.
 * Mỗi IP công khai có nút "Chặn" -> chặn chủ động (blacklist) ngay tại đây.
 */
export function UserLoginIpCell({ loginIps, email, compact = false }: { loginIps?: UserLoginIps | null; email?: string; compact?: boolean }) {
    const { message, modal } = App.useApp();
    const queryClient = useQueryClient();
    if (!loginIps) return null;
    const { lastLogin, lastAttempt, register } = loginIps;

    const block = (ip: string) =>
        modal.confirm({
            title: `Chặn IP ${ip}?`,
            content: `IP này sẽ không đăng nhập hay làm mới phiên được nữa (vĩnh viễn, gỡ được ở tab "IP bị khoá"). Mọi tài khoản dùng chung IP này cũng bị chặn.`,
            okText: 'Chặn',
            okButtonProps: { danger: true },
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    await securityApi.addIpBlacklist(ip, `Chặn từ trang Nhân viên${email ? ` - tài khoản ${email}` : ''}`.slice(0, 255), null);
                    message.success(`Đã chặn ${ip}`);
                    await queryClient.invalidateQueries({ queryKey: ['security-ip-blacklist'] });
                    await queryClient.invalidateQueries({ queryKey: ['security-ip-whitelist'] });
                } catch (err) {
                    message.error(getApiErrorMessage(err, 'Chặn IP thất bại'));
                }
            },
        });

    const line = (label: string, p: IpPoint, extra?: string) => (
        <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>{label}:</Text>
            <IpWithFlag ip={p.ip} countryCode={p.countryCode} ipKind={p.ipKind} readOnly />
            {(extra || p.at) && (
                <Text type="secondary" style={{ fontSize: 12 }} title={p.at ? new Date(p.at).toLocaleString('vi-VN') : undefined}>
                    {[extra, agoOf(p.at)].filter(Boolean).join(' · ')}
                </Text>
            )}
            {p.ipKind !== 'private' && (
                <Link type="danger" style={{ fontSize: 12 }} onClick={(e) => { e.stopPropagation(); block(p.ip); }} data-testid={`block-ip-${p.ip}`}>
                    <StopOutlined /> Chặn
                </Link>
            )}
        </div>
    );

    const rows = [];
    if (lastLogin) rows.push(line('Đăng nhập', lastLogin));
    // Lần thử gần nhất chỉ hiện khi KHÁC lần đăng nhập thành công (khác IP hoặc không thành công) - tránh lặp dòng.
    if (lastAttempt && !(lastAttempt.outcome === 'success' && lastLogin && lastAttempt.ip === lastLogin.ip)) {
        rows.push(line('Thử đăng nhập', lastAttempt, LOGIN_OUTCOME_LABEL[lastAttempt.outcome] ?? lastAttempt.outcome));
    }
    if (register && (!compact || !rows.length)) rows.push(line('Đăng ký', register));
    // USERS-IP-03: chưa có dữ liệu IP nào (tài khoản cũ trước khi hệ thống lưu IP, chưa từng thử đăng nhập lại).
    if (!rows.length) return <Text type="secondary" style={{ fontSize: 12 }} data-testid="user-login-ip-unknown">Chưa xác nhận IP</Text>;
    return (
        <Space orientation="vertical" size={2} data-testid="user-login-ip-cell">
            {!lastLogin && <Text type="secondary" style={{ fontSize: 12 }}>Chưa đăng nhập thành công</Text>}
            {rows}
        </Space>
    );
}
