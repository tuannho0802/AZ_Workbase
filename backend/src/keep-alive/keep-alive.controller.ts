import { Controller, Get, Logger, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ThrottlerDirectIpGuard } from '../common/guards/throttler-direct-ip.guard';
import type { Request } from 'express';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Hai ping HEAD cách nhau dưới ngần này (ms) trên cùng instance chỉ chạy 1 SELECT 1. */
const KEEPALIVE_DEDUPE_MS = 15_000;
/**
 * Endpoint công khai (không JWT): ai cũng gọi được. Trước đây MỖI lần SELECT 1 lỗi (vd DB quá tải lúc bị dội request) là
 * destroy() + initialize() lại pool -> N request lỗi song song = N lần đóng pool đang phục vụ mọi API khác. Giờ chỉ 1 lượt
 * reconnect bay cùng lúc và cách nhau tối thiểu ngần này.
 */
export const KEEPALIVE_RECONNECT_COOLDOWN_MS = 30_000;
@Controller('keep-alive')
export class KeepAliveController {
    private readonly logger = new Logger(KeepAliveController.name);

    constructor(@InjectDataSource() private readonly dataSource: DataSource) { }

    private lastOk: { at: number; result: unknown } | null = null;
    private inflight: Promise<unknown> | null = null;
    private reconnecting: Promise<void> | null = null;
    private lastReconnectAt = 0;

    /** Single-flight: mọi request đang cần (re)connect dùng chung 1 promise; `destroyFirst` = đóng pool cũ trước. */
    private reconnect(destroyFirst: boolean): Promise<void> {
        if (!this.reconnecting) {
            this.lastReconnectAt = Date.now();
            this.reconnecting = (async () => {
                if (destroyFirst && this.dataSource.isInitialized) await this.dataSource.destroy();
                if (!this.dataSource.isInitialized) await this.dataSource.initialize();
            })().finally(() => {
                this.reconnecting = null;
            });
        }
        return this.reconnecting;
    }

    /** Single-flight + cache thành công ngắn hạn; lỗi KHÔNG được cache (lần sau thử lại thật). */
    private pingDedupe(): Promise<unknown> {
        if (this.lastOk && Date.now() - this.lastOk.at < KEEPALIVE_DEDUPE_MS) return Promise.resolve(this.lastOk.result);
        if (!this.inflight) {
            this.inflight = this.dataSource
                .query('SELECT 1 as alive')
                .then((r: unknown) => {
                    this.lastOk = { at: Date.now(), result: r };
                    return r;
                })
                .finally(() => {
                    this.inflight = null;
                });
        }
        return this.inflight;
    }

    @Get()
    // [SECURITY-DOS-02] Endpoint công khai (không JWT), mỗi GET chạy 1 `SELECT 1` thật -> bị gọi dồn dập là đốt kết nối
    // DB (pool chỉ 3). Uptime monitor ping vài phút/lần -> 20 lần/phút/IP là dư. Áp cho cả HEAD (Express map HEAD -> GET).
    @UseGuards(ThrottlerDirectIpGuard)
    @Throttle({ default: { limit: 20, ttl: 60_000 } })
    async ping(@Req() req: Request) {
        try {
        // Nếu connection bị drop, initialize lại
        if (!this.dataSource.isInitialized) {
            this.logger.warn('DataSource not initialized, reconnecting...');
            await this.reconnect(false);
        }

        // [AGENT] OLD CODE (giữ lại để rollback): const result = await this.dataSource.query('SELECT 1 as alive');
        // NEW: HEAD (Uptime monitor) trùng nhau trong KEEPALIVE_DEDUPE_MS trên CÙNG instance thì dùng lại kết quả
        // SELECT 1 vừa thành công / đang bay (không mở thêm connection TLS tới Aiven). GET thủ công luôn kiểm tra thật.
        const result = req.method === 'HEAD' ? await this.pingDedupe() : await this.dataSource.query('SELECT 1 as alive');
        const timestamp = new Date().toISOString();

            // [AGENT] OLD CODE (giữ lại để rollback): this.logger.log(`✅ Keep-alive ping OK at ${timestamp}`);
            // NEW (PLAN CPU Mục 7B): Uptime monitor gọi HEAD ~5 phút/lần -> bỏ log mỗi lần (ghi log tốn CPU). GET thủ công vẫn log; lỗi luôn log.
            if (req.method !== 'HEAD') {
                this.logger.log(`✅ Keep-alive ping OK at ${timestamp}`);
            }
        return {
            status: 'ok',
            message: 'Backend and database are alive.',
            db: result[0],
            timestamp,
        };
    } catch (error) {
            this.logger.error(`❌ Keep-alive failed: ${errMsg(error)}`);

          // Thử reconnect - 1 lượt bay cùng lúc, không quá 1 lần / KEEPALIVE_RECONNECT_COOLDOWN_MS (trừ khi đang có lượt bay thì chờ chung).
          // KHÔNG trả nguyên văn lỗi driver ra ngoài: endpoint công khai, lỗi có thể lộ host / user DB.
          if (!this.reconnecting && Date.now() - this.lastReconnectAt < KEEPALIVE_RECONNECT_COOLDOWN_MS) {
              return { status: 'error', message: 'DB unavailable.' };
          }
          try {
              await this.reconnect(true);
              return { status: 'reconnected', message: 'DB reconnected successfully.' };
          } catch (reconnectError) {
              this.logger.error(`❌ Keep-alive reconnect failed: ${errMsg(reconnectError)}`);
              return { status: 'error', message: 'DB reconnect failed.' };
          }
      }
  }
}