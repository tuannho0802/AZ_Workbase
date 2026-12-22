'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Layout, Menu, Avatar, Dropdown, Button, Drawer, ConfigProvider, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { MenuProps } from 'antd';
import {
  LogoutOutlined,
  UserOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MenuOutlined,
  HomeOutlined,
  CalendarOutlined,
  SettingOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/lib/stores/auth.store';
import { logoutThenRedirect } from '@/lib/auth/logout-redirect';
import { getVisibleNavItems, NAV_ITEMS } from '@/lib/nav-config';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useSidebarBadgeCounts } from '@/lib/hooks/useSidebarBadgeCounts';
import { getUserActive, subscribeUserActivity } from '@/lib/hooks/useUserActivity';
import { useCachedImage, buildImageCacheKey } from '@/lib/hooks/useCachedImage';
import { useQueryClient } from '@tanstack/react-query';
import { fetchMeCached, ME_MAX_AGE_MS } from '@/lib/hooks/useMe';
import { CountBadge } from '@/components/common/CountBadge';
import { getNavBadgeProps } from '@/lib/nav-badge';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { NotificationDetailModal } from '@/components/notifications/NotificationDetailModal';
import { CommandPaletteHost } from '@/components/common/CommandPaletteHost';
import { HeaderSearchTrigger } from '@/components/common/HeaderSearchTrigger';
import { PageGuideButton } from '@/components/guides/PageGuideButton';
import { useRoleColorMap } from '@/lib/hooks/useRoleColorMap';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import Image from 'next/image';
import logo from '../../app/logo.png';
import { HorizontalScrollHint } from '@/components/common/HorizontalScrollHint';
import { useEffectivePref, useUiPrefsStore } from '@/lib/stores/ui-prefs.store';
import { useUserPreferencesSync } from '@/lib/hooks/useUserPreferencesSync';
import { usePushDeviceSync } from '@/lib/hooks/usePushDeviceSync';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { resolveSidebar } from '@/lib/user-settings/sidebar';
import { sidebarColors } from '@/lib/user-settings/sidebar-theme';
import { ensureGroupOpen, nextOpenGroups, readOpenGroups, writeOpenGroups } from '@/lib/user-settings/sidebar-open';
import { themeBg } from '@/lib/user-settings/themed-colors';

dayjs.locale('vi');

const { Header, Content, Sider, Footer } = Layout;

// Nhãn + icon hiển thị ở Header ứng với từng `selectedKey` - TÁI SỬ DỤNG
// đúng dữ liệu đã khai báo ở nav-config.tsx (1 nguồn duy nhất với Sidebar/
// Trang chủ, xem giải thích ở đầu file đó) thay vì viết lại 1 bảng riêng dễ
// lệch theo thời gian. Chỉ thêm key 'home' (mục Trang chủ gắn cứng ở Sider,
// không qua nav-config).
const PAGE_META: Record<string, { label: string; icon: React.ReactNode }> = {
  home: { label: 'Trang chủ', icon: <HomeOutlined /> },
  ...Object.fromEntries(NAV_ITEMS.map((item) => [item.key, { label: item.label, icon: item.icon }])),
};

const ROLE_LABEL: Record<string, string> = {
  admin: 'Quản trị viên',
  assistant: 'Trợ lý',
  manager: 'Quản lý',
  employee: 'Nhân viên',
};

/** Logo dùng chung cho Header và Footer - điểm nhận diện xuyên suốt. Dùng
 * `next/image` với import tĩnh (KHÔNG phải `<img src="../../.../logo.png">`
 * - đó là path hệ thống file, trình duyệt không hiểu; import tĩnh để
 * Next.js tự resolve đúng URL đã build/tối ưu). Logo gốc là PNG nền trong
 * suốt 1254x1254 (vuông) - không cần khung nền/gradient bao quanh nữa, chỉ
 * cần khung bo góc nhẹ để không bị "trôi nổi" giữa nền trắng của Header. */
function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.24,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <Image src={logo} alt="AZWorkbase" width={size} height={size} style={{ objectFit: 'contain' }} priority />
    </div>
  );
}

