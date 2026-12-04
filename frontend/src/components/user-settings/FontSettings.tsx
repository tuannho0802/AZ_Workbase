'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Col, Collapse, Empty, Input, Modal, Popconfirm, Row, Space, Tooltip, Typography, Upload, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
    BankOutlined,
    CheckCircleFilled,
    DeleteOutlined,
    EditOutlined,
    FontSizeOutlined,
    QuestionCircleOutlined,
    ReloadOutlined,
    UploadOutlined,
    WarningFilled,
} from '@ant-design/icons';
import type { CustomFont } from '@/lib/api/user-preferences.api';
import { SHARED_FONT_MAX, SHARED_FONTS_QUERY_KEY, sharedFontsApi, type SharedFont } from '@/lib/api/shared-fonts.api';
import { FONT_OPTIONS, VIETNAMESE_PREVIEW, fontStackFor } from '@/lib/user-settings/fonts';
import { loadCustomFont, loadFont } from '@/lib/user-settings/custom-font-loader';

const { Text, Paragraph, Link } = Typography;
const MAX_MB = 2;
const ACCEPT = '.woff2,.woff,.ttf,.otf';

const CATEGORY_LABEL = { web: 'Font web', system: 'Font hệ thống', serif: 'Có chân' } as const;

const errMsg = (e: unknown, fallback: string) =>
    (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message?.toString() || fallback;

/** Số ký tự (đếm theo ký tự Unicode, không theo byte). */
const charCount = (s: string | null | undefined) => [...(s ?? '')].length;

/**
 * Nhãn kiểm tra tiếng Việt (GĐ E - #12): đủ dấu (xanh) / thiếu N ký tự (cam, rê chuột xem ký tự thiếu) /
 * chưa kiểm tra (font upload trước khi có tính năng) + nút "Kiểm tra lại".
 */
export function ViCoverageTag({ coverage, missing, onCheck, checking }: { coverage: number | null | undefined; missing?: string | null; onCheck?: () => void; checking?: boolean }) {
    if (coverage === null || coverage === undefined) {
        return (
            <Space size={4} wrap>
                <Tag icon={<QuestionCircleOutlined />} style={{ marginInlineEnd: 0 }}>
                    Chưa kiểm tra tiếng Việt
                </Tag>
                {onCheck && (
                    <Button size="small" type="link" icon={<ReloadOutlined />} loading={checking} onClick={onCheck} style={{ paddingInline: 0 }}>
                        Kiểm tra lại
                    </Button>
                )}
            </Space>
        );
    }
    if (coverage >= 100) {
        return (
            <Tag color="success" icon={<CheckCircleFilled />} style={{ marginInlineEnd: 0 }}>
                Đủ dấu tiếng Việt
            </Tag>
        );
    }
    const n = charCount(missing);
    return (
        <Tooltip title={<span>Thiếu: {[...(missing ?? '')].slice(0, 60).join(' ')}{n > 60 ? ' …' : ''}</span>}>
            <Tag color="warning" icon={<WarningFilled />} style={{ marginInlineEnd: 0, cursor: 'help' }}>
                Thiếu {n} ký tự tiếng Việt
            </Tag>
        </Tooltip>
    );
}

function FontCard({
    title,
    subtitle,
    stack,
    selected,
    previewText,
    onSelect,
    tag,
    extra,
    footer,
}: {
    title: string;
    subtitle?: string;
    stack: string;
    selected: boolean;
    previewText: string;
    onSelect: () => void;
    tag?: string;
    extra?: React.ReactNode;
    footer?: React.ReactNode;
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
            {footer && (
                <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    {footer}
                </div>
            )}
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
    onCheck,
    canManageShared = false,
    onSharedFontRemoved,
}: {
    value: string;
    customFonts: CustomFont[];
    saving: boolean;
    onSelect: (key: string) => void;
    /** Trả về font vừa upload (để cảnh báo nếu thiếu dấu tiếng Việt), undefined nếu lỗi. */
    onUpload: (file: File, name?: string) => Promise<CustomFont | undefined>;
    onDelete: (font: CustomFont) => Promise<void>;
    /** GĐ E: "Kiểm tra lại" tiếng Việt cho font cũ. */
    onCheck?: (font: CustomFont) => Promise<void>;
    /** Có quyền `shared_fonts.manage` - thấy nút Upload / Đổi tên / Xoá font của công ty. */
    canManageShared?: boolean;
    /** Đã xoá 1 font dùng chung - tải lại cài đặt (nếu mình đang dùng font đó, BE đã đưa về mặc định). */
    onSharedFontRemoved?: () => void;
}) {
    const { message, modal } = App.useApp();
    const [checkingId, setCheckingId] = useState<number | null>(null);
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
            const f = await onUpload(file, uploadName.trim() || undefined);
            setUploadName('');
            // GĐ E (#12): font thiếu dấu tiếng Việt -> KHÔNG chặn, hỏi người dùng "Vẫn dùng" hay "Xoá font".
            if (f && f.viCoverage != null && f.viCoverage < 100) {
                const key = `custom:${f.id}`;
                const inst = modal.confirm({
                    title: `Font "${f.name}" thiếu ${charCount(f.viMissing)} ký tự tiếng Việt`,
                    icon: <WarningFilled style={{ color: '#faad14' }} />,
                    width: 520,
                    content: (
                        <div>
                            <Paragraph style={{ marginBottom: 8 }}>
                                Các chữ có dấu dưới đây sẽ hiển thị bằng font dự phòng nên trông khác kiểu với phần còn lại:
                            </Paragraph>
                            <div style={{ fontSize: 18, letterSpacing: 2, wordBreak: 'break-all', marginBottom: 12 }}>
                                {[...(f.viMissing ?? '')].slice(0, 80).join(' ')}
                            </div>
                            <Button
                                danger
                                icon={<DeleteOutlined />}
                                onClick={() => {
                                    inst.destroy();
                                    void onDelete(f);
                                }}
                            >
                                Xoá font này
                            </Button>
                        </div>
                    ),
                    okText: 'Vẫn dùng font này',
                    cancelText: 'Để sau',
                    onOk: () => onSelect(key),
                });
            }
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
                    Bấm vào 1 font để xem thử ngay trên toàn bộ giao diện - bấm "Lưu thay đổi" ở cuối màn hình để giữ lại.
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

            <SharedFontsSection
                value={value}
                saving={saving}
                previewText={previewText}
                onSelect={onSelect}
                canManage={canManageShared}
                onRemoved={onSharedFontRemoved}
            />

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
                                        footer={
                                            <ViCoverageTag
                                                coverage={f.viCoverage}
                                                missing={f.viMissing}
                                                checking={checkingId === f.id}
                                                onCheck={
                                                    onCheck
                                                        ? async () => {
                                                              setCheckingId(f.id);
                                                              try {
                                                                  await onCheck(f);
                                                              } finally {
                                                                  setCheckingId(null);
                                                              }
                                                          }
                                                        : undefined
                                                }
                                            />
                                        }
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

/**
 * "Font của công ty" (GĐ E - #10): ai cũng thấy và chọn được; người có `shared_fonts.manage` (mặc định Admin) thấy thêm
 * Upload / Đổi tên / Xoá. Xoá font đang có người dùng -> hỏi xác nhận kèm số người, họ tự về font mặc định.
 */
function SharedFontsSection({
    value,
    saving,
    previewText,
    onSelect,
    canManage,
    onRemoved,
}: {
    value: string;
    saving: boolean;
    previewText: string;
    onSelect: (key: string) => void;
    canManage: boolean;
    onRemoved?: () => void;
}) {
    const { message, modal } = App.useApp();
    const qc = useQueryClient();
    const [loadedIds, setLoadedIds] = useState<Set<number>>(new Set());
    const [uploadName, setUploadName] = useState('');
    const [renaming, setRenaming] = useState<SharedFont | null>(null);
    const [newName, setNewName] = useState('');
    const q = useQuery({ queryKey: SHARED_FONTS_QUERY_KEY, queryFn: sharedFontsApi.list, staleTime: 5 * 60 * 1000 });
    const fonts = q.data ?? [];

    useEffect(() => {
        fonts.forEach((f) => {
            void loadFont({ kind: 'shared', id: f.id }).then((ok) => ok && setLoadedIds((s) => (s.has(f.id) ? s : new Set(s).add(f.id))));
        });
    }, [fonts]);

    const refresh = () => qc.invalidateQueries({ queryKey: SHARED_FONTS_QUERY_KEY });
    const upload = useMutation({
        mutationFn: ({ file, name }: { file: File; name?: string }) => sharedFontsApi.upload(file, name),
        onSuccess: (f) => {
            setUploadName('');
            void refresh();
            if (f.viCoverage != null && f.viCoverage < 100) message.warning(`Đã thêm "${f.name}" - lưu ý font thiếu ${charCount(f.viMissing)} ký tự tiếng Việt`);
            else message.success(`Đã thêm font của công ty "${f.name}" - mọi người đều chọn được`);
        },
        onError: (e) => message.error(errMsg(e, 'Upload font thất bại')),
    });
    const rename = useMutation({
        mutationFn: ({ id, name }: { id: number; name: string }) => sharedFontsApi.rename(id, name),
        onSuccess: () => {
            setRenaming(null);
            void refresh();
            message.success('Đã đổi tên font');
        },
        onError: (e) => message.error(errMsg(e, 'Đổi tên thất bại')),
    });

    const askRemove = async (f: SharedFont) => {
        let users = 0;
        try {
            users = (await sharedFontsApi.usage(f.id)).users;
        } catch (e) {
            message.error(errMsg(e, 'Không kiểm tra được số người đang dùng'));
            return;
        }
        modal.confirm({
            title: `Xoá font của công ty "${f.name}"?`,
            content: users > 0 ? `${users} người đang dùng font này sẽ tự về font mặc định.` : 'Chưa có ai dùng font này.',
            okText: 'Xoá',
            okButtonProps: { danger: true },
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    const r = await sharedFontsApi.remove(f.id);
                    void refresh();
                    message.success(r.affectedUsers ? `Đã xoá - ${r.affectedUsers} người đã về font mặc định` : 'Đã xoá font');
                    onRemoved?.();
                } catch (e) {
                    message.error(errMsg(e, 'Xoá font thất bại'));
                }
            },
        });
    };

    const beforeUpload = (file: File) => {
        if (!/\.(woff2?|ttf|otf)$/i.test(file.name)) {
            message.error('Chỉ nhận file .woff2, .woff, .ttf hoặc .otf');
        } else if (file.size > MAX_MB * 1024 * 1024) {
            message.error(`File tối đa ${MAX_MB}MB`);
        } else {
            upload.mutate({ file, name: uploadName.trim() || undefined });
        }
        return Upload.LIST_IGNORE;
    };

    // Không có font chung và không có quyền quản lý -> không hiện khối (tránh khối rỗng gây thắc mắc).
    if (!canManage && !q.isLoading && fonts.length === 0) return null;

    return (
        <div>
            <Text strong style={{ display: 'block', marginBottom: 8 }}>
                <BankOutlined /> Font của công ty {canManage && `(${fonts.length}/${SHARED_FONT_MAX})`}
            </Text>
            {fonts.length > 0 ? (
                <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
                    {fonts.map((f) => {
                        const key = `shared:${f.id}`;
                        return (
                            <Col key={f.id} xs={24} md={12} xl={8}>
                                <FontCard
                                    title={f.name}
                                    subtitle={`Dùng chung cả công ty${loadedIds.has(f.id) ? '' : ' · đang nạp...'}`}
                                    stack={fontStackFor(key)}
                                    selected={value === key}
                                    previewText={previewText}
                                    tag={f.format.toUpperCase()}
                                    onSelect={() => !saving && onSelect(key)}
                                    footer={<ViCoverageTag coverage={f.viCoverage} missing={f.viMissing} />}
                                    extra={
                                        canManage && (
                                            <span onClick={(e) => e.stopPropagation()}>
                                                <Button
                                                    type="text"
                                                    size="small"
                                                    icon={<EditOutlined />}
                                                    aria-label="Đổi tên font"
                                                    onClick={() => {
                                                        setRenaming(f);
                                                        setNewName(f.name);
                                                    }}
                                                />
                                                <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xoá font của công ty" onClick={() => void askRemove(f)} />
                                            </span>
                                        )
                                    }
                                />
                            </Col>
                        );
                    })}
                </Row>
            ) : (
                canManage && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có font của công ty" style={{ margin: '8px 0' }} />
            )}
            {canManage && (
                <Card size="small">
                    <Space orientation="vertical" style={{ width: '100%' }}>
                        <Input
                            prefix={<FontSizeOutlined />}
                            placeholder="Tên font (không trùng - mặc định theo tên file)"
                            value={uploadName}
                            onChange={(e) => setUploadName(e.target.value)}
                            maxLength={100}
                            style={{ maxWidth: 420 }}
                        />
                        <Upload accept={ACCEPT} showUploadList={false} beforeUpload={beforeUpload} disabled={upload.isPending || fonts.length >= SHARED_FONT_MAX}>
                            <Button icon={<UploadOutlined />} loading={upload.isPending} disabled={fonts.length >= SHARED_FONT_MAX}>
                                Upload font cho cả công ty
                            </Button>
                        </Upload>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            Mọi người đều thấy và chọn được. Tối đa {SHARED_FONT_MAX} font, {MAX_MB}MB/file. Chỉ dùng font công ty có quyền sử dụng.
                        </Text>
                    </Space>
                </Card>
            )}
            <Modal
                open={!!renaming}
                title="Đổi tên font của công ty"
                okText="Lưu"
                cancelText="Huỷ"
                confirmLoading={rename.isPending}
                okButtonProps={{ disabled: !newName.trim() }}
                onOk={() => renaming && rename.mutate({ id: renaming.id, name: newName.trim() })}
                onCancel={() => setRenaming(null)}
                destroyOnHidden
            >
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={100} autoFocus />
            </Modal>
        </div>
    );
}
