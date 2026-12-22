import { normalizeIp } from './client-ip';

/**
 * [SECURITY-ADMS-01] `/iclock/cdata` (ADMS Push) không có xác thực ngoài số serial (SN) máy chấm công - SN in trên
 * nhãn máy và đi trên URL dạng rõ, nên ai biết SN là có thể đẩy log chấm công GIẢ. Giao thức ADMS không có chữ ký,
 * nên lớp chặn khả thi ở tầng ứng dụng là giới hạn IP nguồn: đặt `ZK_ADMS_ALLOWED_IPS` = danh sách IP công khai của
 * văn phòng (nơi máy đẩy ra), phân tách bằng dấu phẩy. Để trống = giữ hành vi cũ (chấp nhận mọi IP, chỉ kiểm SN).
 *
 * IP lấy từ `req.ip` (đã qua `trust proxy: 1` - Vercel edge ghi đè X-Forwarded-For nên không giả mạo được).
 */
export function parseAllowedIps(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const ip = normalizeIp(part);
    if (ip) set.add(ip);
  }
  return set;
}

export function isAllowedAdmsSource(
  ip: string | undefined | null,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const allowed = parseAllowedIps(env.ZK_ADMS_ALLOWED_IPS);
  if (allowed.size === 0) return true;
  const n = normalizeIp(ip ?? undefined);
  return !!n && allowed.has(n);
}
