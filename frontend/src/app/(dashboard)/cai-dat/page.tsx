'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { App, Button, Popconfirm, Tabs } from 'antd';
import { BgColorsOutlined, CloudSyncOutlined, FontSizeOutlined, MenuOutlined, UndoOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/common/PageHeader';
import { AppearanceSettings } from '@/components/user-settings/AppearanceSettings';
import { FontSettings } from '@/components/user-settings/FontSettings';
import { SidebarSettings } from '@/components/user-settings/SidebarSettings';
import { SettingsBackup } from '@/components/user-settings/SettingsBackup';
import { userPreferencesApi, type CustomFont, type UpdateUserPreferencesPayload, type UserPreferences } from '@/lib/api/user-preferences.api';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';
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
 * Màu/font/chế độ: bấm là áp dụng ngay (cập nhật store trước, lỗi thì hoàn tác). Sidebar: chỉnh xong bấm "Lưu Sidebar".
 */
export default function SettingsPage() {
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const user = useAuthStore((s) => s.user);
    const { can } = useMyPermissions();
    const prefs = useUiPrefsStore();
    const [tab, setTab] = useState('appearance');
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

    const reset = useMutation({
        mutationFn: userPreferencesApi.reset,
        onSuccess: (d) => {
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
                                themeMode={prefs.themeMode}
                                primaryColor={prefs.primaryColor}
                                fontSize={prefs.fontSize}
                                density={prefs.density}
                                saving={update.isPending}
                                onChange={(p) => update.mutate(p)}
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
                                value={prefs.fontFamily}
                                customFonts={prefs.customFonts}
                                saving={update.isPending}
                                onSelect={(key) => update.mutate({ fontFamily: key })}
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
                                sidebarTheme={prefs.sidebarTheme}
                                onThemeChange={(v) => update.mutate({ sidebarTheme: v })}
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
        </div>
    );
}
