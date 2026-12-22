import type { Viewport } from 'next';
import 'antd/dist/reset.css';
import 'flag-icons/css/flag-icons.min.css';
import './globals.css';
import { AntdAppProvider } from '@/components/common/AntdAppProvider';
import { AppThemeProvider } from '@/components/providers/AppThemeProvider';
import { BotIdClient } from 'botid/client';
import { THEME_BOOT_SCRIPT } from '@/lib/user-settings/boot-script';

// M0 (PLAN_MOBILE_SIDEBAR.md): viewport tường minh + `viewportFit: 'cover'` để dùng được safe-area
// (`env(safe-area-inset-*)`) trên thiết bị tai thỏ. KHÔNG đặt maximumScale/userScalable - giữ khả năng phóng to (a11y).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata = {
  title: 'AZWorkbase',
  description: 'Hệ thống quản lý khách hàng',
  // [SECURITY-CRAWL-01] Ứng dụng nội bộ - không cho máy tìm kiếm index/theo link (song song header X-Robots-Tag ở next.config.js).
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-icon.png',
  },
};

// FIX: thay thế Cloudflare Turnstile bằng Vercel BotID (mục "Chống bot spam
// đăng ký" - xem AuthService.register() ở BE để biết toàn bộ kiến trúc).
// Khai báo Ở ĐÂY (root layout, chạy trước khi bất kỳ trang con nào mount)
// route CẦN được BotID bảo vệ - route handler tương ứng phải gọi
// `checkBotId()` (xem `src/app/api/auth/register/route.ts`). Component này
// tự inject script, không render UI gì (khác hẳn `<TurnstileWidget>` cũ -
// không cần đặt trong form, không cần siteKey truyền vào).
const PROTECTED_ROUTES = [{ path: '/api/auth/register', method: 'POST' }];

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // suppressHydrationWarning: script chống nháy bên dưới gắn data-theme/style lên <html> TRƯỚC khi React hydrate.
    <html lang="vi" suppressHydrationWarning>
      <head>
        {/* Chống nháy (PLAN_USER_SETTINGS_V2 GĐ A): áp Sáng/Tối + font đã lưu ngay khung hình đầu - xem boot-script.ts */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <BotIdClient protect={PROTECTED_ROUTES} />
        {/* Theme theo Cài đặt cá nhân (màu / font / sáng-tối) - mặc định y hệt cấu hình cũ (#1890ff, bo góc 6). */}
        <AppThemeProvider>
          <AntdAppProvider>
            {children}
          </AntdAppProvider>
        </AppThemeProvider>
      </body>
    </html>
  );
}