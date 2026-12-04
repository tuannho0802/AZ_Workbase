'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Col, Empty, Input, Row, Space, Table, Typography, Upload, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { CopyOutlined, DownloadOutlined, FileTextOutlined, ImportOutlined, UploadOutlined } from '@ant-design/icons';
import type { CustomFont, UpdateUserPreferencesPayload } from '@/lib/api/user-preferences.api';
import { SHARED_FONTS_QUERY_KEY, sharedFontsApi, type SharedFont } from '@/lib/api/shared-fonts.api';
import { DENSITY_OPTIONS, FONT_SIZE_OPTIONS, normalizeFontSize } from '@/lib/user-settings/display';
import { FONT_OPTIONS, parseUploadedFontKey } from '@/lib/user-settings/fonts';
import { normalizeSidebarConfig, type SidebarConfig } from '@/lib/user-settings/sidebar';
import { SIDEBAR_THEME_OPTIONS } from '@/lib/user-settings/sidebar-theme';
import {
    SECTION_FIELDS,
    SECTION_LABELS,
    buildImportPayload,
    buildSettingsExport,
    changedSections,
    countUnavailableSidebarKeys,
    encodeSettingsCode,
    exportFileName,
    parseSettingsExport,
    type ParseResult,
    type SettingsData,
    type SettingsSection,
} from '@/lib/user-settings/settings-export';

const { Text, Paragraph } = Typography;

const FIELD_LABELS: Record<keyof SettingsData, string> = {
    themeMode: 'Chế độ hiển thị',
    primaryColor: 'Màu chủ đạo',
    fontFamily: 'Font chữ',
    fontSize: 'Cỡ chữ',
    density: 'Mật độ',
    sidebarTheme: 'Kiểu Sidebar',
    sidebarConfig: 'Sắp xếp / nhóm / ghim / ẩn',
};
const THEME_LABEL = { light: 'Sáng', dark: 'Tối', system: 'Theo hệ thống' } as const;

function sidebarSummary(c: SidebarConfig | null | undefined): string {
    if (!c) return 'Mặc định';
    const n = normalizeSidebarConfig(c);
    return [`Nhóm: ${n.groupsEnabled ? 'Bật' : 'Tắt'}`, `Ghim ${n.favorites.length}`, `Ẩn ${n.hidden.length}`, n.order.length ? 'Thứ tự riêng' : null]
        .filter(Boolean)
        .join(' · ');
}

/**
 * Cài đặt > Sao lưu (GĐ F - #11): xuất cài đặt ra file JSON / mã để dán, nhập lại (cùng tài khoản hoặc tài khoản khác)
 * với bước xem trước "Hiện tại → Sau khi nhập" và chọn từng phần. Không có API riêng: áp bằng `PUT /me/preferences`.
 */
