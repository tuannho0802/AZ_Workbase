import { MarketFetcher } from './market-fetcher.service';
import { MAX_FEED_BYTES } from './market-news.constants';

/** Response giả có thân dạng stream (không gọi mạng thật). */
function streamResponse(
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
) {
  let i = 0;
  const cancel = jest.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (i < chunks.length) ctrl.enqueue(chunks[i++]);
      else ctrl.close();
    },
    cancel,
  });
  return {
    res: new Response(body, { status: 200, headers }),
    cancel,
    pulled: () => i,
  };
}

describe('MarketFetcher - giới hạn dung lượng phản hồi (review N2)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('feed bình thường: đọc đủ nội dung UTF-8', async () => {
    const { res } = streamResponse([
      new TextEncoder().encode('<rss>Vàng tăng</rss>'),
    ]);
    global.fetch = jest.fn().mockResolvedValue(res) as never;
    await expect(
      new MarketFetcher().text('https://vn.investing.com/rss/a.rss'),
    ).resolves.toBe('<rss>Vàng tăng</rss>');
  });

  it('JSON lịch: parse như res.json()', async () => {
    const { res } = streamResponse([
      new TextEncoder().encode('[{"title":"CPI"}]'),
    ]);
    global.fetch = jest.fn().mockResolvedValue(res) as never;
    await expect(
      new MarketFetcher().json('https://nfs.faireconomy.media/x.json'),
    ).resolves.toEqual([{ title: 'CPI' }]);
  });

  it('content-length khai báo quá lớn -> từ chối ngay, không đọc thân', async () => {
    const { res, pulled } = streamResponse([new Uint8Array(10)], {
      'content-length': String(MAX_FEED_BYTES + 1),
    });
    global.fetch = jest.fn().mockResolvedValue(res) as never;
    await expect(
      new MarketFetcher().text('https://vn.investing.com/rss/a.rss'),
    ).rejects.toThrow(/quá lớn/);
    expect(pulled()).toBeLessThanOrEqual(1);
  });

  it('không có content-length nhưng stream vượt trần -> dừng đọc + huỷ stream, không nạp hết vào RAM', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    const chunks = Array.from({ length: 50 }, () => chunk); // 50 MB nếu đọc hết
    const { res, cancel, pulled } = streamResponse(chunks);
    global.fetch = jest.fn().mockResolvedValue(res) as never;
    await expect(
      new MarketFetcher().text('https://vn.investing.com/rss/a.rss'),
    ).rejects.toThrow(/quá lớn/);
    expect(cancel).toHaveBeenCalled();
    expect(pulled()).toBeLessThan(10);
  });
});
