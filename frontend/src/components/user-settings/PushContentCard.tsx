'use client';

import { Card, Typography, theme } from 'antd';
import { CheckCircleFilled, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import Image from 'next/image';
import type { PushSettings } from '@/lib/api/push.api';
import { previewNotification } from '@/lib/push/push-prefs';
import logo from '@/app/logo.png';

interface Props {
    value: PushSettings['contentMode'];
    onChange: (mode: PushSettings['contentMode']) => void;
}

const OPTIONS: { value: PushSettings['contentMode']; label: string; hint: string; icon: React.ReactNode }[] = [
    { value: 'detailed', label: 'Chi tiết', hint: 'Hiện đầy đủ ai làm gì, Task / khách nào - đọc nhanh không cần mở app.', icon: <EyeOutlined /> },
    {
        value: 'compact',
        label: 'Tóm gọn',
        hint: 'Chỉ báo có thông báo mới ở Module nào - người đứng cạnh không đọc được tên người, Task, khách.',
        icon: <EyeInvisibleOutlined />,
    },
];

/** Khung giả lập 1 thông báo trên màn hình khoá. */
function LockScreenPreview({ mode }: { mode: PushSettings['contentMode'] }) {
    const { token } = theme.useToken();
    const p = previewNotification(mode);
    return (
        <div
            aria-label={`Xem trước kiểu ${mode === 'compact' ? 'Tóm gọn' : 'Chi tiết'}`}
            style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                padding: '10px 12px',
                borderRadius: 14,
                background: 'rgba(28, 32, 44, 0.82)',
                color: token.colorWhite,
                boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
                backdropFilter: 'blur(6px)',
            }}
        >
            <Image src={logo} alt="" width={30} height={30} style={{ borderRadius: 7, background: token.colorWhite, flex: 'none' }} />
            <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
                    <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title}</b>
                    <span style={{ opacity: 0.65, flex: 'none' }}>bây giờ</span>
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.35, marginTop: 2, opacity: 0.95 }}>{p.body}</div>
            </div>
        </div>
    );
}

/**
 * Nội dung trên màn hình khoá (PLAN_PUSH GĐ 5): Chi tiết / Tóm gọn, có xem trước 2 kiểu. Áp cho cả gửi bù.
 * Chỉ đổi bản nháp - lưu bằng nút Lưu chung.
 */
export function PushContentCard({ value, onChange }: Props) {
    const { token } = theme.useToken();
    return (
        <Card size="small" title="Nội dung trên màn hình khoá">
            <div role="radiogroup" aria-label="Nội dung thông báo" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                {OPTIONS.map((o) => {
                    const active = value === o.value;
                    return (
                        <div
                            key={o.value}
                            role="radio"
                            aria-checked={active}
                            tabIndex={0}
                            onClick={() => onChange(o.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onChange(o.value);
                                }
                            }}
                            style={{
                                cursor: 'pointer',
                                padding: 12,
                                borderRadius: token.borderRadiusLG,
                                border: `${active ? 2 : 1}px solid ${active ? token.colorPrimary : token.colorBorderSecondary}`,
                                background: active ? token.colorPrimaryBg : token.colorFillQuaternary,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                <Typography.Text strong>
                                    {o.icon} {o.label}
                                </Typography.Text>
                                {active && <CheckCircleFilled style={{ color: token.colorPrimary }} />}
                            </div>
                            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 10 }}>
                                {o.hint}
                            </Typography.Paragraph>
                            <LockScreenPreview mode={o.value} />
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}
