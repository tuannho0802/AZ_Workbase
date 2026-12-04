'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Popconfirm, Skeleton, Space, Switch, Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
    AndroidOutlined,
    AppleOutlined,
    BellOutlined,
    DeleteOutlined,
    DesktopOutlined,
    MobileOutlined,
    SaveOutlined,
    SendOutlined,
    StopOutlined,
    WindowsOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { MAX_PUSH_DEVICES, PUSH_CONFIG_QUERY_KEY, pushApi, type PushConfig, type PushDevice, type PushSettingsPatch } from '@/lib/api/push.api';
import { diffSettings } from '@/lib/push/push-prefs';
import { PushTypesCard } from './PushTypesCard';
import { PushQuietCard } from './PushQuietCard';
import { PushContentCard } from './PushContentCard';
import { PushDiagnosticsCard } from './PushDiagnosticsCard';
import { deniedHelp, detectPushEnv, readPushEnv, type PushEnvState } from '@/lib/push/push-support';
import { disablePushOnThisDevice, enablePushOnThisDevice, PushPermissionError, refreshThisDevice } from '@/lib/push/push-client';

const errMsg = (e: unknown, fallback: string) =>
    (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message?.toString() || (e as Error)?.message || fallback;

const PLATFORM_ICON: Record<string, React.ReactNode> = {
    ios: <AppleOutlined />,
    mac: <AppleOutlined />,
    android: <AndroidOutlined />,
    windows: <WindowsOutlined />,
    linux: <DesktopOutlined />,
};

const fmt = (d: string | null) => (d ? dayjs(d).format('HH:mm DD/MM/YYYY') : '—');

/** Hướng dẫn cài lên Màn hình chính cho iPhone/iPad (Safari). */
function IosInstallGuide() {
    return (
        <Alert
            type="info"
            showIcon
            title="iPhone / iPad: cần thêm Workbase vào Màn hình chính"
            description={
                <ol style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    <li>
                        Mở Workbase bằng <b>Safari</b> (iOS / iPadOS 16.4 trở lên).
                    </li>
                    <li>
                        Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên) &gt; <b>Thêm vào MH chính</b> &gt; <b>Thêm</b>.
                    </li>
                    <li>
                        Mở Workbase từ <b>biểu tượng mới trên Màn hình chính</b>, đăng nhập.
                    </li>
                    <li>
                        Vào lại <b>Cài đặt &gt; Thông báo đẩy</b> và bấm <b>Bật thông báo trên thiết bị này</b>.
                    </li>
                </ol>
            }
        />
    );
}

/**
 * Cài đặt > Thông báo đẩy (PLAN_PUSH_NOTIFICATIONS GĐ 2): bật/tắt trên thiết bị đang dùng (hỏi quyền khi bấm),
 * gửi thử, công tắc tổng, danh sách thiết bị đã bật (đổi tên / tắt riêng / gỡ, kể cả máy khác).
 */
