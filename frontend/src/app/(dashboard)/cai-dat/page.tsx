'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { App, Button, Popconfirm, Space, Tabs, Typography, theme } from 'antd';
import { BellOutlined, BgColorsOutlined, CloudSyncOutlined, EyeOutlined, FontSizeOutlined, MenuOutlined, SaveOutlined, UndoOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/common/PageHeader';
import { AppearanceSettings } from '@/components/user-settings/AppearanceSettings';
import { FontSettings } from '@/components/user-settings/FontSettings';
import { SidebarSettings } from '@/components/user-settings/SidebarSettings';
import { SettingsBackup } from '@/components/user-settings/SettingsBackup';
import { PushSettings } from '@/components/user-settings/PushSettings';
import { userPreferencesApi, type CustomFont, type UpdateUserPreferencesPayload, type UserPreferences } from '@/lib/api/user-preferences.api';
import { PREVIEWABLE_KEYS, useUiPrefsStore, type PreviewablePrefs } from '@/lib/stores/ui-prefs.store';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { getVisibleNavItems } from '@/lib/nav-config';
import { USER_PREFERENCES_QUERY_KEY } from '@/lib/hooks/useUserPreferencesSync';
import type { SidebarConfig } from '@/lib/user-settings/sidebar';

const errMsg = (e: unknown) =>
    (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message?.toString() || 'Lưu cài đặt thất bại';

/**
 * Trang "Cài đặt" (giao diện cá nhân): Sáng/Tối, màu chủ đạo, font chữ (+ font tự upload), sắp xếp/nhóm Sidebar.
 * Chỉ ảnh hưởng tài khoản đang đăng nhập; lưu ở BE `/me/preferences` (bảng `user_preferences`).
 * Màu/font/chế độ/cỡ chữ/mật độ/kiểu Sidebar: bấm là XEM TRƯỚC ngay trên toàn giao diện (bản nháp `preview` trong
 * store, KHÔNG gửi request) - chỉ khi bấm "Lưu thay đổi" mới gửi 1 request; "Huỷ" / rời trang / F5 = bỏ nháp.
 * Tránh mỗi lần bấm thử 1 màu là 1 request. Sắp xếp Sidebar: chỉnh xong bấm "Lưu Sidebar" (như trước).
 */
export default function SettingsPage() {
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const user = useAuthStore((s) => s.user);
    const { can } = useMyPermissions();
    const prefs = useUiPrefsStore();
    const isMobile = useIsMobile();
    const { token } = theme.useToken();
    const [tab, setTab] = useState('appearance');
    // Mở thẳng 1 tab qua `?tab=` (vd thông báo đẩy thử dẫn tới `?tab=push`).
    useEffect(() => {
        void Promise.resolve().then(() => {
            const t = new URLSearchParams(window.location.search).get('tab');
            if (t && ['appearance', 'font', 'sidebar', 'push', 'backup'].includes(t)) setTab(t);
        });
    }, []);
    // Giá trị đang hiển thị = bản nháp (nếu có) đè lên giá trị đã lưu.
    const view = { ...prefs, ...(prefs.preview ?? {}) } as typeof prefs;
    const draftCount = prefs.preview ? Object.keys(prefs.preview).length : 0;
    const preview = (p: Partial<PreviewablePrefs>) => prefs.setPreview(p);

    // Rời trang Cài đặt mà chưa lưu -> bỏ nháp (giao diện về như đã lưu). F5 / đóng tab: hỏi trước khi rời.
    const clearPreview = prefs.clearPreview;
    useEffect(() => () => clearPreview(), [clearPreview]);
    useEffect(() => {
        if (!draftCount) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [draftCount]);
    const navItems = useMemo(() => getVisibleNavItems(user?.role, can, user?.isRootAdmin), [user?.role, user?.isRootAdmin, can]);

    const applyServer = (data: UserPreferences) => {
        if (user?.id) prefs.setFromServer(user.id, data);
        queryClient.setQueryData([...USER_PREFERENCES_QUERY_KEY, user?.id], data);
    };

    const update = useMutation({
        mutationFn: (p: UpdateUserPreferencesPayload) => userPreferencesApi.update(p),
        onMutate: (p) => {
            const prev = {
                themeMode: prefs.themeMode,
                primaryColor: prefs.primaryColor,
                fontFamily: prefs.fontFamily,
                fontSize: prefs.fontSize,
                density: prefs.density,
                sidebarTheme: prefs.sidebarTheme,
                sidebarConfig: prefs.sidebarConfig,
            };
            prefs.patch(p);
            return prev;
        },
        onSuccess: applyServer,
        onError: (e, _p, prev) => {
            if (prev) prefs.patch(prev);
            message.error(errMsg(e));
        },
    });

    const saveDraft = async () => {
        const draft = prefs.preview;
        if (!draft) return;
        const payload: UpdateUserPreferencesPayload = {};
        for (const k of PREVIEWABLE_KEYS) if (k in draft) (payload as Record<string, unknown>)[k] = draft[k];
        try {
            await update.mutateAsync(payload);
            prefs.clearPreview();
            message.success('Đã lưu cài đặt giao diện');
        } catch {
            // lỗi đã báo ở onError; bản nháp vẫn giữ để bấm Lưu lại
        }
    };

    const reset = useMutation({
        mutationFn: userPreferencesApi.reset,
        onSuccess: (d) => {
            prefs.clearPreview();
            applyServer(d);
            message.success('Đã khôi phục giao diện mặc định');
        },
        onError: (e) => message.error(errMsg(e)),
    });

    const refetchFonts = (fonts: CustomFont[]) => prefs.patch({ customFonts: fonts });

    return (
        <div>
            <PageHeader
                title="Cài đặt giao diện"
                description="Tuỳ chỉnh giao diện riêng cho tài khoản của bạn: Sáng/Tối, màu chủ đạo, font chữ và cách sắp xếp Sidebar. Không ảnh hưởng người khác."
                extra={
                    <Popconfirm
                        title="Khôi phục toàn bộ giao diện mặc định?"
                        description="Về chế độ Sáng, màu xanh mặc định, font & cỡ chữ mặc định, mật độ Thoải mái, Sidebar như cũ. Font đã upload vẫn được giữ."
                        onConfirm={() => reset.mutate()}
                        okText="Khôi phục"
                        cancelText="Huỷ"
                    >
                        <Button icon={<UndoOutlined />} loading={reset.isPending}>
                            Khôi phục mặc định
                        </Button>
                    </Popconfirm>
                }
            />
            <Tabs
                activeKey={tab}
                onChange={setTab}
                items={[
                    {
                        key: 'appearance',
                        label: (
                            <span>
                                <BgColorsOutlined /> Giao diện & màu
                            </span>
                        ),
                        children: (
                            <AppearanceSettings
                                themeMode={view.themeMode}
                                primaryColor={view.primaryColor}
                                fontSize={view.fontSize}
                                density={view.density}
                                saving={update.isPending}
                                onChange={preview}
                            />
                        ),
                    },
                    {
                        key: 'font',
                        label: (
                            <span>
                                <FontSizeOutlined /> Font chữ
                            </span>
                        ),
                        children: (
                            <FontSettings
                                value={view.fontFamily}
                                customFonts={prefs.customFonts}
                                saving={update.isPending}
                                onSelect={(key) => preview({ fontFamily: key })}
                                onUpload={async (file, name) => {
                                    try {
                                        const f = await userPreferencesApi.uploadFont(file, name);
                                        refetchFonts([...prefs.customFonts, f]);
                                        if (f.viCoverage == null || f.viCoverage >= 100) message.success(`Đã thêm font "${f.name}" - bấm vào thẻ font để dùng`);
                                        return f;
                                    } catch (e) {
                                        message.error(errMsg(e));
                                        return undefined;
                                    }
                                }}
                                onCheck={async (font) => {
                                    try {
                                        const f = await userPreferencesApi.checkFont(font.id);
                                        refetchFonts(prefs.customFonts.map((x) => (x.id === f.id ? f : x)));
                                        message.success(f.viCoverage === 100 ? 'Font đủ dấu tiếng Việt' : `Font thiếu ${[...(f.viMissing ?? '')].length} ký tự tiếng Việt`);
                                    } catch (e) {
                                        message.error(errMsg(e));
                                    }
                                }}
                                canManageShared={can('shared_fonts.manage')}
                                onSharedFontRemoved={() => {
                                    void userPreferencesApi.get().then(applyServer).catch(() => undefined);
                                }}
                                onDelete={async (f) => {
                                    try {
                                        await userPreferencesApi.deleteFont(f.id);
                                        // Font đang xem thử bị xoá -> bỏ khỏi bản nháp.
                                        if (prefs.preview?.fontFamily === `custom:${f.id}`) prefs.setPreview({ fontFamily: prefs.fontFamily });
                                        applyServer(await userPreferencesApi.get());
                                        message.success('Đã xoá font');
                                    } catch (e) {
                                        message.error(errMsg(e));
                                    }
                                }}
                            />
                        ),
                    },
                    {
                        key: 'sidebar',
                        label: (
                            <span>
                                <MenuOutlined /> Sidebar
                            </span>
                        ),
                        children: (
                            <SidebarSettings
                                items={navItems}
                                value={prefs.sidebarConfig}
                                saving={update.isPending}
                                sidebarTheme={view.sidebarTheme}
                                onThemeChange={(v) => preview({ sidebarTheme: v })}
                                onSave={async (cfg: SidebarConfig | null) => {
                                    try {
                                        await update.mutateAsync({ sidebarConfig: cfg });
                                        message.success(cfg ? 'Đã lưu Sidebar' : 'Đã đưa Sidebar về mặc định');
                                    } catch {
                                        // lỗi đã báo ở onError của mutation (và đã hoàn tác)
                                    }
                                }}
                            />
                        ),
                    },
                    {
                        key: 'push',
                        label: (
                            <span>
                                <BellOutlined /> Thông báo đẩy
                            </span>
                        ),
                        children: <PushSettings />,
                    },
                    {
                        key: 'backup',
                        label: (
                            <span>
                                <CloudSyncOutlined /> Sao lưu
                            </span>
                        ),
                        children: (
                            <SettingsBackup
                                current={{
                                    themeMode: prefs.themeMode,
                                    primaryColor: prefs.primaryColor,
                                    fontFamily: prefs.fontFamily,
                                    fontSize: prefs.fontSize,
                                    density: prefs.density,
                                    sidebarTheme: prefs.sidebarTheme,
                                    sidebarConfig: prefs.sidebarConfig,
                                }}
                                customFonts={prefs.customFonts}
                                userName={user?.name}
                                visibleNavKeys={navItems.map((i) => i.key)}
                                saving={update.isPending}
                                onApply={async (payload) => {
                                    await update.mutateAsync(payload);
                                }}
                            />
                        ),
                    },
                ]}
            />
            {draftCount > 0 && (
                <>
                    {/* chừa chỗ để thanh nổi không che nội dung cuối trang */}
                    <div style={{ height: 72 }} />
                    <div
                        role="region"
                        aria-label="Thay đổi chưa lưu"
                        style={{
                            position: 'fixed',
                            zIndex: 1000,
                            bottom: isMobile ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : 20,
                            right: isMobile ? 12 : 28,
                            left: isMobile ? 12 : undefined,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 10,
                            padding: '10px 14px',
                            borderRadius: 10,
                            background: token.colorBgElevated,
                            border: `1px solid ${token.colorPrimaryBorder}`,
                            boxShadow: token.boxShadowSecondary,
                        }}
                    >
                        <Typography.Text>
                            <EyeOutlined style={{ color: token.colorPrimary, marginRight: 6 }} />
                            Đang xem trước <b>{draftCount}</b> thay đổi - chưa lưu
                        </Typography.Text>
                        <Space>
                            <Button onClick={prefs.clearPreview} disabled={update.isPending}>
                                Huỷ
                            </Button>
                            <Button type="primary" icon={<SaveOutlined />} loading={update.isPending} onClick={() => void saveDraft()}>
                                Lưu thay đổi
                            </Button>
                        </Space>
                    </div>
                </>
            )}
        </div>
    );
}
