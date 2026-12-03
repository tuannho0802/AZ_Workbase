'use client';

import { useEffect, useState } from 'react';
import { App, Button, Card, Col, Collapse, Input, Popconfirm, Row, Space, Tag, Typography, Upload, theme } from 'antd';
import { CheckCircleFilled, DeleteOutlined, FontSizeOutlined, UploadOutlined } from '@ant-design/icons';
import type { CustomFont } from '@/lib/api/user-preferences.api';
import { FONT_OPTIONS, VIETNAMESE_PREVIEW, fontStackFor } from '@/lib/user-settings/fonts';
import { loadCustomFont } from '@/lib/user-settings/custom-font-loader';

const { Text, Paragraph, Link } = Typography;
const MAX_MB = 2;
const ACCEPT = '.woff2,.woff,.ttf,.otf';

const CATEGORY_LABEL = { web: 'Font web', system: 'Font hệ thống', serif: 'Có chân' } as const;

function FontCard({
    title,
    subtitle,
    stack,
    selected,
    previewText,
    onSelect,
    tag,
    extra,
}: {
    title: string;
    subtitle?: string;
    stack: string;
    selected: boolean;
    previewText: string;
    onSelect: () => void;
    tag?: string;
    extra?: React.ReactNode;
}) {
    const { token } = theme.useToken();
    return (
        <div
            role="radio"
            aria-checked={selected}
            tabIndex={0}
            onClick={onSelect}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect();
                }
            }}
            style={{
                height: '100%',
                cursor: 'pointer',
                borderRadius: 8,
                padding: 12,
                border: `${selected ? 2 : 1}px solid ${selected ? token.colorPrimary : token.colorBorderSecondary}`,
                background: selected ? token.colorPrimaryBg : token.colorBgContainer,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text strong style={{ fontFamily: stack, fontSize: 15 }}>
                    {title}
                </Text>
                <Space size={4}>
                    {tag && <Tag style={{ marginInlineEnd: 0 }}>{tag}</Tag>}
                    {selected && <CheckCircleFilled style={{ color: token.colorPrimary }} />}
                    {extra}
                </Space>
            </div>
            {subtitle && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {subtitle}
                </Text>
            )}
            <div style={{ fontFamily: stack, fontSize: 15, lineHeight: 1.5, color: token.colorText }}>{previewText}</div>
            <div style={{ fontFamily: stack, fontSize: 13, color: token.colorTextSecondary }}>
                <b>Chữ đậm</b> · <i>chữ nghiêng</i> · KHÁCH HÀNG ĐÃ CHỐT 12.500.000đ
            </div>
        </div>
    );
}

/**
 * Cài đặt > Font chữ: chọn font cho TOÀN BỘ giao diện (có xem trước tiếng Việt), upload font riêng
 * (.woff2/.woff/.ttf/.otf ≤ 2MB, tối đa 5 font) và hướng dẫn lấy file font.
 */
