/**
 * Đọc RSS 2.0 tối giản (không thêm thư viện XML): đủ cho feed Investing.com
 * (`<item>` gồm title, link, pubDate "YYYY-MM-DD HH:mm:ss" giờ UTC, author, enclosure ảnh) và RSS chuẩn (pubDate RFC 822).
 * Hàm THUẦN - không gọi mạng.
 */
export interface RssItem {
  title: string;
  link: string;
  imageUrl: string | null;
  author: string | null;
  publishedAt: Date;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Mã ký tự hợp lệ -> ký tự; ngoài dải Unicode (vd `&#x110000;`, `&#99999999999;`) -> giữ nguyên chuỗi gốc thay vì ném RangeError
 * (1 entity hỏng trong 1 item từng làm `parseRss` ném lỗi -> mất TRỌN feed). */
const fromCode = (m: string, code: number): string => (Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m);

export function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (m, h: string) => fromCode(m, parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d: string) => fromCode(m, Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeXml(m[1]) : null;
}

function attr(block: string, name: string, attribute: string): string | null {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${attribute}="([^"]*)"`, 'i'));
  return m ? decodeXml(m[1]) : null;
}

/**
 * Ngày của feed: "2026-12-14 03:32:34" (Investing, không múi giờ = UTC) hoặc RFC 822 / ISO có múi giờ.
 * Không đọc được -> null (item bị bỏ qua).
 */
export function parseFeedDate(raw: string | null): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  const plain = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (plain) {
    const [, y, mo, d, h, mi, se] = plain;
    return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(se ?? 0)));
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

const isHttpUrl = (u: string | null): u is string => !!u && /^https?:\/\/[^\s"'<>]+$/i.test(u);

export function parseRss(xml: string): RssItem[] {
  const out: RssItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const title = tag(block, 'title');
    const link = tag(block, 'link') ?? tag(block, 'guid');
    const publishedAt = parseFeedDate(tag(block, 'pubDate'));
    if (!title || !isHttpUrl(link) || !publishedAt) continue;
    const enclosure = attr(block, 'enclosure', 'url') ?? attr(block, 'media:content', 'url') ?? attr(block, 'media:thumbnail', 'url');
    out.push({
      title: title.slice(0, 500),
      link: link.slice(0, 1000),
      imageUrl: isHttpUrl(enclosure) ? enclosure.slice(0, 1000) : null,
      author: tag(block, 'author')?.slice(0, 120) ?? tag(block, 'dc:creator')?.slice(0, 120) ?? null,
      publishedAt,
    });
  }
  return out;
}
