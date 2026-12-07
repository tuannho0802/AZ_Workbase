/**
 * zk-local-bridge.ts - "Cầu nối Local" cho máy chấm công.
 * -----------------------------------------------------------------
 * VÌ SAO CẦN: backend trên Vercel KHÔNG với tới được IP LAN (192.168.x.x) của máy chấm công nên nút "Đồng bộ ngay"
 * (server kéo chủ động) không dùng được. Trình duyệt trên https cũng không tự dò/gọi thẳng IP LAN (mixed content + CORS).
 * Cách làm: chạy script này trên 1 máy TRONG CÙNG MẠNG với máy chấm công; nó mở cổng 127.0.0.1:<ZK_BRIDGE_PORT> để
 * trang web (chạy trên chính máy đó) hỏi:
 *   GET  /health -> máy chấm công có với tới được từ mạng này không? (web chỉ hiện nút "Đồng bộ Local" khi có)
 *   POST /pull   -> đọc log (+user) từ máy theo khoảng ngày, trả JSON; WEB tự gửi lên backend bằng JWT của người dùng.
 *
 * AN TOÀN: chỉ bind 127.0.0.1; chỉ ĐỌC máy (không ghi/xoá); KHÔNG giữ JWT/secret nào; CORS chỉ cho origin trong
 * ZK_BRIDGE_ALLOWED_ORIGINS (nếu không, website lạ có thể đọc log chấm công qua localhost của bạn).
 *
 * CHẠY:  cd backend && npm run zk:bridge
 * ENV:   ZK_DEVICE_IP, ZK_DEVICE_PORT (mặc định 192.168.110.230:8818), ZK_BRIDGE_PORT (4777),
 *        ZK_BRIDGE_ALLOWED_ORIGINS="https://<domain-vercel>,http://localhost:3000"
 */
import 'dotenv/config';
import * as http from 'http';
// node-zklib chưa có type -> require (giống zk-device.service.ts)
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ZKLib = require('node-zklib');
import { readAttendanceLogsSequential } from '../src/integrations/zk-device/sequential-attendance-reader.util';
import { decodeDeviceLocalTime, toNaiveApiString } from '../src/integrations/zk-device/decode-device-time.util';

const DEVICE_IP = process.env.ZK_DEVICE_IP || process.env.ZK_IP || '192.168.110.230';
const DEVICE_PORT = Number(process.env.ZK_DEVICE_PORT || process.env.ZK_PORT || 8818);
const BRIDGE_PORT = Number(process.env.ZK_BRIDGE_PORT || 4777);
const ALLOWED_ORIGINS = (process.env.ZK_BRIDGE_ALLOWED_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
let busy = false; // máy chấm công chỉ chịu 1 phiên TCP tại 1 thời điểm
let healthCache: { at: number; body: unknown } | null = null;

const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);
const newClient = (timeout: number) => new ZKLib(DEVICE_IP, DEVICE_PORT, timeout, 4000);
const safeDisconnect = async (zk: any) => {
  try {
    await zk.disconnect();
  } catch {
    /* bỏ qua */
  }
};

async function checkDevice() {
  if (healthCache && Date.now() - healthCache.at < 8000) return healthCache.body;
  let body: Record<string, unknown>;
  if (busy) {
    body = { ok: true, deviceReachable: true, busy: true, deviceIp: DEVICE_IP };
  } else {
    const zk = newClient(3000);
    try {
      await zk.createSocket();
      const info = await zk.getInfo();
      body = { ok: true, deviceReachable: true, busy: false, deviceIp: DEVICE_IP, logCounts: info?.logCounts ?? null };
    } catch (e) {
      body = {
        ok: true, deviceReachable: false, busy: false, deviceIp: DEVICE_IP,
        reason: (e as any)?.err?.message || (e as Error)?.message || 'không kết nối được',
      };
    } finally {
      await safeDisconnect(zk);
    }
  }
  healthCache = { at: Date.now(), body };
  return body;
}

