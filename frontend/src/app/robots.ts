import type { MetadataRoute } from 'next';

/**
 * [SECURITY-CRAWL-01] /robots.txt - AZWorkbase là hệ thống nội bộ, không có trang nào cần xuất hiện trên máy tìm kiếm.
 * Chặn toàn bộ cho mọi bot tuân thủ chuẩn (giảm crawl tốn invocation + tránh lộ trang đăng nhập/đăng ký lên Google).
 * Bot xấu bỏ qua robots.txt -> do BotID / rate-limit BE / Vercel Firewall xử lý.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', disallow: '/' }],
  };
}
