'use client';

import { Button, Card, ColorPicker, Input, Segmented, Select, Space, Table, Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { CheckOutlined, DesktopOutlined, MoonOutlined, SunOutlined } from '@ant-design/icons';
import { usePrefersDark } from '@/lib/hooks/useResolvedThemeMode';
import type { ThemeMode } from '@/lib/api/user-preferences.api';
import { DEFAULT_PRIMARY_COLOR, PRESET_PRIMARY_COLORS } from '@/lib/user-settings/colors';
import { DENSITY_OPTIONS, FONT_SIZE_OPTIONS, normalizeFontSize, type Density } from '@/lib/user-settings/display';

const { Text } = Typography;

const MODE_META: Record<ThemeMode, { label: string; icon: React.ReactNode }> = {
    light: { label: 'Sáng (Light)', icon: <SunOutlined /> },
    dark: { label: 'Tối (Dark)', icon: <MoonOutlined /> },
    system: { label: 'Theo hệ thống', icon: <DesktopOutlined /> },
};

/** Hình minh hoạ 1 giao diện thu nhỏ (sidebar + vài dòng) theo nền sáng/tối. */
function MiniScreen({ dark, primary, style }: { dark: boolean; primary: string; style?: React.CSSProperties }) {
    const bg = dark ? '#141414' : '#ffffff';
    const panel = dark ? '#1f1f1f' : '#f5f5f5';
    return (
        <div style={{ background: bg, display: 'flex', overflow: 'hidden', ...style }}>
            <div style={{ width: 34, background: '#001529', flexShrink: 0 }} />
            <div style={{ flex: 1, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div style={{ height: 10, width: '60%', borderRadius: 3, background: primary }} />
                <div style={{ height: 8, borderRadius: 3, background: panel }} />
                <div style={{ height: 8, width: '80%', borderRadius: 3, background: panel }} />
                <div style={{ height: 8, width: '70%', borderRadius: 3, background: panel }} />
            </div>
        </div>
    );
}

/** Ô chọn chế độ Sáng / Tối / Theo hệ thống dạng thẻ có hình minh hoạ nhỏ. */
function ModeCard({ mode, selected, onClick }: { mode: ThemeMode; selected: boolean; onClick: () => void }) {
    const { token } = theme.useToken();
    const meta = MODE_META[mode];
    const frame: React.CSSProperties = { height: 84, borderRadius: 6, border: `1px solid ${token.colorBorder}`, overflow: 'hidden' };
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
            {mode === 'system' ? (
                // Nửa trái Sáng, nửa phải Tối.
                <div style={{ ...frame, position: 'relative' }}>
                    <MiniScreen dark={false} primary={token.colorPrimary} style={{ position: 'absolute', inset: 0 }} />
                    <MiniScreen dark primary={token.colorPrimary} style={{ position: 'absolute', inset: 0, clipPath: 'polygon(55% 0, 100% 0, 100% 100%, 45% 100%)' }} />
                </div>
            ) : (
                <MiniScreen dark={mode === 'dark'} primary={token.colorPrimary} style={frame} />
            )}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 4 }}>
                <Space size={6}>
                    {meta.icon}
                    <Text strong>{meta.label}</Text>
                </Space>
                {selected && <CheckOutlined style={{ color: token.colorPrimary }} />}
            </div>
        </div>
    );
}

/** Cài đặt > Giao diện: Sáng/Tối + màu chủ đạo (bảng màu gợi ý + chọn màu tuỳ ý). Bấm là xem trước ngay (bản nháp) - lưu bằng nút "Lưu thay đổi" của trang. */
const PREVIEW_ROWS = [
    { key: 1, name: 'Nguyễn Văn An', status: 'Đã chốt', amount: '12.500.000đ' },
    { key: 2, name: 'Trần Thị Bích', status: 'Đang chăm', amount: '3.200.000đ' },
    { key: 3, name: 'Lê Hoàng Cường', status: 'Mới', amount: '-' },
];

