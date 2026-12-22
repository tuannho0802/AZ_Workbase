import { Injectable } from '@nestjs/common';
import {
  FETCH_TIMEOUT_MS,
  MAX_FEED_BYTES,
  USER_AGENT,
} from './market-news.constants';

/** Gọi mạng tới nguồn tin - tách riêng để spec mock được (service không tự gọi `fetch`). */
@Injectable()
export class MarketFetcher {
  async text(url: string): Promise<string> {
    const res = await this.get(
      url,
      'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
    );
    return this.readLimited(res, url);
  }

  async json(url: string): Promise<unknown> {
    const res = await this.get(url, 'application/json');
    return JSON.parse(await this.readLimited(res, url));
  }

  private async get(url: string, accept: string): Promise<Response> {
    const res = await fetch(url, {
      headers: {
        'user-agent': USER_AGENT,
        accept,
        'accept-language': 'vi-VN,vi;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok)
      throw new Error(`HTTP ${res.status} khi tải ${new URL(url).host}`);
    return res;
  }

  /**
   * Đọc thân phản hồi tối đa MAX_FEED_BYTES: nguồn bị chiếm / trả nhầm file khổng lồ không được làm tràn bộ nhớ function
   * (feed thật chỉ vài chục KB). Vượt ngưỡng -> huỷ tải + ném lỗi (ghi vào kết quả đồng bộ như lỗi mạng).
   */
  private async readLimited(res: Response, url: string): Promise<string> {
    const tooBig = () =>
      new Error(
        `Phản hồi từ ${new URL(url).host} quá lớn (> ${Math.round(MAX_FEED_BYTES / 1024 / 1024)} MB)`,
      );
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_FEED_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      throw tooBig();
    }
    if (!res.body) return '';
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FEED_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw tooBig();
      }
      chunks.push(value);
    }
    return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
  }
}