export function SettingsBackup({
    current,
    customFonts,
    userName,
    visibleNavKeys,
    saving,
    onApply,
}: {
    current: SettingsData;
    customFonts: CustomFont[];
    userName?: string | null;
    /** Nav key tài khoản này được thấy - để báo mục Sidebar không có quyền. */
    visibleNavKeys: string[];
    saving: boolean;
    onApply: (payload: UpdateUserPreferencesPayload) => Promise<void>;
}) {
    const { message } = App.useApp();
    const { token } = theme.useToken();
    const [code, setCode] = useState('');
    const [result, setResult] = useState<ParseResult | null>(null);
    const [picked, setPicked] = useState<SettingsSection[]>([]);
    const shared = useQuery({ queryKey: SHARED_FONTS_QUERY_KEY, queryFn: sharedFontsApi.list, staleTime: 5 * 60 * 1000 });

    const fontLabel = (key: string | undefined, sharedFonts: SharedFont[] = shared.data ?? []) => {
        if (!key) return '-';
        const ref = parseUploadedFontKey(key);
        if (ref?.kind === 'custom') return customFonts.find((f) => f.id === ref.id)?.name ?? 'Font tự upload';
        if (ref?.kind === 'shared') return `${sharedFonts.find((f) => f.id === ref.id)?.name ?? `Font công ty #${ref.id}`} (công ty)`;
        return FONT_OPTIONS.find((f) => f.key === key)?.label ?? key;
    };
    const valueLabel = (k: keyof SettingsData, v: unknown): React.ReactNode => {
        switch (k) {
            case 'themeMode':
                return THEME_LABEL[v as keyof typeof THEME_LABEL] ?? '-';
            case 'primaryColor':
                return v ? (
                    <Space size={6}>
                        <span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 3, background: v as string, verticalAlign: 'middle' }} />
                        {String(v)}
                    </Space>
                ) : (
                    'Mặc định (xanh)'
                );
            case 'fontFamily':
                return fontLabel(v as string);
            case 'fontSize': {
                const fs = normalizeFontSize(v);
                return `${FONT_SIZE_OPTIONS.find((o) => o.value === fs)?.label ?? ''} · ${fs}px`;
            }
            case 'density':
                return DENSITY_OPTIONS.find((o) => o.value === v)?.label ?? '-';
            case 'sidebarTheme':
                return SIDEBAR_THEME_OPTIONS.find((o) => o.value === v)?.label ?? '-';
            case 'sidebarConfig':
                return sidebarSummary(v as SidebarConfig | null);
        }
    };

    // ---- Xuất ----
    const exportFile = () => buildSettingsExport(current, { customFonts });
    const currentCustomFont = parseUploadedFontKey(current.fontFamily)?.kind === 'custom' ? fontLabel(current.fontFamily) : null;
    const download = () => {
        const blob = new Blob([JSON.stringify(exportFile(), null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = exportFileName(userName);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        message.success('Đã tải file cài đặt');
    };
    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(encodeSettingsCode(exportFile()));
            message.success('Đã sao chép mã cài đặt - dán vào ô "Nhập" ở tài khoản/máy khác');
        } catch {
            message.error('Trình duyệt không cho sao chép - hãy dùng "Tải file cài đặt"');
        }
    };

    // ---- Nhập ----
    const read = (text: string) => {
        const r = parseSettingsExport(text);
        // Font của công ty đã bị xoá -> về mặc định (BE cũng sẽ từ chối khoá không còn tồn tại).
        if (r.ok && r.data.fontFamily && parseUploadedFontKey(r.data.fontFamily)?.kind === 'shared' && shared.data) {
            const id = parseUploadedFontKey(r.data.fontFamily)!.id;
            if (!shared.data.some((f) => f.id === id)) {
                r.data.fontFamily = 'default';
                r.warnings.push('Font của công ty trong file không còn tồn tại - dùng font mặc định');
            }
        }
        setResult(r);
        setPicked(r.ok ? changedSections(current, r.data) : []);
    };
    const preview = result?.ok ? result : null;
    const changed = useMemo(() => (preview ? changedSections(current, preview.data) : []), [preview, current]);
    const unavailable = preview && 'sidebarConfig' in preview.data ? countUnavailableSidebarKeys(preview.data.sidebarConfig, visibleNavKeys) : 0;

    const rows = changed.flatMap((sec) =>
        SECTION_FIELDS[sec]
            .filter((k) => preview && k in preview.data)
            .map((k, i) => ({ key: `${sec}.${k}`, sec, first: i === 0, field: k, cur: current[k], next: preview!.data[k] })),
    );

    const apply = async () => {
        if (!preview || !picked.length) return;
        try {
            await onApply(buildImportPayload(preview.data, picked));
            message.success(`Đã áp dụng: ${picked.map((s) => SECTION_LABELS[s]).join(', ')}`);
            setResult(null);
            setCode('');
        } catch {
            // lỗi đã báo ở mutation (và đã hoàn tác)
        }
    };

    return (
        <Row gutter={[16, 16]}>
            <Col xs={24} lg={9}>
                <Card size="small" title={<Space><DownloadOutlined />Xuất cài đặt</Space>}>
                    <Paragraph type="secondary" style={{ fontSize: 13 }}>
                        Lưu toàn bộ giao diện hiện tại (Sáng/Tối, màu, font, cỡ chữ, mật độ, Sidebar) để dùng lại ở máy khác, tài khoản khác hoặc gửi cho đồng
                        nghiệp.
                    </Paragraph>
                    <Space wrap>
                        <Button type="primary" icon={<DownloadOutlined />} onClick={download}>
                            Tải file cài đặt (.json)
                        </Button>
                        <Button icon={<CopyOutlined />} onClick={() => void copyCode()}>
                            Sao chép mã
                        </Button>
                    </Space>
                    {currentCustomFont && (
                        <Alert
                            style={{ marginTop: 12 }}
                            type="info"
                            showIcon
                            title={`Font tự upload "${currentCustomFont}" thuộc tài khoản của bạn nên không mang theo được - người nhập sẽ dùng font mặc định.`}
                        />
                    )}
                </Card>
            </Col>
            <Col xs={24} lg={15}>
                <Card size="small" title={<Space><ImportOutlined />Nhập cài đặt</Space>}>
                    <Space orientation="vertical" style={{ width: '100%' }}>
                        <Upload
                            accept=".json,application/json"
                            showUploadList={false}
                            beforeUpload={async (file) => {
                                if (file.size > 512 * 1024) message.error('File quá lớn - không phải file cài đặt');
                                else read(await file.text());
                                return Upload.LIST_IGNORE;
                            }}
                        >
                            <Button icon={<UploadOutlined />}>Chọn file cài đặt (.json)</Button>
                        </Upload>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            hoặc dán mã đã sao chép:
                        </Text>
                        <Input.TextArea value={code} onChange={(e) => setCode(e.target.value)} autoSize={{ minRows: 2, maxRows: 4 }} placeholder="Dán mã cài đặt vào đây" />
                        <Button icon={<FileTextOutlined />} disabled={!code.trim()} onClick={() => read(code)}>
                            Đọc mã
                        </Button>

                        {result && !result.ok && <Alert type="error" showIcon title={result.error} />}
                        {preview && (
                            <>
                                {preview.warnings.map((w) => (
                                    <Alert key={w} type="warning" showIcon title={w} />
                                ))}
                                {preview.customFontName && (
                                    <Alert type="info" showIcon title={`Người xuất đang dùng font tự upload "${preview.customFontName}" - không mang theo được, sẽ dùng font mặc định.`} />
                                )}
                                {unavailable > 0 && picked.includes('sidebar') && (
                                    <Alert type="info" showIcon title={`${unavailable} mục Sidebar trong file không áp dụng vì bạn không có quyền xem các trang đó.`} />
                                )}
                                {changed.length === 0 ? (
                                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Cài đặt trong file giống hệt cài đặt hiện tại - không có gì thay đổi" />
                                ) : (
                                    <>
                                        <Text strong>Chọn phần muốn áp dụng</Text>
                                        <Checkbox.Group
                                            value={picked}
                                            onChange={(v) => setPicked(v as SettingsSection[])}
                                            options={changed.map((s) => ({ value: s, label: SECTION_LABELS[s] }))}
                                        />
                                        <Table
                                            size="small"
                                            pagination={false}
                                            rowKey="key"
                                            dataSource={rows}
                                            scroll={{ x: 520 }}
                                            onRow={(r) => ({ style: { opacity: picked.includes(r.sec) ? 1 : 0.45 } })}
                                            columns={[
                                                {
                                                    title: 'Phần',
                                                    dataIndex: 'sec',
                                                    width: 130,
                                                    render: (s: SettingsSection, r) => (r.first ? <Tag style={{ marginInlineEnd: 0 }}>{SECTION_LABELS[s]}</Tag> : null),
                                                },
                                                { title: 'Mục', dataIndex: 'field', render: (k: keyof SettingsData) => FIELD_LABELS[k] },
                                                { title: 'Hiện tại', dataIndex: 'cur', render: (v, r) => <Text type="secondary">{valueLabel(r.field, v)}</Text> },
                                                {
                                                    title: 'Sau khi nhập',
                                                    dataIndex: 'next',
                                                    render: (v, r) => <span style={{ color: token.colorText, fontWeight: 500 }}>{valueLabel(r.field, v)}</span>,
                                                },
                                            ]}
                                        />
                                        <Space wrap>
                                            <Button type="primary" loading={saving} disabled={!picked.length} onClick={() => void apply()}>
                                                Áp dụng {picked.length ? `${picked.length} phần` : ''}
                                            </Button>
                                            <Button onClick={() => setResult(null)}>Huỷ</Button>
                                        </Space>
                                    </>
                                )}
                            </>
                        )}
                    </Space>
                </Card>
            </Col>
        </Row>
    );
}