export function AppearanceSettings({
    themeMode,
    primaryColor,
    fontSize,
    density,
    saving,
    onChange,
}: {
    themeMode: ThemeMode;
    primaryColor: string | null;
    fontSize: number | null;
    density: Density;
    saving: boolean;
    onChange: (p: { themeMode?: ThemeMode; primaryColor?: string | null; fontSize?: number | null; density?: Density }) => void;
}) {
    const { token } = theme.useToken();
    const prefersDark = usePrefersDark();
    const current = (primaryColor ?? DEFAULT_PRIMARY_COLOR).toLowerCase();
    const isPreset = PRESET_PRIMARY_COLORS.some((c) => c.color === current);
    return (
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card size="small" title="Chế độ hiển thị">
                <Space wrap size={16}>
                    {(['light', 'dark', 'system'] as const).map((m) => (
                        <ModeCard key={m} mode={m} selected={themeMode === m} onClick={() => !saving && onChange({ themeMode: m })} />
                    ))}
                </Space>
                {themeMode === 'system' && (
                    <Text type="secondary" style={{ display: 'block', marginTop: 10, fontSize: 12 }}>
                        Đang dùng: <b>{prefersDark ? 'Tối' : 'Sáng'}</b> theo cài đặt của máy (Windows / macOS / điện thoại). Đổi chế độ
                        của máy là giao diện tự đổi theo, không cần tải lại trang.
                    </Text>
                )}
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

            {/* GĐ C (#4): cỡ chữ + mật độ - áp ngay cho toàn bộ giao diện (antd), khung dưới để xem trước. */}
            <Card size="small" title="Chữ & mật độ hiển thị">
                <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                    <div>
                        <Text strong style={{ display: 'block', marginBottom: 6 }}>
                            Cỡ chữ
                        </Text>
                        <div className="m-hscroll">
                            <Segmented
                                value={normalizeFontSize(fontSize)}
                                disabled={saving}
                                onChange={(v) => onChange({ fontSize: v === 14 ? null : Number(v) })}
                                options={FONT_SIZE_OPTIONS.map((o) => ({
                                    value: o.value,
                                    label: (
                                        <span style={{ fontSize: o.value, whiteSpace: 'nowrap' }}>
                                            Aa <span style={{ fontSize: 12 }}>{o.label} · {o.value}px</span>
                                        </span>
                                    ),
                                }))}
                            />
                        </div>
                    </div>
                    <div>
                        <Text strong style={{ display: 'block', marginBottom: 6 }}>
                            Mật độ
                        </Text>
                        <Segmented
                            value={density}
                            disabled={saving}
                            onChange={(v) => onChange({ density: v as Density })}
                            options={DENSITY_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                        />
                        <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
                            {DENSITY_OPTIONS.find((o) => o.value === density)?.note}
                        </Text>
                    </div>
                    <div style={{ border: `1px dashed ${token.colorBorder}`, borderRadius: 8, padding: 12 }}>
                        <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                            Xem trước
                        </Text>
                        <Space wrap style={{ marginBottom: 10 }}>
                            <Input placeholder="Tìm khách hàng..." style={{ width: 200 }} />
                            <Select defaultValue="all" style={{ width: 140 }} options={[{ value: 'all', label: 'Tất cả trạng thái' }]} />
                            <Button type="primary">Thêm mới</Button>
                        </Space>
                        <Table
                            size="middle"
                            pagination={false}
                            dataSource={PREVIEW_ROWS}
                            columns={[
                                { title: 'Khách hàng', dataIndex: 'name' },
                                { title: 'Trạng thái', dataIndex: 'status', render: (v: string) => <Tag color={v === 'Đã chốt' ? 'green' : v === 'Mới' ? 'blue' : 'orange'}>{v}</Tag> },
                                { title: 'Doanh số', dataIndex: 'amount', align: 'right' as const },
                            ]}
                        />
                    </div>
                </Space>
            </Card>
        </Space>
    );
}
