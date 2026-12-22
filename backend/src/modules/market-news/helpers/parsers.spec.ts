import { decodeXml, parseFeedDate, parseRss } from './rss.parser';
import { parseFfCalendar } from './ff-calendar.parser';
import { translateEventTitle } from './event-title-vi';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Tất cả các Tin Tức</title>
<item><enclosure url="https://content-media.investing.com/news/a_1200_L.jpg" length="92235" type="image/jpeg"/>
<title>Vàng tăng &amp; USD giảm</title><pubDate>2026-12-14 03:32:34</pubDate><author>Investing.com</author>
<link>https://vn.investing.com/news/commodities-news/vang-tang-1</link></item>
<item><title><![CDATA[Fed giữ lãi suất <tin nóng>]]></title><pubDate>Mon, 14 Dec 2026 03:00:00 GMT</pubDate>
<link>https://vn.investing.com/news/economy/fed-2</link></item>
<item><title>Thiếu link</title><pubDate>2026-12-14 03:00:00</pubDate></item>
<item><title>Link độc</title><link>javascript:alert(1)</link><pubDate>2026-12-14 03:00:00</pubDate></item>
<item><title>Ngày hỏng</title><link>https://x.com/a</link><pubDate>hôm qua</pubDate></item>
</channel></rss>`;

describe('rss.parser', () => {
  it('đọc item của Investing: tiêu đề giải mã entity, link, ảnh enclosure, tác giả; pubDate không múi giờ = UTC', () => {
    const items = parseRss(RSS);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      title: 'Vàng tăng & USD giảm',
      link: 'https://vn.investing.com/news/commodities-news/vang-tang-1',
      imageUrl: 'https://content-media.investing.com/news/a_1200_L.jpg',
      author: 'Investing.com',
      publishedAt: new Date('2026-12-14T03:32:34Z'),
    });
  });

  it('CDATA + RFC 822; bỏ item thiếu link / link không phải http(s) / ngày hỏng', () => {
    const items = parseRss(RSS);
    expect(items[1].title).toBe('Fed giữ lãi suất <tin nóng>');
    expect(items[1].publishedAt.toISOString()).toBe('2026-12-14T03:00:00.000Z');
    expect(items[1].imageUrl).toBeNull();
    expect(items.map((i) => i.title)).not.toContain('Link độc');
  });

  it('decodeXml / parseFeedDate', () => {
    expect(decodeXml('A &#8211; B &#x1EA1; &quot;c&quot;')).toBe('A – B ạ "c"');
    expect(parseFeedDate('2026-12-14 03:32')?.toISOString()).toBe('2026-12-14T03:32:00.000Z');
    expect(parseFeedDate(null)).toBeNull();
    expect(parseFeedDate('xx')).toBeNull();
  });
});

describe('ff-calendar.parser', () => {
  it('chuẩn hoá feed Forex Factory: giờ có múi giờ -> UTC, impact về chữ thường, dịch tiêu đề, bỏ dòng hỏng', () => {
    const rows = parseFfCalendar([
      { title: 'CPI m/m', country: 'CAD', date: '2026-12-14T08:30:00-05:00', impact: 'High', forecast: '-0.4%', previous: '0.2%' },
      { title: 'Bank Holiday', country: 'JPY', date: '2026-12-15T00:00:00-05:00', impact: 'Holiday', forecast: '', previous: '' },
      { title: 'Lạ', country: 'usd', date: '2026-12-16T10:00:00-05:00', impact: 'Weird' },
      { title: '', date: '2026-12-16T10:00:00-05:00' },
      { title: 'Ngày hỏng', date: 'abc' },
      null,
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      eventAt: new Date('2026-12-14T13:30:00Z'),
      allDay: false,
      currency: 'CAD',
      impact: 'high',
      title: 'CPI m/m',
      titleVi: 'Chỉ số giá tiêu dùng (CPI) (so với tháng trước)',
      forecast: '-0.4%',
      previous: '0.2%',
      actual: null,
    });
    expect(rows[1]).toMatchObject({ allDay: true, impact: 'holiday', titleVi: 'Ngày nghỉ lễ ngân hàng', forecast: null });
    expect(rows[2]).toMatchObject({ currency: 'USD', impact: 'other', titleVi: null });
  });

  it('feed không phải mảng -> ném lỗi (giữ nguyên dữ liệu cũ)', () => {
    expect(() => parseFfCalendar({ error: 'rate limited' })).toThrow();
  });
});

describe('translateEventTitle', () => {
  it.each([
    ['Non-Farm Employment Change', 'Bảng lương phi nông nghiệp (NFP)'],
    ['Core CPI y/y', 'CPI lõi (so với cùng kỳ)'],
    ['German Prelim GDP q/q', 'Tổng sản phẩm quốc nội (GDP) sơ bộ (Đức) (so với quý trước)'],
    ['Flash Manufacturing PMI', 'PMI sản xuất sơ bộ'],
    ['Fed Chair Powell Speaks', 'Chủ tịch Fed Powell phát biểu'],
    ['FOMC Member Waller Speaks', 'Thành viên FOMC Waller phát biểu'],
    ['10-y Bond Auction', 'Đấu giá trái phiếu 10 năm'],
    ['Unemployment Claims', 'Số đơn trợ cấp thất nghiệp'],
  ])('%s -> %s', (en, vi) => expect(translateEventTitle(en)).toBe(vi));

  it('chưa có trong bảng dịch -> null (giao diện hiện tên gốc)', () => {
    expect(translateEventTitle('Westpac Consumer Sentiment')).toBeNull();
  });
});

describe('rss.parser - feed "độc" (review N)', () => {
  it('[N1] entity số ngoài dải Unicode trong 1 item không làm mất TRỌN feed (trước đây RangeError)', () => {
    const xml = `<rss><channel>
<item><title>Hỏng &#x110000; &#99999999999;</title><link>https://vn.investing.com/a</link><pubDate>2026-12-14 03:00:00</pubDate></item>
<item><title>Bình thường &#273;</title><link>https://vn.investing.com/b</link><pubDate>2026-12-14 03:00:00</pubDate></item>
</channel></rss>`;
    expect(() => parseRss(xml)).not.toThrow();
    const items = parseRss(xml);
    expect(items.map((i) => i.title)).toEqual(['Hỏng &#x110000; &#99999999999;', 'Bình thường đ']);
  });

  it('[N1] DOCTYPE/ENTITY tự khai báo KHÔNG được mở rộng (không có billion-laughs)', () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "AAAAAAAAAA"><!ENTITY b "&a;&a;&a;&a;&a;">]>
<rss><channel><item><title>&b;</title><link>https://vn.investing.com/a</link><pubDate>2026-12-14 03:00:00</pubDate></item></channel></rss>`;
    expect(parseRss(xml)[0].title).toBe('&b;');
  });
});