export function FontSettings({
    value,
    customFonts,
    saving,
    onSelect,
    onUpload,
    onDelete,
}: {
    value: string;
    customFonts: CustomFont[];
    saving: boolean;
    onSelect: (key: string) => void;
    onUpload: (file: File, name?: string) => Promise<void>;
    onDelete: (font: CustomFont) => Promise<void>;
}) {
    const { message } = App.useApp();
    const [previewText, setPreviewText] = useState(VIETNAMESE_PREVIEW);
    const [uploadName, setUploadName] = useState('');
    const [uploading, setUploading] = useState(false);
    const [loadedIds, setLoadedIds] = useState<Set<number>>(new Set());

    // Nạp sẵn các font đã upload để xem trước được ngay.
    useEffect(() => {
        customFonts.forEach((f) => {
            void loadCustomFont(f.id).then((ok) => ok && setLoadedIds((s) => new Set(s).add(f.id)));
        });
    }, [customFonts]);

    const beforeUpload = async (file: File) => {
        if (!/\.(woff2?|ttf|otf)$/i.test(file.name)) {
            message.error('Chỉ nhận file .woff2, .woff, .ttf hoặc .otf');
            return Upload.LIST_IGNORE;
        }
        if (file.size > MAX_MB * 1024 * 1024) {
            message.error(`File tối đa ${MAX_MB}MB - hãy chọn bản .woff2 hoặc chỉ 1 độ đậm (Regular)`);
            return Upload.LIST_IGNORE;
        }
        setUploading(true);
        try {
            await onUpload(file, uploadName.trim() || undefined);
            setUploadName('');
        } finally {
            setUploading(false);
        }
        return Upload.LIST_IGNORE;
    };

    const groups = (['web', 'system', 'serif'] as const).map((cat) => ({ cat, fonts: FONT_OPTIONS.filter((f) => f.category === cat) }));

    return (
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card size="small">
                <Text strong>Câu xem trước</Text>
                <Input.TextArea
                    value={previewText}
                    onChange={(e) => setPreviewText(e.target.value || VIETNAMESE_PREVIEW)}
                    autoSize={{ minRows: 1, maxRows: 3 }}
                    maxLength={200}
                    style={{ marginTop: 6 }}
                    placeholder="Gõ thử câu tiếng Việt để xem trước trên mọi font"
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                    Bấm vào 1 font để áp dụng ngay cho toàn bộ giao diện (tự lưu).
                </Text>
            </Card>

            {groups.map(({ cat, fonts }) => (
                <div key={cat}>
                    <Text strong style={{ display: 'block', marginBottom: 8 }}>
                        {CATEGORY_LABEL[cat]}
                    </Text>
                    <Row gutter={[12, 12]}>
                        {fonts.map((f) => (
                            <Col key={f.key} xs={24} md={12} xl={8}>
                                <FontCard
                                    title={f.label}
                                    subtitle={f.note}
                                    stack={f.stack}
                                    selected={value === f.key}
                                    previewText={previewText}
                                    onSelect={() => !saving && onSelect(f.key)}
                                />
                            </Col>
                        ))}
                    </Row>
                </div>
            ))}

            <div>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>
                    Font tự upload ({customFonts.length}/5)
                </Text>
                {customFonts.length > 0 && (
                    <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
                        {customFonts.map((f) => {
                            const key = `custom:${f.id}`;
                            return (
                                <Col key={f.id} xs={24} md={12} xl={8}>
                                    <FontCard
                                        title={f.name}
                                        subtitle={`${f.fileName} · ${(f.sizeBytes / 1024).toFixed(0)} KB${loadedIds.has(f.id) ? '' : ' · đang nạp...'}`}
                                        stack={fontStackFor(key)}
                                        selected={value === key}
                                        previewText={previewText}
                                        tag={f.format.toUpperCase()}
                                        onSelect={() => !saving && onSelect(key)}
                                        extra={
                                            <span onClick={(e) => e.stopPropagation()}>
                                                <Popconfirm title={`Xoá font "${f.name}"?`} description={value === key ? 'Đang dùng font này - sẽ về font mặc định.' : undefined} onConfirm={() => onDelete(f)} okText="Xoá" cancelText="Huỷ">
                                                    <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xoá font" />
                                                </Popconfirm>
                                            </span>
                                        }
                                    />
                                </Col>
                            );
                        })}
                    </Row>
                )}
                <Card size="small">
                    <Space orientation="vertical" style={{ width: '100%' }}>
                        <Input
                            prefix={<FontSizeOutlined />}
                            placeholder="Tên hiển thị (không bắt buộc - mặc định theo tên file)"
                            value={uploadName}
                            onChange={(e) => setUploadName(e.target.value)}
                            maxLength={100}
                            style={{ maxWidth: 420 }}
                        />
                        <Upload accept={ACCEPT} showUploadList={false} beforeUpload={beforeUpload} disabled={uploading || customFonts.length >= 5}>
                            <Button icon={<UploadOutlined />} loading={uploading} disabled={customFonts.length >= 5}>
                                Chọn file font để upload
                            </Button>
                        </Upload>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            Nhận .woff2, .woff, .ttf, .otf - tối đa {MAX_MB}MB/file, 5 font. Font chỉ áp dụng cho tài khoản của bạn.
                        </Text>
                    </Space>
                </Card>
            </div>

            <Collapse
                items={[
                    {
                        key: 'guide',
                        label: 'Hướng dẫn: lấy file font & import font ngoài',
                        children: (
                            <div>
                                <Paragraph strong>Cách 1 - Google Fonts (miễn phí, khuyên dùng)</Paragraph>
                                <ol style={{ paddingInlineStart: 20 }}>
                                    <li>
                                        Mở <Link href="https://fonts.google.com/?subset=vietnamese" target="_blank" rel="noreferrer">fonts.google.com</Link> - ở bộ lọc
                                        <b> Language</b> chọn <b>Vietnamese</b> để chỉ hiện font có đủ dấu tiếng Việt.
                                    </li>
                                    <li>Chọn font → bấm <b>Get font</b> → <b>Download all</b> (tải về file .zip).</li>
                                    <li>Giải nén. Trong thư mục <code>static/</code> chọn file độ đậm thường, ví dụ <code>TenFont-Regular.ttf</code> (thường chỉ vài trăm KB).</li>
                                    <li>Quay lại đây, (tuỳ chọn) đặt tên hiển thị → <b>Chọn file font để upload</b> → bấm vào thẻ font vừa thêm để dùng.</li>
                                </ol>
                                <Paragraph strong>Cách 2 - Font có sẵn trên máy (Windows)</Paragraph>
                                <ol style={{ paddingInlineStart: 20 }}>
                                    <li>Mở thư mục <code>C:\Windows\Fonts</code> (hoặc Settings → Personalization → Fonts).</li>
                                    <li>Chép file font (.ttf/.otf) ra Desktop rồi upload file đó lên đây.</li>
                                    <li>Trên Mac: mở ứng dụng <b>Font Book</b> → chuột phải font → <b>Show in Finder</b> để lấy file.</li>
                                </ol>
                                <Paragraph strong>Lưu ý</Paragraph>
                                <ul style={{ paddingInlineStart: 20 }}>
                                    <li>Gõ thử câu tiếng Việt ở ô <b>Câu xem trước</b>: nếu chữ có dấu bị vỡ/khác kiểu, font đó không hỗ trợ tiếng Việt.</li>
                                    <li>File quá 2MB: dùng bản <b>.woff2</b> (nhẹ hơn ~50%) - có thể đổi .ttf sang .woff2 bằng công cụ chuyển đổi font trực tuyến.</li>
                                    <li>Font upload chỉ có 1 độ đậm nên chữ <b>đậm</b> sẽ do trình duyệt tự làm đậm.</li>
                                    <li>Chỉ dùng font bạn có quyền sử dụng (font Google Fonts đều miễn phí cho mọi mục đích).</li>
                                </ul>
                            </div>
                        ),
                    },
                ]}
            />
        </Space>
    );
}
