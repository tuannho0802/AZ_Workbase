/**
 * Lấy IP client — PLAN_RETENTION_SECURITY_ROADMAP P3.2. Dùng chung cho throttler và khoá đăng nhập theo IP.
 *
 * Có 2 hàm vì 2 đường gọi khác nhau (xem throttler-behind-proxy.guard.ts):
 * - `getClientIp(req)`: ƯU TIÊN header `x-az-client-ip` (route trung gian ở FE như `register/route.ts` tự gắn, vì
 *   `X-Forwarded-For` ở BE khi đó chỉ là IP hạ tầng FE), fallback `req.ip`.
 * - `getDirectClientIp(req)`: CHỈ `req.ip` (đã qua `trust proxy: 1`, Vercel edge tự ghi đè X-Forwarded-For nên không
 *   giả mạo được). Dùng cho `/auth/login` — trình duyệt gọi THẲNG BE (đã xác minh: FE `auth.api.ts` -> axios tới
 *   `NEXT_PUBLIC_API_URL`, không có route trung gian). Header `x-az-client-ip` do client TỰ GẮN nên nếu tin nó ở
 *   login thì kẻ tấn công đổi giá trị header mỗi request để né khoá IP.
 */

import { Logger } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

type ReqLike = { headers?: Record<string, unknown>; ip?: string };

/** Bỏ tiền tố IPv4-mapped (`::ffff:1.2.3.4`), cắt khoảng trắng, giới hạn 45 ký tự (độ dài tối đa của IPv6 dạng chữ). */
export function normalizeIp(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    let ip = raw.trim();
    if (!ip) return null;
    if (ip.toLowerCase().startsWith('::ffff:') && ip.includes('.')) ip = ip.slice(7);
    if (ip.length > 45 || !/^[0-9a-fA-F:.]+$/.test(ip)) return null;
    return ip.toLowerCase();
}

/**
 * [SECURITY-RL-01] Header `x-az-client-ip` do CLIENT tự gắn -> ai gọi thẳng BE (bỏ qua route BotID ở FE) chỉ cần đổi
 * giá trị header mỗi request là né được rate-limit `POST /auth/register` (mỗi giá trị = 1 "IP" mới) và ghi IP giả vào
 * log/audit. Route trung gian FE (`frontend/src/app/api/auth/register/route.ts`) đã luôn gửi kèm header
 * `x-az-internal-secret` = `FIREWALL_BYPASS_SECRET` -> BE chỉ tin `x-az-client-ip` khi secret đó khớp (so sánh hằng
 * thời gian).
 *
 * - BE CÓ đặt `FIREWALL_BYPASS_SECRET` (cùng giá trị với project FE): CHẶT - thiếu/sai secret -> bỏ qua header, dùng `req.ip`.
 * - BE CHƯA đặt: giữ hành vi cũ (tin header) để không tái phát lỗi "mọi người dùng chung 1 IP -> 429 hàng loạt", nhưng
 *   CHỈ khi header là IP hợp lệ (trước đây chuỗi rác bất kỳ cũng thành khoá throttle). Cảnh báo 1 lần ra log.
 */
export const CLIENT_IP_HEADER = 'x-az-client-ip';
export const INTERNAL_SECRET_HEADER = 'x-az-internal-secret';

let warnedMissingSecret = false;

function headerString(req: ReqLike, name: string): string | undefined {
    const raw = req.headers?.[name];
    const v = Array.isArray(raw) ? raw[0] : raw;
    return typeof v === 'string' ? v : undefined;
}

/** Header `x-az-client-ip` có đáng tin không (xem SECURITY-RL-01). `env` tách ra để test. */
export function isTrustedProxyRequest(req: ReqLike, env: NodeJS.ProcessEnv = process.env): boolean {
    const expected = env.FIREWALL_BYPASS_SECRET;
    if (!expected) {
        if (!warnedMissingSecret && env.NODE_ENV !== 'test') {
            warnedMissingSecret = true;
            new Logger('ClientIp').warn(
                '[security] FIREWALL_BYPASS_SECRET chưa đặt ở backend -> header x-az-client-ip vẫn được tin mà không xác thực (có thể bị giả mạo để né rate-limit).',
            );
        }
        return true;
    }
    const provided = headerString(req, INTERNAL_SECRET_HEADER);
    if (!provided) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

export function getClientIp(req: ReqLike, env: NodeJS.ProcessEnv = process.env): string | null {
    // [AGENT] OLD CODE (giữ để rollback): tin header vô điều kiện, chuỗi không phải IP vẫn dùng nguyên văn:
    // const forwarded = req.headers?.['x-az-client-ip'];
    // if (typeof forwarded === 'string' && forwarded.trim()) return normalizeIp(forwarded) ?? forwarded.trim();
    const forwarded = headerString(req, CLIENT_IP_HEADER);
    if (forwarded && forwarded.trim() && isTrustedProxyRequest(req, env)) {
        const ip = normalizeIp(forwarded);
        if (ip) return ip;
    }
    return normalizeIp(req.ip);
}

export function getDirectClientIp(req: ReqLike): string | null {
    return normalizeIp(req.ip);
}

/**
 * Mã quốc gia (ISO-3166 alpha-2, HOA) từ header `x-vercel-ip-country` do Vercel edge gắn (P3.6).
 * Giá trị lạ ('XX', 'T1', rỗng, không đủ 2 chữ cái) hoặc không có header (chạy local) -> `null`.
 */
export function getClientCountry(req: ReqLike): string | null {
    const raw = req.headers?.['x-vercel-ip-country'];
    const v = Array.isArray(raw) ? raw[0] : raw;
    if (typeof v !== 'string') return null;
    const code = v.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'T1') return null;
    return code;
}