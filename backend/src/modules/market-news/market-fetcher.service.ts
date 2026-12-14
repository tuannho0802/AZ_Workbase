import { Injectable } from '@nestjs/common';
import { FETCH_TIMEOUT_MS, USER_AGENT } from './market-news.constants';

/** Gọi mạng tới nguồn tin - tách riêng để spec mock được (service không tự gọi `fetch`). */
@Injectable()
export class MarketFetcher {
  async text(url: string): Promise<string> {
    const res = await this.get(url, 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5');
    return res.text();
  }

  async json(url: string): Promise<unknown> {
    const res = await this.get(url, 'application/json');
    return res.json();
  }

  private async get(url: string, accept: string): Promise<Response> {
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'vi-VN,vi;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${new URL(url).host}`);
    return res;
  }
}
