'use client';

import { useState } from 'react';
import { App, Button, Card, Descriptions, Space, Typography } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined, CopyOutlined, ExclamationCircleOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { collectPushDiagnostics } from '@/lib/push/push-client';
import { diagnosePush, formatDiagnostics, pushServiceName, type PushDiagnosisContext, type PushDiagnostics, type PushIssue } from '@/lib/push/push-support';

interface Props {
    vapidPublicKey: string | null;
    context: PushDiagnosisContext;
}

const ISSUE_ICON: Record<PushIssue['level'], React.ReactNode> = {
    error: <CloseCircleOutlined style={{ color: 'var(--ant-color-error)' }} />,
    warning: <ExclamationCircleOutlined style={{ color: 'var(--ant-color-warning)' }} />,
    ok: <CheckCircleOutlined style={{ color: 'var(--ant-color-success)' }} />,
};

/**
 * Kiểm tra thiết bị (PLAN_PUSH GĐ 6): đọc trạng thái thật của trình duyệt (quyền, Service Worker, đăng ký, dịch vụ push,
 * khoá máy chủ) + gợi ý cách sửa. "Sao chép thông tin" để gửi quản trị viên khi thử trên thiết bị thật. Chỉ đọc, không đổi gì.
 */
export function PushDiagnosticsCard({ vapidPublicKey, context }: Props) {
    const { message } = App.useApp();
    const [d, setD] = useState<PushDiagnostics | null>(null);
    const [loading, setLoading] = useState(false);

    const run = async () => {
        setLoading(true);
        try {
            setD(await collectPushDiagnostics(vapidPublicKey));
        } finally {
            setLoading(false);
        }
    };

    const issues = d ? diagnosePush(d, context) : [];
    const copy = async () => {
        if (!d) return;
        try {
            await navigator.clipboard.writeText(formatDiagnostics(d, context, issues));
            message.success('Đã sao chép thông tin kiểm tra');
        } catch {
            message.error('Không sao chép được - hãy chụp màn hình phần này');
        }
    };
    const yn = (v: boolean | null) => (v === null ? '—' : v ? 'Có' : 'Không');

    return (
        <Card size="small" title="Kiểm tra thiết bị">
            {!d ? (
                <Space orientation="vertical" size={8}>
                    <Typography.Text type="secondary">Không nhận được thông báo? Kiểm tra nhanh thiết bị này và xem cách sửa.</Typography.Text>
                    <Button icon={<SearchOutlined />} loading={loading} onClick={() => void run()}>
                        Kiểm tra thiết bị này
                    </Button>
                </Space>
            ) : (
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                    <Space size={8} wrap>
                        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void run()}>
                            Kiểm tra lại
                        </Button>
                        <Button size="small" icon={<CopyOutlined />} onClick={() => void copy()}>
                            Sao chép thông tin
                        </Button>
                    </Space>
                    <div role="list" aria-label="Kết quả kiểm tra">
                        {issues.map((i) => (
                            <div key={i.text} role="listitem" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 6 }}>
                                <span style={{ flex: 'none', marginTop: 2 }}>{ISSUE_ICON[i.level]}</span>
                                <Typography.Text>{i.text}</Typography.Text>
                            </div>
                        ))}
                    </div>
                    <Descriptions
                        size="small"
                        column={{ xs: 1, sm: 2 }}
                        bordered
                        items={[
                            { key: 'perm', label: 'Quyền thông báo', children: { granted: 'Cho phép', denied: 'Đã chặn', default: 'Chưa hỏi', unsupported: 'Không hỗ trợ' }[d.permission] },
                            { key: 'sw', label: 'Service Worker', children: { active: 'Đang chạy', installing: 'Đang cài', waiting: 'Đang chờ', none: 'Chưa có', unsupported: 'Không hỗ trợ' }[d.serviceWorker] },
                            { key: 'sub', label: 'Đăng ký trên trình duyệt', children: yn(d.subscribed) },
                            { key: 'srv', label: 'Máy chủ đã ghi nhận', children: yn(context.serverKnows) },
                            { key: 'host', label: 'Dịch vụ push', children: pushServiceName(d.pushHost) },
                            { key: 'vapid', label: 'Khoá máy chủ khớp', children: yn(d.vapidMatches) },
                            { key: 'app', label: 'Chạy như app', children: yn(d.standalone) },
                            { key: 'badge', label: 'Số trên biểu tượng app', children: d.badgeApi ? 'Hỗ trợ' : 'Không hỗ trợ' },
                        ]}
                    />
                </Space>
            )}
        </Card>
    );
}
