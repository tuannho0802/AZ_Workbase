/** @type {import('next').NextConfig} */
const { withBotId } = require('botid/next/config');
const { withSentryConfig } = require('@sentry/nextjs/config');

// ===== PLAN_HARDENING P3 - Header bảo mật =====
// Origin của API (từ NEXT_PUBLIC_API_URL) để cho phép trong `connect-src`.
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}
const API_ORIGIN = originOf(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api');
const isDev = process.env.NODE_ENV !== 'production';

// CSP: mặc định Report-Only (chỉ báo vi phạm ở console, KHÔNG chặn) trong
// 1-2 tuần đầu theo plan. Khi console sạch vi phạm -> đặt biến môi trường
// CSP_ENFORCE=true (Vercel) để chuyển sang chặn thật, không cần sửa code.
const CSP_ENFORCE = process.env.CSP_ENFORCE === 'true';

const csp = [
  "default-src 'self'",
  // Next.js chèn inline script (hydration) và chưa dùng nonce -> cần 'unsafe-inline'.
  // Script chống nháy theme (frontend/src/lib/user-settings/boot-script.ts) cũng là inline - nếu siết CSP bỏ
  // 'unsafe-inline' thì phải chuyển cả 2 sang nonce, không thì F5 ở chế độ Tối sẽ chớp trắng trở lại.
  // 'unsafe-eval' chỉ ở dev (React refresh/HMR).
  // + script widget biểu đồ TradingView (trang Tin tức thị trường, embed-widget-advanced-chart.js).
  // + 'wasm-unsafe-eval' và cdn.jsdelivr.net: Công cụ tài liệu (/cong-cu-tai-lieu) chạy OCR Tesseract.js và bộ giải mã
  //   ảnh scan của pdf.js bằng WebAssembly NGAY TRÊN MÁY người dùng; worker/lõi wasm tải từ jsDelivr (bản ghim, xem
  //   frontend/src/lib/doc-tools/cdn.ts). 'wasm-unsafe-eval' chỉ cho biên dịch WebAssembly, KHÔNG mở eval() của JS.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} 'wasm-unsafe-eval' https://s3.tradingview.com https://cdn.jsdelivr.net`,
  // antd CSS-in-JS chèn <style> inline.
  "style-src 'self' 'unsafe-inline'",
  // Ảnh: B2 (avatar/đính kèm - presigned GET), data:/blob: (preview antd, upload).
  // + ảnh đại diện tin tức (URL gốc của Investing.com, trang Tin tức thị trường).
  "img-src 'self' data: blob: https://*.backblazeb2.com https://*.investing.com",
  // Iframe do script widget TradingView tạo ra (trang Tin tức thị trường).
  "frame-src https://www.tradingview-widget.com https://s.tradingview.com https://www.tradingview.com",
  "font-src 'self' data:",
  // API + B2 (PUT presigned) + Sentry (P5). localhost cho dev.
  // + cdn.jsdelivr.net: Công cụ tài liệu tải lõi OCR, dữ liệu ngôn ngữ, bộ giải mã wasm/cmap của pdf.js (chỉ TẢI VỀ - file người dùng không gửi đi).
  ['connect-src', "'self'", API_ORIGIN, 'https://*.backblazeb2.com', 'https://*.ingest.sentry.io', 'https://*.ingest.us.sentry.io', 'https://*.ingest.de.sentry.io', 'https://cdn.jsdelivr.net']
    .filter(Boolean)
    .join(' '),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // [SECURITY-CRAWL-01] Hệ thống nội bộ: cấm máy tìm kiếm lập chỉ mục mọi trang (kể cả /login, /register công khai).
  // Bot tuân thủ chuẩn (Google/Bing...) sẽ không index; bot xấu không tuân thủ thì do rate-limit/BotID/Firewall chặn.
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  {
    key: CSP_ENFORCE ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
    value: csp,
  },
];

const nextConfig = {
  // Tối ưu bundle size
  experimental: {
    optimizePackageImports: ['antd', '@ant-design/icons', 'zustand'],
  },

  // Compression
  compress: true,

  // [SECURITY-CRAWL-01] Không quảng bá framework (`X-Powered-By: Next.js`) cho bot dò lỗ hổng theo phiên bản.
  poweredByHeader: false,

  // Image optimization
  images: {
    minimumCacheTTL: 3600,
    formats: ['image/webp', 'image/avif'],
  },

  // ⚠️ ĐÃ BỎ `output: 'standalone'` - đây là chế độ dành cho SELF-HOST
  // (chạy `node .next/standalone/server.js` trong Docker/VPS riêng), không
  // phải cho Vercel. Vercel có adapter build RIÊNG (@vercel/next), tự đóng
  // gói thành serverless functions từ `.next` build thông thường - không hề
  // chạy standalone server.js. Đặt `output: 'standalone'` khi deploy Vercel
  // là thừa và có thể làm asset tĩnh import trực tiếp (`import logo from
  // '...png'`) resolve sai hash path (không lỗi 404 network vì đây là
  // reference nội bộ, không phải HTTP request) - đúng khớp triệu chứng "ảnh
  // không hiện, không lỗi 404" đang gặp. Nếu sau này cần self-host thật
  // (không dùng Vercel nữa), mới bật lại dòng `output: 'standalone'`.

  // PLAN_HARDENING P3: header bảo mật cho mọi route.
  // Rollback: xoá khối `headers()` này.
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Service Worker thông báo đẩy (PLAN_PUSH_NOTIFICATIONS): luôn lấy bản mới, phạm vi toàn site.
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },

  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api',
    // PLAN_HARDENING P5: release Sentry = commit SHA (Vercel tự cấp lúc build).
    NEXT_PUBLIC_SENTRY_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA || '',
    // Vercel: VERCEL_ENV (production/preview). Local: đặt NEXT_PUBLIC_SENTRY_ENV=local trong
    // .env.production.local để lọc event test (xem .env.sentry-local.example).
    NEXT_PUBLIC_SENTRY_ENV: process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_SENTRY_ENV || '',
  },
  allowedDevOrigins: ['localhost', '127.0.0.1', '[::1]'],
};

// FIX: thay thế Cloudflare Turnstile bằng Vercel BotID - `withBotId` gắn
// thêm rewrite ở tầng edge để script chống bot được phục vụ CHÍNH từ domain
// của mình (không phải domain bên thứ 3 như Cloudflare) - tránh bị
// ad-blocker/extension chặn nhầm là script "bên thứ 3 theo dõi". Chỉ hoạt
// động khi deploy trên Vercel (dev local vẫn chạy được bình thường, BotID
// tự nhận biết môi trường dev - xem `checkBotId()` ở
// `frontend/src/app/api/auth/register/route.ts`).
// PLAN_HARDENING P5: Sentry bọc NGOÀI CÙNG. Upload source map chỉ chạy khi có
// SENTRY_AUTH_TOKEN (Vercel) - thiếu token (local/CI) thì build vẫn qua, chỉ bỏ
// bước upload. Source map sinh ra được XOÁ sau khi upload (mặc định) nên không
// bị lộ công khai. Không dùng `tunnelRoute`: CSP (P3) đã cho phép domain ingest.
module.exports = withSentryConfig(withBotId(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  release: { name: process.env.VERCEL_GIT_COMMIT_SHA || undefined },
});