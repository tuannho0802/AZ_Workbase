import type { MetadataRoute } from 'next';

/**
 * Web App Manifest (PLAN_PUSH_NOTIFICATIONS GĐ 0). Cần cho:
 *   - iPhone/iPad: chỉ nhận thông báo đẩy khi Workbase được "Thêm vào MH chính" và mở từ biểu tượng đó (display standalone).
 *   - Android/PC: cài như ứng dụng (tuỳ chọn) - đẩy vẫn chạy trên trình duyệt thường.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'AZWorkbase',
    short_name: 'AZWorkbase',
    description: 'Hệ thống quản lý khách hàng & công việc',
    lang: 'vi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#143574',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
