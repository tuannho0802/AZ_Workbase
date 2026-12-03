'use client';

import { Button, Card, ColorPicker, Space, Tooltip, Typography, theme } from 'antd';
import { CheckOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import type { ThemeMode } from '@/lib/api/user-preferences.api';
import { DEFAULT_PRIMARY_COLOR, PRESET_PRIMARY_COLORS } from '@/lib/user-settings/colors';

const { Text } = Typography;

/** Ô chọn chế độ Sáng/Tối dạng thẻ có hình minh hoạ nhỏ. */
function ModeCard({ mode, selected, onClick }: { mode: ThemeMode; selected: boolean; onClick: () => void }) {
    const { token } = theme.useToken();
    const dark = mode === 'dark';
    const bg = dark ? '#141414' : '#ffffff';
    const panel = dark ? '#1f1f1f' : '#f5f5f5';
    const line = dark ? '#434343' : '#d9d9d9';
    return (
        <div
            role="radio"
            aria-checked={selected}
            tabIndex={0}
            onClick={onClick}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick())}
            style={{
                cursor: 'pointer',
                width: 'min(180px, calc(50vw - 44px))',
                borderRadius: 10,
                padding: 8,
                border: `2px solid ${selected ? token.colorPrimary : token.colorBorderSecondary}`,
            }}
        >
            <div style={{ height: 84, borderRadius: 6, background: bg, display: 'flex', overflow: 'hidden', border: `1px solid ${line}` }}>
                <div style={{ width: 34, background: '#001529' }} />
                <div style={{ flex: 1, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ height: 10, width: '60%', borderRadius: 3, background: token.colorPrimary }} />
                    <div style={{ height: 8, borderRadius: 3, background: panel }} />
                    <div style={{ height: 8, width: '80%', borderRadius: 3, background: panel }} />
                    <div style={{ height: 8, width: '70%', borderRadius: 3, background: panel }} />
                </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
                <Space size={6}>
                    {dark ? <MoonOutlined /> : <SunOutlined />}
                    <Text strong>{dark ? 'Tối (Dark)' : 'Sáng (Light)'}</Text>
                </Space>
                {selected && <CheckOutlined style={{ color: token.colorPrimary }} />}
            </div>
        </div>
    );
}

/** Cài đặt > Giao diện: Sáng/Tối + màu chủ đạo (bảng màu gợi ý + chọn màu tuỳ ý). Bấm là áp dụng + tự lưu. */
export function AppearanceSettings({
    themeMode,
    primaryColor,
    saving,
    onChange,
}: {
    themeMode: ThemeMode;
    primaryColor: string | null;
    saving: boolean;
    onChange: (p: { themeMode?: ThemeMode; primaryColor?: string | null }) => void;
}) {
    const { token } = theme.useToken();
    const current = (primaryColor ?? DEFAULT_PRIMARY_COLOR).toLowerCase();
    const isPreset = PRESET_PRIMARY_COLORS.some((c) => c.color === current);
    return (
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card size="small" title="Chế độ hiển thị">
                <Space wrap size={16}>
                    <ModeCard mode="light" selected={themeMode === 'light'} onClick={() => !saving && onChange({ themeMode: 'light' })} />
                    <ModeCard mode="dark" selected={themeMode === 'dark'} onClick={() => !saving && onChange({ themeMode: 'dark' })} />
                </Space>
            </Card>

            <Card size="small" title="Màu chủ đạo" extra={primaryColor && <Button size="small" onClick={() => onChange({ primaryColor: null })}>Về mặc định</Button>}>
                <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 12 }}>
                    Màu của nút chính, liên kết, mục đang chọn, thanh tiến độ... trên toàn bộ giao diện.
                </Text>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {PRESET_PRIMARY_COLORS.map((c) => {
                        const sel = c.color === current;
                        return (
                            <Tooltip key={c.color} title={c.label}>
                                <button
                                    type="button"
                                    aria-label={c.label}
                                    aria-pressed={sel}
                                    disabled={saving}
                                    onClick={() => onChange({ primaryColor: c.color === DEFAULT_PRIMARY_COLOR ? null : c.color })}
                                    style={{
                                        width: 36,
                                        height: 36,
                                        borderRadius: '50%',
                                        background: c.color,
                                        border: sel ? `3px solid ${token.colorBgContainer}` : 'none',
                                        boxShadow: sel ? `0 0 0 2px ${c.color}` : 'none',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#fff',
                                    }}
                                >
                                    {sel && <CheckOutlined />}
                                </button>
                            </Tooltip>
                        );
                    })}
                    <ColorPicker
                        value={current}
                        disabledAlpha
                        onChangeComplete={(c) => onChange({ primaryColor: c.toHexString() })}
                        showText={() => (isPreset ? 'Màu khác...' : `Tuỳ chỉnh ${current}`)}
                    />
                </div>
                <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>Xem trước:</Text>
                    <Button type="primary">Nút chính</Button>
                    <Button>Nút thường</Button>
                    <Typography.Link>Liên kết</Typography.Link>
                </div>
            </Card>
        </Space>
    );
}
