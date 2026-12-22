/**
 * Tin tức thị trường (vn.investing.com RSS) + Lịch kinh tế (Forex Factory).
 * Nguồn tin dùng RSS CÔNG KHAI mà Investing.com cung cấp cho webmaster (https://vn.investing.com/webmaster-tools/rss):
 * chỉ lưu tiêu đề + link + ảnh đại diện + thời gian, người đọc bấm link để đọc bài gốc trên Investing.com.
 */
export interface NewsFeed {
  /** Mã danh mục lưu ở DB (`market_news_items.categories`). */
  code: string;
  label: string;
  url: string;
}

export const NEWS_FEEDS: readonly NewsFeed[] = [
  { code: 'popular', label: 'Phổ biến', url: 'https://vn.investing.com/rss/news_285.rss' },
  { code: 'forex', label: 'Forex', url: 'https://vn.investing.com/rss/news_1.rss' },
  { code: 'commodities', label: 'Hàng hoá', url: 'https://vn.investing.com/rss/news_11.rss' },
  { code: 'economy', label: 'Kinh tế', url: 'https://vn.investing.com/rss/news_14.rss' },
  { code: 'indicators', label: 'Chỉ báo kinh tế', url: 'https://vn.investing.com/rss/news_95.rss' },
  { code: 'world', label: 'Thế giới', url: 'https://vn.investing.com/rss/news_287.rss' },
  { code: 'stocks', label: 'Chứng khoán', url: 'https://vn.investing.com/rss/news_25.rss' },
  { code: 'crypto', label: 'Tiền điện tử', url: 'https://vn.investing.com/rss/news_301.rss' },
  { code: 'analysis', label: 'Tổng quan thị trường', url: 'https://vn.investing.com/rss/market_overview.rss' },
];

export const NEWS_CATEGORY_CODES = NEWS_FEEDS.map((f) => f.code);

/**
 * Lịch kinh tế TUẦN NÀY - feed JSON chính thức của Forex Factory (nhà cung cấp dữ liệu faireconomy.media).
 * Forex Factory KHÔNG có bản tiếng Việt -> tên sự kiện được dịch các mẫu phổ biến ở `event-title-vi.ts`.
 * Feed giới hạn tần suất (khoảng 2 lần / 5 phút / IP) - lịch 12 tiếng + làm mới khi xem (tối thiểu 3 tiếng) là an toàn.
 */
export const FF_CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

export const FETCH_TIMEOUT_MS = 12_000;
/** Trần dung lượng 1 phản hồi nguồn (feed RSS / JSON lịch thật chỉ vài chục - vài trăm KB). */
export const MAX_FEED_BYTES = 5 * 1024 * 1024;
export const USER_AGENT = 'Mozilla/5.0 (compatible; AZWorkbase/1.0; +market-news)';

/** Giữ tin 60 ngày, lịch kinh tế 180 ngày (dọn ở lượt đồng bộ hằng ngày). */
export const NEWS_RETENTION_DAYS = 60;
export const CALENDAR_RETENTION_DAYS = 180;

/** Người xem mở trang mà lần đồng bộ THÀNH CÔNG gần nhất cũ hơn mức này -> tự đồng bộ nền (dự phòng khi cron không chạy). */
export const STALE_AFTER_MS = 3 * 3600_000;
/** Không thử đồng bộ nền lại trong khoảng này sau 1 lần thử (kể cả lỗi) - tránh dội nguồn khi nguồn đang chặn. */
export const RETRY_AFTER_MS = 30 * 60_000;

export const CRON_JOB = 'market_news';
export const SYNC_LOCK = 'azw_market_news_sync';