export function PushSettings() {
    const { message } = App.useApp();
    const { token } = theme.useToken();
    const qc = useQueryClient();
    const config = useQuery({
        queryKey: PUSH_CONFIG_QUERY_KEY,
        queryFn: pushApi.getConfig,
        staleTime: 30_000,
    });
    const [env, setEnv] = useState<PushEnvState | null>(null);
    const [ua, setUa] = useState('');
    const [currentId, setCurrentId] = useState<number | null>(null);
    const [busy, setBusy] = useState<'enable' | 'disable' | 'test' | null>(null);
    const [deviceTz, setDeviceTz] = useState<string | undefined>();
    // Bản nháp "Loại thông báo" + "Giờ yên lặng": chỉ gửi request khi bấm Lưu (tránh spam khi bật/tắt liên tục).
    const [draft, setDraft] = useState<PushSettingsPatch>({});

    // Đọc trạng thái thiết bị sau khi mount (tránh lệch SSR) + nhận diện "Thiết bị này" trong danh sách.
    useEffect(() => {
        let alive = true;
        void Promise.resolve()
            .then(() => {
                if (!alive) return null;
                const input = readPushEnv();
                setUa(input.userAgent);
                setEnv(detectPushEnv(input));
                try {
                    setDeviceTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
                } catch {
                    // trình duyệt cũ
                }
                return refreshThisDevice();
            })
            .then((d) => {
                if (!d || !alive) return;
                setCurrentId(d.id);
                qc.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (old) =>
                    old
                        ? {
                              ...old,
                              devices: old.devices.some((x) => x.id === d.id) ? old.devices.map((x) => (x.id === d.id ? d : x)) : [...old.devices, d],
                          }
                        : old,
                );
            });
        return () => {
            alive = false;
        };
    }, [qc]);

    const invalidate = () => qc.invalidateQueries({ queryKey: PUSH_CONFIG_QUERY_KEY });

    const saved = config.data?.settings;
    const changes = useMemo(() => (saved ? diffSettings(saved, draft) : {}), [saved, draft]);
    const changeCount = Object.keys(changes).length;
    const view = saved ? { ...saved, ...draft } : undefined;
    const patchDraft = (p: PushSettingsPatch) => setDraft((d) => ({ ...d, ...p }));
    const invalidQuiet = !!view?.quietEnabled && view.quietStart === view.quietEnd;

    const saveDraft = useMutation({
        mutationFn: () => pushApi.updateSettings(changes),
        onSuccess: (s) => {
            qc.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (old) => (old ? { ...old, settings: s } : old));
            setDraft({});
            message.success('Đã lưu cài đặt thông báo đẩy');
        },
        onError: (e) => message.error(errMsg(e, 'Lưu thất bại')),
    });

    const settings = useMutation({
        mutationFn: pushApi.updateSettings,
        onSuccess: (s) => qc.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (old) => (old ? { ...old, settings: s } : old)),
        onError: (e) => message.error(errMsg(e, 'Lưu thất bại')),
    });
    const update = useMutation({
        mutationFn: ({ id, ...dto }: { id: number; deviceLabel?: string; isActive?: boolean }) => pushApi.update(id, dto),
        onSuccess: (d) =>
            qc.setQueryData<PushConfig>(PUSH_CONFIG_QUERY_KEY, (old) => (old ? { ...old, devices: old.devices.map((x) => (x.id === d.id ? d : x)) } : old)),
        onError: (e) => message.error(errMsg(e, 'Lưu thất bại')),
    });
    const remove = useMutation({
        mutationFn: async (d: PushDevice) => {
            if (d.id === currentId) await disablePushOnThisDevice();
            else await pushApi.remove(d.id);
        },
        onSuccess: (_r, d) => {
            if (d.id === currentId) setCurrentId(null);
            message.success('Đã gỡ thiết bị');
            void invalidate();
        },
        onError: (e) => message.error(errMsg(e, 'Gỡ thất bại')),
    });

    const sendTest = async (id?: number) => {
        setBusy('test');
        try {
            const r = await pushApi.test(id);
            if (r.sent) message.success(`Đã gửi thử tới ${r.sent} thiết bị - kiểm tra thông báo trên máy`);
            else message.warning('Không gửi được - thiết bị có thể đã gỡ đăng ký');
            void invalidate();
        } catch (e) {
            message.error(errMsg(e, 'Gửi thử thất bại'));
        } finally {
            setBusy(null);
        }
    };

    const enable = async () => {
        const key = config.data?.vapidPublicKey;
        if (!key) return;
        setBusy('enable');
        try {
            const d = await enablePushOnThisDevice(key);
            setCurrentId(d.id);
            setEnv('granted');
            message.success('Đã bật thông báo trên thiết bị này');
            await invalidate();
        } catch (e) {
            if (e instanceof PushPermissionError) setEnv(e.permission === 'denied' ? 'denied' : 'default');
            message.error(errMsg(e, 'Không bật được thông báo'));
        } finally {
            setBusy(null);
        }
    };

    const disable = async () => {
        setBusy('disable');
        try {
            await disablePushOnThisDevice();
            setCurrentId(null);
            message.success('Đã tắt thông báo trên thiết bị này');
            await invalidate();
        } catch (e) {
            message.error(errMsg(e, 'Tắt thất bại'));
        } finally {
            setBusy(null);
        }
    };

    if (config.isLoading || env === null) return <Skeleton active />;
    if (config.isError || !config.data) return <Alert type="error" showIcon title="Không tải được cài đặt thông báo đẩy" />;

    const { available, settings: st, devices, modules } = config.data;
    if (!available) {
        return (
            <Alert
                type="info"
                showIcon
                title="Thông báo đẩy chưa được bật trên máy chủ"
                description="Quản trị viên cần cấu hình khoá VAPID cho máy chủ Workbase. Trong lúc chờ, thông báo vẫn hiện trong chuông thông báo như bình thường."
            />
        );
    }

    const current = currentId ? devices.find((d) => d.id === currentId) : undefined;

    let deviceBlock: React.ReactNode;
    if (env === 'ios-needs-install') deviceBlock = <IosInstallGuide />;
    else if (env === 'unsupported')
        deviceBlock = (
            <Alert
                type="warning"
                showIcon
                title="Trình duyệt này không hỗ trợ thông báo đẩy"
                description="Dùng Chrome, Edge, Firefox hoặc Safari bản mới. Trên iPhone/iPad cần iOS 16.4+ và mở Workbase từ Màn hình chính."
            />
        );
    else if (env === 'denied')
        deviceBlock = <Alert type="error" showIcon title="Bạn đã chặn thông báo cho Workbase trên thiết bị này" description={deniedHelp(ua)} />;
    else if (current)
        deviceBlock = (
            <Space wrap>
                <Tag color="success" icon={<BellOutlined />}>
                    Đang bật trên thiết bị này
                </Tag>
                {!current.isActive && <Tag color="warning">Đang tạm tắt (bật lại ở danh sách bên dưới)</Tag>}
                <Button icon={<SendOutlined />} loading={busy === 'test'} onClick={() => void sendTest(current.id)}>
                    Gửi thử
                </Button>
                <Popconfirm title="Tắt thông báo đẩy trên thiết bị này?" okText="Tắt" cancelText="Huỷ" onConfirm={() => void disable()}>
                    <Button danger icon={<StopOutlined />} loading={busy === 'disable'}>
                        Tắt trên thiết bị này
                    </Button>
                </Popconfirm>
            </Space>
        );
    else
        deviceBlock = (
            <Space orientation="vertical" size={8}>
                <Typography.Text type="secondary">
                    Nhận thông báo Workbase ngay cả khi không mở trang (trình duyệt sẽ hỏi quyền - chọn <b>Cho phép</b>).
                </Typography.Text>
                <Button type="primary" icon={<BellOutlined />} loading={busy === 'enable'} onClick={() => void enable()}>
                    Bật thông báo trên thiết bị này
                </Button>
            </Space>
        );

    return (
        <Space orientation="vertical" size={16} style={{ width: '100%', maxWidth: 820 }}>
            <Card size="small" title="Thiết bị này">
                {deviceBlock}
            </Card>

            <Card size="small" title="Cài đặt chung">
                <Space align="start">
                    <Switch
                        checked={st.enabled}
                        loading={settings.isPending}
                        onChange={(v) => settings.mutate({ enabled: v })}
                        aria-label="Nhận thông báo đẩy"
                    />
                    <div>
                        <Typography.Text strong>Nhận thông báo đẩy</Typography.Text>
                        <div>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                Tắt = tạm dừng đẩy tới MỌI thiết bị (vẫn giữ danh sách thiết bị). Thông báo vẫn hiện trong chuông như bình thường.
                            </Typography.Text>
                        </div>
                    </div>
                </Space>
            </Card>

            {view && (
                <>
                    <div style={{ opacity: st.enabled ? 1 : 0.6 }}>
                        <PushTypesCard modules={modules} disabledKeys={view.disabledKeys} onChange={(next) => patchDraft({ disabledKeys: next })} />
                    </div>
                    <div style={{ opacity: st.enabled ? 1 : 0.6 }}>
                        <PushQuietCard value={view} deviceTimezone={deviceTz} onChange={patchDraft} />
                    </div>
                    <div style={{ opacity: st.enabled ? 1 : 0.6 }}>
                        <PushContentCard value={view.contentMode} onChange={(contentMode) => patchDraft({ contentMode })} />
                    </div>
                </>
            )}

            <Card size="small" title={`Thiết bị đã bật (${devices.length}/${MAX_PUSH_DEVICES})`}>
                {devices.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thiết bị nào bật thông báo đẩy" />
                ) : (
                    <div role="list">
                        {devices.map((d, idx) => (
                            <div
                                key={d.id}
                                role="listitem"
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 12,
                                    padding: '10px 0',
                                    borderTop: idx ? `1px solid ${token.colorSplit}` : undefined,
                                }}
                            >
                                <span
                                    style={{
                                        fontSize: 20,
                                        color: token.colorTextSecondary,
                                        flex: 'none',
                                    }}
                                >
                                    {PLATFORM_ICON[d.platform] ?? <MobileOutlined />}
                                </span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <Space size={6} wrap>
                                        <Typography.Text
                                            editable={{
                                                tooltip: 'Đổi tên',
                                                maxLength: 100,
                                                onChange: (v) => {
                                                    const label = v.trim();
                                                    if (label && label !== d.deviceLabel) update.mutate({ id: d.id, deviceLabel: label });
                                                },
                                            }}
                                            style={{ opacity: d.isActive ? 1 : 0.6 }}
                                        >
                                            {d.deviceLabel}
                                        </Typography.Text>
                                        {d.id === currentId && <Tag color="blue">Thiết bị này</Tag>}
                                        {!d.isActive && <Tag>Đang tắt</Tag>}
                                    </Space>
                                    <div>
                                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                            Mở gần nhất: {fmt(d.lastSeenAt)} · Nhận gần nhất: {fmt(d.lastSuccessAt)}
                                        </Typography.Text>
                                    </div>
                                </div>
                                <Space size={4} style={{ flex: 'none' }}>
                                    <Tooltip title={d.isActive ? 'Tạm tắt thiết bị này' : 'Bật lại thiết bị này'}>
                                        <Switch
                                            size="small"
                                            checked={d.isActive}
                                            aria-label={`Bật/tắt ${d.deviceLabel}`}
                                            onChange={(v) => update.mutate({ id: d.id, isActive: v })}
                                        />
                                    </Tooltip>
                                    <Tooltip title="Gửi thử tới thiết bị này">
                                        <Button
                                            size="small"
                                            type="text"
                                            icon={<SendOutlined />}
                                            aria-label={`Gửi thử tới ${d.deviceLabel}`}
                                            disabled={!d.isActive || busy === 'test'}
                                            onClick={() => void sendTest(d.id)}
                                        />
                                    </Tooltip>
                                    <Popconfirm
                                        title={`Gỡ "${d.deviceLabel}"?`}
                                        description="Thiết bị này sẽ không nhận thông báo đẩy nữa (bật lại từ chính thiết bị đó)."
                                        okText="Gỡ"
                                        cancelText="Huỷ"
                                        okButtonProps={{ danger: true }}
                                        onConfirm={() => remove.mutate(d)}
                                    >
                                        <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Gỡ ${d.deviceLabel}`} />
                                    </Popconfirm>
                                </Space>
                            </div>
                        ))}
                    </div>
                )}
            </Card>
            {env !== 'unsupported' && (
                <PushDiagnosticsCard
                    vapidPublicKey={config.data.vapidPublicKey}
                    context={{
                        serverKnows: !!current,
                        serverEnabled: st.enabled,
                        deviceActive: current ? current.isActive : null,
                        quietUntil: st.quietEnabled ? st.quietUntil : null,
                    }}
                />
            )}

            {changeCount > 0 && (
                <div
                    role="region"
                    aria-label="Lưu cài đặt thông báo đẩy"
                    style={{
                        position: 'sticky',
                        bottom: 12,
                        zIndex: 5,
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '10px 14px',
                        borderRadius: token.borderRadiusLG,
                        background: token.colorBgElevated,
                        border: `1px solid ${token.colorPrimaryBorder}`,
                        boxShadow: token.boxShadowSecondary,
                    }}
                >
                    <Typography.Text>
                        Có <b>{changeCount}</b> thay đổi chưa lưu
                    </Typography.Text>
                    <Space>
                        <Button onClick={() => setDraft({})} disabled={saveDraft.isPending}>
                            Huỷ
                        </Button>
                        <Button type="primary" icon={<SaveOutlined />} loading={saveDraft.isPending} disabled={invalidQuiet} onClick={() => saveDraft.mutate()}>
                            Lưu
                        </Button>
                    </Space>
                </div>
            )}
        </Space>
    );
}