/** Tuổi tối đa của cache `/users/me` mà vòng tự-lành avatar chấp nhận dùng lại. Xấu nhất ≈ 30 (BE tái dùng URL) + 15 + 8 (nhịp vòng) = 53 phút < 60 phút TTL URL avatar. */
// [AGENT] OLD CODE (giữ để rollback): const ME_CACHE_MAX_AGE_MS = 7 * 60 * 1000;
// [AGENT] OLD CODE (giữ để rollback): const ME_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
const ME_CACHE_MAX_AGE_MS = ME_MAX_AGE_MS; // role/vị trí đổi đã có permSig invalidate ME_KEY; tự sửa hồ sơ -> refreshMe

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, isHydrated, logout } = useAuthStore();
  // Cache theo avatarKey (ổn định) - tránh tải lại avatar mỗi lần layout
  // render lại dù avatarUrl (đã ký) đổi liên tục giữa các lần fetch. Dùng
  // chung buildImageCacheKey() với AvatarUpload/storage-img (xem comment ở
  // useCachedImage.ts) - tránh cache trùng 2 bản cho cùng 1 avatar.
  const sidebarAvatarSrc = useCachedImage(
    user?.avatarKey ? buildImageCacheKey('avatars', user.avatarKey) : user?.avatarKey,
    user?.avatarUrl,
  );
  const { can } = useMyPermissions();
  const { getRoleColor } = useRoleColorMap();
  const [selectedKey, setSelectedKey] = useState('customers');
  // Cài đặt cá nhân: đồng bộ từ BE (màu/font/sáng-tối áp ở AppThemeProvider; sidebar áp ngay dưới đây).
  useUserPreferencesSync(user?.id);
  usePushDeviceSync(user?.id); // thông báo đẩy: đăng ký Service Worker + làm mới thiết bị này
  const sidebarConfig = useUiPrefsStore((s) => s.sidebarConfig);
  const sidebarTheme = useEffectivePref('sidebarTheme'); // gồm bản nháp xem trước ở trang Cài đặt
  const sidebarAccordion = useUiPrefsStore((s) => s.sidebarAccordion);
  const isDark = useResolvedThemeMode() === 'dark';
  // Màu nền/chữ/viền của khung dashboard lấy từ theme antd -> tự đổi theo Sáng/Tối và màu chủ đạo.
  const { token } = theme.useToken();
  // Kiểu Sidebar (GĐ D #5): Tối / Sáng / Theo màu chủ đạo - dùng chung cho Sider, Drawer mobile và trang Cài đặt.
  const sbc = sidebarColors(sidebarTheme, token);
  // Nhóm sidebar đang mở (khi bật "Nhóm menu", GĐ D #8): nhớ theo máy + theo user (localStorage), chưa có thì mở
  // nhóm chứa trang hiện tại. `uid` để nạp lại khi đổi tài khoản (điều chỉnh state lúc render).
  const [openGroups, setOpenGroups] = useState<{ uid?: number; ids: string[] | null; sel?: string }>({ ids: null });
  if (user?.id && openGroups.uid !== user.id) setOpenGroups({ uid: user.id, ids: readOpenGroups(user.id) });
  const [collapsed, setCollapsed] = useState(false);
  // S1 (PLAN_MOBILE_SIDEBAR.md): < 992px -> Sidebar cố định được thay bằng Drawer mở từ nút hamburger ở Header.
  const isMobile = useIsMobile();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const badgeCounts = useSidebarBadgeCounts();
  const [todayLabel, setTodayLabel] = useState('');

  // Tính ngày ở client sau khi mount (KHÔNG tính ngay lúc render) để tránh
  // hydration mismatch giữa server render và client - giờ hệ thống server
  // (Vercel, có thể không phải GMT+7) và giờ trình duyệt người dùng có thể
  // lệch nhau đúng lúc gần nửa đêm, khiến chuỗi ngày server render ra khác
  // với client, React sẽ cảnh báo/ghi đè hydration.
  useEffect(() => {
    const label = dayjs().format('dddd, DD/MM/YYYY');
    setTodayLabel(label.charAt(0).toUpperCase() + label.slice(1));
  }, []);

  // Load sidebar state from localStorage
  useEffect(() => {
    // UX-STORAGE-01 (audit 14/12/2026): trình duyệt chặn bộ nhớ (Safari riêng
    // tư, chính sách công ty) làm localStorage ném lỗi -> không để vỡ layout.
    try {
      const savedState = localStorage.getItem('sidebar_collapsed');
      if (savedState !== null) {
        setCollapsed(savedState === 'true');
      }
    } catch {
      /* bỏ qua - dùng trạng thái mặc định */
    }
  }, []);

  // ⚠️ FIX BUG THẬT (root cause vụ "Profile OK nhưng avatar Header/Sidebar ở
  // MỌI trang khác vẫn còn `x-amz-checksum-mode=ENABLED` dù backend đã fix +
  // restart"): `user.avatarUrl` trong store này được set DUY NHẤT 1 LẦN lúc
  // login (xem auth.store.ts - persist qua cookie), sau đó KHÔNG BAO GIỜ tự
  // refetch khi chuyển trang - khác với `/profile` (page đó tự gọi
  // `usersApi.getMe()` mới toanh mỗi lần mount). Hệ quả: nếu user đăng nhập
  // TRƯỚC lúc backend được fix (tắt flexible-checksums) hoặc trước lúc URL
  // hết hạn (AVATAR_GET_TTL_SECONDS=3600s ở uploads.service.ts), avatar Header/
  // Sidebar dùng lại `avatarUrl` CŨ đã ký từ session login đó mãi mãi, không
  // tự "tự lành" dù backend đã đúng - phải logout/login lại thủ công mới hết.
  // Fix: layout bọc TẤT CẢ trang trong (dashboard) nên gọi lại `/users/me`
  // 1 lần lúc mount + định kỳ (< 600s để URL luôn còn hạn) để merge
  // avatarUrl/avatarKey mới nhất vào store - tự lành, không cần user
  // logout/login lại mỗi khi backend đổi cách ký URL hoặc URL cũ hết hạn.
  useEffect(() => {
    if (!isAuthenticated || !isHydrated) return;

    let cancelled = false;

    const refreshAvatar = async () => {
      try {
        // [AGENT] OLD CODE (giữ để rollback): const fresh = await usersApi.getMe();
        // NEW (Plan CPU Mục 4): dùng cache chung ['users','me'] - trang chủ/profile vừa tải trong vòng ~7 phút thì KHÔNG gọi lại.
        // 7 phút < nhịp 8 phút của vòng này (chừa dư để không bỏ lỡ nhịp) << 60 phút TTL URL avatar.
        const fresh = await fetchMeCached(queryClient, ME_CACHE_MAX_AGE_MS);
        if (cancelled) return;
        const current = useAuthStore.getState().user;
        if (!current) return;
        // Chỉ merge avatarUrl/avatarKey/isRootAdmin - KHÔNG ghi đè các field
        // khác của user (vd role/department có thể đang được quản lý bởi
        // luồng khác), tránh side-effect ngoài ý muốn.
        //
        // ⚠️ FIX BUG THẬT (Switch "Root Admin" ở /users biến mất dù DB đã
        // đúng `is_root_admin=1`): CÙNG NGUYÊN NHÂN với bug avatarUrl ở
        // JSDoc trên - `user.isRootAdmin` chỉ được set 1 LẦN lúc login, nếu
        // session (cookie 7 ngày) được tạo TRƯỚC lúc migration
        // AddIsRootAdminToUsers backfill DB hoặc TRƯỚC lúc 1 Root Admin
        // khác vừa bật cờ cho tài khoản này, cookie giữ giá trị cũ mãi mãi
        // cho tới khi tự logout/login lại. Merge thêm field này vào vòng
        // tự-lành sẵn có để không cần bắt user logout/login thủ công.
        if (
          current.avatarUrl !== fresh.avatarUrl ||
          current.avatarKey !== fresh.avatarKey ||
          !!current.isRootAdmin !== !!fresh.isRootAdmin
        ) {
          useAuthStore.getState().setUser({
            ...current,
            avatarUrl: fresh.avatarUrl ?? null,
            avatarKey: fresh.avatarKey ?? null,
            isRootAdmin: !!fresh.isRootAdmin,
          });
        }
      } catch {
        // Im lặng bỏ qua - đây chỉ là refresh nền, không phải hành động
        // người dùng chủ động chờ kết quả; lỗi mạng tạm thời không nên làm
        // phiền UI (avatar cũ vẫn hiển thị được, chỉ là chưa refresh).
      }
    };

    // [AGENT] OLD CODE (giữ lại để rollback):
    //   refreshAvatar();
    //   const intervalId = setInterval(refreshAvatar, 8 * 60 * 1000);
    // setInterval chạy cả khi tab ẩn/bỏ treo -> /users/me (endpoint tốn CPU nhất trong log
    // CPU_TIMING) vẫn bị gọi 24/7. NEW: bỏ qua nhịp khi tab ẩn hoặc người dùng đã bỏ treo
    // (xem useUserActivity.ts); khi quay lại mà đã quá 8 phút kể từ lần refresh trước thì
    // làm mới ngay (URL presigned TTL 60 phút nên vẫn còn dư an toàn).
    const AVATAR_REFRESH_MS = 8 * 60 * 1000;
    let lastRefreshAt = Date.now();
    const runRefresh = () => {
      lastRefreshAt = Date.now();
      void refreshAvatar();
    };

    // 8 phút << 60 phút TTL của presigned URL (AVATAR_GET_TTL_SECONDS) - đảm
    // bảo avatarUrl trong store luôn còn hạn cho session mở lâu, và tự lành
    // nhanh (không cần chờ tới 1h) nếu backend vừa được fix/redeploy.
    runRefresh();
    const intervalId = setInterval(() => {
      if (document.hidden || !getUserActive()) return;
      runRefresh();
    }, AVATAR_REFRESH_MS);
    const unsubscribeActivity = subscribeUserActivity(() => {
      if (getUserActive() && Date.now() - lastRefreshAt >= AVATAR_REFRESH_MS) runRefresh();
    });

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      unsubscribeActivity();
    };
  }, [isAuthenticated, isHydrated, queryClient]);

  const handleToggleSidebar = () => {
    const newState = !collapsed;
    setCollapsed(newState);
    try {
      localStorage.setItem('sidebar_collapsed', String(newState));
    } catch {
      /* UX-STORAGE-01: không lưu được thì chỉ mất ghi nhớ, sidebar vẫn đóng/mở */
    }
  };

  useEffect(() => {
    let newKey = 'customers'; // default

    if (pathname === '/') {
      // Trang chủ mới - phải check TRƯỚC mọi nhánh includes() bên dưới vì
      // '/' không match includes() của bất kỳ path con nào, nhưng cũng
      // không được rơi vào default 'customers' (sẽ sáng nhầm menu).
      newKey = 'home';
    } else if (pathname.includes('/tin-tuc')) {
      newKey = 'tin-tuc';
    } else if (pathname.includes('/users')) {
      newKey = 'users';
    } else if (pathname.includes('/profile')) {
      newKey = 'profile';
    } else if (pathname.includes('/audit-logs')) {
      newKey = 'audit-logs';
    } else if (pathname.includes('/security-activity')) {
      // Thiếu nhánh này thì /security-activity rơi về default 'customers' -> Header hiện
      // "Khách hàng" và sidebar sáng nhầm mục Khách hàng (key khớp nav-config.tsx).
      newKey = 'security-activity';
    } else if (pathname.includes('/system-health')) {
      newKey = 'system-health';
    } else if (pathname.includes('/bao-cao-kpi-fanpage')) {
      newKey = 'bao-cao-kpi-fanpage';
    } else if (pathname.includes('/chia-data')) {
      newKey = 'chia-data';
    } else if (pathname.includes('/customers/reports/invalid-data')) {
      // Check TRƯỚC nhánh '/customers' bên dưới, vì
      // '/customers/reports/invalid-data' cũng match '/customers' ->
      // nếu để sau, menu sẽ luôn highlight nhầm mục "Khách hàng".
      newKey = 'invalid-data-report';
    } else if (pathname.includes('/customers')) {
      newKey = 'customers';
    } else if (pathname.includes('/nghi-phep')) {
      newKey = 'nghi-phep';
    } else if (pathname.includes('/duyet-phep')) {
      newKey = 'duyet-phep';
    } else if (pathname.includes('/vi-tri')) {
      newKey = 'vi-tri';
    } else if (pathname.includes('/quan-ly-trang-thai-cong-viec')) {
      newKey = 'quan-ly-trang-thai-cong-viec';
    } else if (pathname.includes('/cong-viec-dinh-ky')) {
      newKey = 'cong-viec-dinh-ky';
    } else if (pathname.includes('/lich-su-cong-viec')) {
      newKey = 'lich-su-cong-viec';
    } else if (pathname.includes('/hieu-suat-cong-viec')) {
      newKey = 'hieu-suat-cong-viec';
    } else if (pathname.includes('/trash-can')) {
      newKey = 'trash-can';
    } else if (pathname.includes('/quan-ly-phu-trach')) {
      newKey = 'quan-ly-phu-trach';
    } else if (pathname.includes('/quan-ly-loai-phep')) {
      newKey = 'quan-ly-loai-phep';
    } else if (pathname.includes('/quan-ly-status-khach')) {
      newKey = 'quan-ly-status-khach';
    } else if (pathname.includes('/nguon-media')) {
      // Thiếu nhánh này khiến pathname rơi qua hết mọi else-if rồi giữ
      // nguyên default 'customers' -> sidebar luôn sáng nhầm "Khách hàng"
      // dù đang đứng ở trang /nguon-media (đúng bug trong ảnh bạn gửi).
      newKey = 'nguon-media';
    } else if (pathname.includes('/nhom-toi-quan-ly')) {
      // Check TRƯỚC '/nhom-lien-ket' bên dưới, vì '/nhom-toi-quan-ly' không
      // chứa '/nhom-lien-ket' nên thứ tự không bắt buộc, nhưng đặt cùng chỗ
      // cho dễ theo dõi 2 route liên quan nhau.
      newKey = 'nhom-toi-quan-ly';
    } else if (pathname.includes('/nhom-lien-ket')) {
      newKey = 'nhom-lien-ket';
    } else if (pathname.includes('/attendance-device')) {
      newKey = 'attendance-device';
      } else if (pathname.includes('/phan-quyen')) {
      newKey = 'phan-quyen';
    } else if (pathname.includes('/reports')) {
      newKey = 'reports';
    } else if (pathname.includes('/phong-ban')) {
      newKey = 'phong-ban';
    } else if (pathname.includes('/thong-bao/gui')) {
      // Check TRƯỚC nhánh '/thong-bao' generic bên dưới (cùng bug pattern
      // '/customers/reports/invalid-data' trước '/customers'): 2 sub-route
      // mới của Thông báo thủ công đều chứa '/thong-bao' nên phải đặt
      // nhánh cụ thể hơn lên trước, nếu không sidebar luôn sáng nhầm mục
      // cha "Thông báo" (hộp thư cá nhân) dù đang đứng ở "Gửi thông báo"/
      // "Thông báo đã gửi".
      newKey = 'thong-bao-gui';
    } else if (pathname.includes('/thong-bao/da-gui')) {
      newKey = 'thong-bao-da-gui';
    } else if (pathname.includes('/thong-bao')) {
      newKey = 'thong-bao';
    } else if (pathname.includes('/storage-img')) {
      // Thiếu nhánh này sẽ để sidebar sáng nhầm mục cũ (đúng bug pattern
      // '/nguon-media' đã sửa trước đó - route mới luôn phải thêm vào đây).
      newKey = 'storage-img';
    } else if (pathname.includes('/quan-ly-utm')) {
      // Thiếu nhánh này thì /quan-ly-utm rơi về default 'customers' -> Header hiện
      // "Khách hàng" và sidebar sáng nhầm mục Khách hàng (key khớp nav-config.tsx).
      newKey = 'quan-ly-utm';
    } else if (pathname.includes('/fanpage')) {
      // Thiếu nhánh này thì /fanpage rơi về default 'customers' -> Header/sidebar sáng nhầm mục Khách hàng.
      newKey = 'fanpage';
    } else if (pathname.includes('/cong-cu-tai-lieu')) {
      newKey = 'cong-cu-tai-lieu';
    } else if (pathname.includes('/huong-dan')) {
      newKey = 'huong-dan';
    } else if (pathname.includes('/cai-dat')) {
      newKey = 'cai-dat';
    }
    
    setSelectedKey(newKey);
  }, [pathname]);

  // Đổi trang hoặc đổi cỡ màn hình (xoay/resize) -> luôn đóng Drawer, tránh kẹt Drawer mở khi bấm Back.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname, isMobile]);

  useEffect(() => {
    if (isHydrated && !isAuthenticated) {
      // Force a clean redirect to clear any bad state
      window.location.href = '/login?from=' + encodeURIComponent(window.location.pathname);
    }
  }, [isAuthenticated, isHydrated]);

  // P6: tài khoản bị buộc đổi mật khẩu không được vào dashboard (mọi API đều bị BE chặn 403) -> sang trang đổi.
  const mustChangePassword = !!user?.mustChangePassword;
  useEffect(() => {
    if (isHydrated && isAuthenticated && mustChangePassword) {
      window.location.href = '/change-password-required';
    }
  }, [isAuthenticated, isHydrated, mustChangePassword]);

  // FIX (rà soát A4): chờ logout() xoá xong token/cookie rồi mới rời trang - xem lib/auth/logout-redirect.ts.
  const handleLogout = () => {
    void logoutThenRedirect(logout);
  };

  // HYDRATION SHIELD: Wait for Zustand to load from cookies
  if (!isHydrated || !isAuthenticated || mustChangePassword) {
    return (
      // Màu theo biến CSS của script chống nháy -> đang ở chế độ Tối thì màn chờ cũng tối, không chớp trắng.
      <div className="flex h-screen w-screen flex-col items-center justify-center" style={{ background: 'var(--az-bg)' }}>
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        <div className="mt-4 font-medium" style={{ color: 'var(--az-text-secondary)' }}>
          {!isHydrated ? 'Đang đồng bộ dữ liệu...' : 'Đang chuyển hướng...'}
        </div>
      </div>
    );
  }

  const handleNavigate = (path: string) => {
    router.push(path);
    if (isMobile) setDrawerOpen(false);
  };

  // Menu dùng CHUNG cho Sider (desktop) và Drawer (mobile) - cùng `getVisibleNavItems` nên 2 nơi luôn khớp nhau.
  // Thứ tự / nhóm theo Cài đặt cá nhân (resolveSidebar) - chỉ SẮP XẾP các mục đã lọc quyền, không làm lộ mục bị ẩn.
  const toMenuItem = (item: ReturnType<typeof getVisibleNavItems>[number]) => ({
    key: item.key,
    icon: item.icon,
    label: (
      <CountBadge {...getNavBadgeProps(item.key, badgeCounts)}>
        {item.label}
      </CountBadge>
    ),
    onClick: () => handleNavigate(item.path),
  });
  const resolvedSidebar = resolveSidebar(getVisibleNavItems(user?.role, can, user?.isRootAdmin), sidebarConfig);
  const groupKeyOfSelected =
    resolvedSidebar.mode === 'groups'
      ? resolvedSidebar.groups.find((g) => g.items.some((i) => i.key === selectedKey))?.id
      : undefined;
  // Vào trang thuộc nhóm đang đóng -> mở thêm nhóm đó (không đóng các nhóm khác, trừ chế độ "Chỉ mở 1 nhóm").
  if (openGroups.uid && openGroups.sel !== selectedKey) {
    setOpenGroups({ ...openGroups, sel: selectedKey, ids: openGroups.ids && ensureGroupOpen(openGroups.ids, groupKeyOfSelected, sidebarAccordion) });
  }
  const openGroupIds = openGroups.ids ?? (groupKeyOfSelected ? [groupKeyOfSelected] : []);
  const changeOpenGroups = (keys: string[]) => {
    const ids = nextOpenGroups(openGroupIds, keys.map((k) => k.replace(/^grp:/, '')), sidebarAccordion);
    setOpenGroups({ ...openGroups, ids });
    if (user?.id) writeOpenGroups(user.id, ids);
  };
  const siderCollapsed = collapsed && !isMobile;
  const favoriteMenuItems: MenuProps['items'] = resolvedSidebar.favorites.length
    ? siderCollapsed
      ? [...resolvedSidebar.favorites.map(toMenuItem), { type: 'divider' as const }]
      : [{ type: 'group' as const, key: 'grp-fav', label: 'Yêu thích', children: resolvedSidebar.favorites.map(toMenuItem) }]
    : [];
  const menuItems: MenuProps['items'] = [
    {
      key: 'home',
      icon: <HomeOutlined />,
      label: 'Trang chủ',
      onClick: () => handleNavigate('/'),
    },
    // GĐ D #7: trang ghim (Yêu thích) ngay dưới Trang chủ - không lặp lại ở danh sách/nhóm bên dưới.
    ...favoriteMenuItems,
    // Toàn bộ mục còn lại lấy từ nav-config.tsx - CÙNG 1 nguồn với
    // trang chủ (/) - sửa role-gate hay thêm/bớt mục chỉ cần sửa 1
    // chỗ duy nhất, không lệch giữa sidebar và trang chủ.
    ...(resolvedSidebar.mode === 'flat'
      ? resolvedSidebar.items.map(toMenuItem)
      : resolvedSidebar.groups.map((g) => ({
          key: `grp:${g.id}`,
          icon: <AppstoreOutlined />,
          label: g.name,
          children: g.items.map(toMenuItem),
        }))),
  ];
  const menuEl = (
    <Menu
      theme={sbc.menuTheme}
      mode="inline"
      selectedKeys={[selectedKey]}
      style={{ background: sbc.bg, borderInlineEnd: 0 }}
      {...(resolvedSidebar.mode === 'groups' && !siderCollapsed
        ? {
            openKeys: openGroupIds.map((id) => `grp:${id}`),
            onOpenChange: changeOpenGroups,
          }
        : {})}
      items={menuItems}
    />
  );
  const navMenu = sbc.menuTokens ? <ConfigProvider theme={{ components: { Menu: sbc.menuTokens } }}>{menuEl}</ConfigProvider> : menuEl;
  // Vòng nền quanh số đếm trên menu (CountBadge) khớp nền Sidebar.
  const siderVars = { '--az-sider-bg': sbc.bg } as React.CSSProperties;

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {!isMobile && (
        <Sider 
          theme={sbc.menuTheme}
          style={{ ...siderVars, background: sbc.bg, borderInlineEnd: sbc.border ? `1px solid ${sbc.border}` : undefined }}
          collapsible 
          collapsed={collapsed} 
          onCollapse={setCollapsed}
          // Bật "Nhóm menu" (Cài đặt) -> rộng hơn chút cho tên nhóm + mũi tên không bị cắt.
          width={resolvedSidebar.mode === 'groups' ? 240 : 220}
          collapsedWidth={64}
          trigger={null}
        >
          <div className="p-4 flex items-center justify-between">
            {!collapsed && (
              <div className="text-xl font-bold truncate" style={{ color: sbc.text }}>
                AZWorkbase
              </div>
            )}
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={handleToggleSidebar}
              style={{ color: sbc.text, marginLeft: collapsed ? 'auto' : 0, marginRight: collapsed ? 'auto' : 0 }}
            />
          </div>
          {navMenu}
        </Sider>
      )}

      {isMobile && (
        <Drawer
          placement="left"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          size="min(280px, 85vw)"
          rootClassName="az-nav-drawer"
          rootStyle={{ ['--az-sider-text' as string]: sbc.text }}
          title={<span style={{ color: sbc.text, fontWeight: 700 }}>AZWorkbase</span>}
          styles={{
            header: { background: sbc.bg, borderBottom: `1px solid ${sbc.border ?? 'rgba(255,255,255,0.12)'}` },
            body: { ...siderVars, padding: 0, background: sbc.bg, paddingBottom: 'env(safe-area-inset-bottom, 0px)' },
          }}
        >
          {navMenu}
        </Drawer>
      )}

      <Layout style={{ flex: 1, overflow: 'hidden', minWidth: 0 }}>
        <Header
          // ⚠️ Bug đã fix trước đó: AntD Layout.Header mặc định nền TỐI
          // (#001529) dù Sider để theme="dark" - Header không tự ăn theo.
          // CSS AntD tự inject (@ant-design/cssinjs) có thể nạp SAU Tailwind
          // trong <head>, cùng độ ưu tiên -> nạp sau thắng -> nền vẫn tối,
          // chữ không set màu riêng nên mặc định đen -> chữ đen trên nền
          // tối. Dùng inline `style` để CHẮC CHẮN thắng mọi CSS khác.
          style={{
            background: token.colorBgContainer,
            paddingInline: isMobile ? 12 : 24,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
            position: 'relative',
            zIndex: 1,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 14, minWidth: 0 }}>
            {isMobile && (
              <Button
                type="text"
                aria-label="Mở menu"
                icon={<MenuOutlined />}
                onClick={() => setDrawerOpen(true)}
                className="touch-target"
              />
            )}
            <div
              style={{
                width: isMobile ? 32 : 40,
                height: isMobile ? 32 : 40,
                flexShrink: 0,
                borderRadius: 10,
                background: token.colorPrimaryBg,
                color: token.colorPrimary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 18,
              }}
            >
              {PAGE_META[selectedKey]?.icon ?? <HomeOutlined />}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25, minWidth: 0 }}>
              {!isMobile && (
                <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.6, color: token.colorTextTertiary, textTransform: 'uppercase' }}>
                  AZWorkbase
                </span>
              )}
              <span
                style={{
                  fontSize: isMobile ? 16 : 17,
                  fontWeight: 600,
                  color: token.colorText,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {PAGE_META[selectedKey]?.label ?? 'Trang chủ'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 4 : 20, flexShrink: 0 }}>
            {/* Ô tìm nhanh - mở command palette, placeholder gợi ý Ctrl + K (PLAN_HARDENING P8) */}
            <HeaderSearchTrigger />
            {/* Nút "Xem hướng dẫn trang này" - tự ẩn nếu bài chưa có/không thuộc đối tượng của người xem (PLAN_GUIDES_CONTENT §2.4) */}
            <PageGuideButton navKey={selectedKey} />
            {!isMobile && todayLabel && (
              <span style={{ fontSize: 13, color: token.colorTextTertiary, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarOutlined />
                {todayLabel}
              </span>
            )}
            {/* Chuông thông báo (Notification Phase 4) - polling 60s + toast */}
            <NotificationBell />
            {!isMobile && <div style={{ width: 1, height: 28, background: token.colorBorderSecondary }} />}
            <Dropdown
              // Mobile không có hover -> mở bằng chạm.
              trigger={isMobile ? ['click'] : ['hover']}
              menu={{
                items: [
                  // Mobile ẩn tên/role ở Header cho gọn -> đưa lên đầu menu avatar.
                  ...(isMobile
                    ? [
                        {
                          key: 'user-info',
                          disabled: true,
                          label: `${user?.name ?? ''} · ${ROLE_LABEL[user?.role ?? ''] ?? user?.role ?? ''}`,
                        },
                        { type: 'divider' as const },
                      ]
                    : []),
                  {
                    key: 'settings',
                    icon: <SettingOutlined />,
                    label: 'Cài đặt giao diện',
                    onClick: () => router.push('/cai-dat'),
                  },
                  { type: 'divider' as const },
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: 'Đăng xuất',
                    onClick: handleLogout,
                  },
                ],
              }}
            >
              <div className="touch-target" style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                <Avatar
                  src={sidebarAvatarSrc || user?.avatarUrl || undefined}
                  icon={!user?.avatarUrl ? <UserOutlined /> : undefined}
                  style={{ background: 'linear-gradient(135deg, #1890ff 0%, #0a3d91 100%)' }}
                />
                {!isMobile && (
                <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: token.colorText }}>{user?.name}</span>
                  <Tag
                    color={getRoleColor(user?.role)}
                    style={{ margin: 0, fontSize: 11, lineHeight: '16px', padding: '0 6px' }}
                  >
                    {ROLE_LABEL[user?.role ?? ''] ?? user?.role}
                  </Tag>
                </div>
                )}
              </div>
            </Dropdown>
          </div>
        </Header>

        <Content 
          className={`${isMobile ? 'm-2' : 'm-6'} overflow-auto`}
          style={{ 
            background: token.colorBgContainer,
            borderRadius: '8px',
            minHeight: '280px'
          }}
        >
          {/* `dash-content`: trên mobile, trang nào tự bọc thêm `padding: 24` (khoảng 18 trang) sẽ bị bỏ lớp đệm
              thừa đó (globals.css) - trước đây đệm 2 lần (12 + 24px mỗi bên) làm khung nội dung hẹp hẳn lại. */}
          <div className="dash-content" style={{ padding: isMobile ? 12 : 24 }}>
            {children}
          </div>
        </Content>

        {/* Bảng bị tràn ngang -> chỉ dẫn "Shift + lăn chuột để cuộn ngang" ở góc phải trên (mọi trang, không sửa từng bảng). */}
        <HorizontalScrollHint />

        {/* Modal chi tiết thông báo thủ công - mở qua useNotificationUiStore */}
        <NotificationDetailModal />

        {/* Tìm nhanh Ctrl+K / Cmd+K - nạp lười, chỉ liệt kê trang user được vào (PLAN_HARDENING P8) */}
        <CommandPaletteHost />

        <Footer
          style={{
            background: isDark ? token.colorBgLayout : themeBg('#fafbfc'),
            borderTop: `1px solid ${token.colorBorderSecondary}`,
            padding: isMobile ? '12px 12px' : '18px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <BrandMark size={30} />
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: token.colorTextSecondary }}>AZWorkbase</span>
              {!isMobile && (
                <span style={{ fontSize: 12, color: token.colorTextTertiary }}>
                  Hệ thống quản lý dữ liệu Marketing &amp; Khách hàng
                </span>
              )}
            </div>
          </div>
          <span style={{ fontSize: 12, color: token.colorTextTertiary }}>
            © {new Date().getFullYear()} AZWorkbase — Lưu hành nội bộ
          </span>
        </Footer>
      </Layout>
    </Layout>
  );
}