async function pull(from?: string, to?: string) {
  if (busy) throw new Error('Bridge đang bận một lượt đồng bộ khác');
  busy = true;
  try {
    let expected: number | null = null;
    try {
      const zi = newClient(10000);
      try {
        await zi.createSocket();
        expected = (await zi.getInfo())?.logCounts ?? null;
      } finally {
        await safeDisconnect(zi);
      }
    } catch {
      /* không có số đối chiếu thì vẫn đọc tiếp */
    }

    let records: any[] = [];
    let users: any[] = [];
    let lastErr = '';
    let complete = false;
    for (let attempt = 1; attempt <= 3 && !complete; attempt++) {
      const zk = newClient(10000);
      try {
        await zk.createSocket();
        users = (await zk.getUsers())?.data ?? [];
        records = await readAttendanceLogsSequential(zk.zklibTcp);
        complete = expected == null || records.length >= expected;
        if (!complete) lastErr = `Chỉ nhận ${records.length}/${expected} log`;
      } catch (e) {
        lastErr = (e as any)?.err?.message || (e as Error)?.message || String(e);
      } finally {
        await safeDisconnect(zk);
      }
      if (!complete && attempt < 3) await new Promise((r) => setTimeout(r, 2000));
    }
    if (!complete) throw new Error(`Đọc log từ máy chưa đủ: ${lastErr}`);

    const logs: Array<{ deviceUserId: string; userSn: number | null; recordTime: string }> = [];
    let invalid = 0;
    for (const r of records) {
      try {
        const t = toNaiveApiString(decodeDeviceLocalTime(r.recordTime).vnLocalDate);
        const day = t.slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        logs.push({ deviceUserId: String(r.deviceUserId), userSn: Number.isInteger(r.userSn) ? r.userSn : null, recordTime: t });
      } catch {
        invalid++;
      }
    }
    log(`/pull ${from ?? '*'} → ${to ?? '*'}: máy có ${records.length}, trả ${logs.length} log, hỏng ${invalid}`);
    return {
      totalOnDevice: records.length,
      invalid,
      users: users.map((u) => ({ userId: String(u.userId), name: String(u.name ?? '') })),
      logs,
    };
  } finally {
    busy = false;
    healthCache = null;
  }
}

const server = http.createServer(async (req, res) => {
  const origin = (req.headers.origin as string | undefined)?.replace(/\/$/, '');
  const allowed = !origin || ALLOWED_ORIGINS.includes(origin);
  if (origin && allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    // Chrome: trang https công khai gọi vào localhost cần preflight có header này (Private Network Access).
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  const send = (code: number, body: unknown) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  if (!allowed) return send(403, { ok: false, error: 'Origin không nằm trong ZK_BRIDGE_ALLOWED_ORIGINS' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  try {
    if (req.method === 'GET' && req.url?.startsWith('/health')) return send(200, await checkDevice());
    if (req.method === 'POST' && req.url?.startsWith('/pull')) {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 10_000) return send(413, { ok: false, error: 'Body quá lớn' });
      }
      const body = raw ? JSON.parse(raw) : {};
      const from = body.from as string | undefined;
      const to = body.to as string | undefined;
      if ((from && !ISO_DATE.test(from)) || (to && !ISO_DATE.test(to))) {
        return send(400, { ok: false, error: 'from/to phải dạng YYYY-MM-DD' });
      }
      return send(200, { ok: true, ...(await pull(from, to)) });
    }
    return send(404, { ok: false, error: 'Not found' });
  } catch (e) {
    log(`Lỗi: ${(e as Error).message}`);
    return send(500, { ok: false, error: (e as Error).message });
  }
});

server.listen(BRIDGE_PORT, '127.0.0.1', () => {
  log(`ZK Local Bridge chạy tại http://127.0.0.1:${BRIDGE_PORT} | máy chấm công ${DEVICE_IP}:${DEVICE_PORT}`);
  log(`Origin được phép: ${ALLOWED_ORIGINS.join(', ')}`);
  if (!process.env.ZK_BRIDGE_ALLOWED_ORIGINS) {
    log('⚠️ Chưa đặt ZK_BRIDGE_ALLOWED_ORIGINS - cần thêm https://<domain-vercel> để web production dùng được.');
  }
});
