// Giao diện quản lý cục bộ của bot: http://127.0.0.1:<cổng> (mặc định 47890, trùng thì tự lấy cổng rảnh kế tiếp).
// Chỉ nghe 127.0.0.1 (không mở ra mạng). Chặn trang web lạ gọi vào:
//   - Host phải là 127.0.0.1:<cổng> hoặc localhost:<cổng> (chống DNS rebinding)
//   - Mọi lệnh thay đổi (POST) phải có header x-az-bot: 1 (trình duyệt không cho trang khác tự gắn header này nếu không qua CORS).
// Cổng thật đang dùng ghi ra UI_PORT_FILE để shortcut "Mo giao dien" mở đúng địa chỉ.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT, UI_PORT_FILE } from './paths.mjs';

const MAX_BODY = 16 * 1024;
export class UiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function listenOn(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (e) => {
      server.off('listening', onListening);
      reject(e);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/**
 * routes: { 'GET /api/status': async (body, query) => obj, 'POST /api/config': ... }
 * Trả { port, close }.
 */
export async function startUiServer({ preferredPort, routes, log = console.log, tries = 50 }) {
  let port = 0;
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    try {
      const host = String(req.headers.host || '').toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(403, { message: 'Host không hợp lệ' });
      const url = new URL(req.url, `http://${host}`);
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(200, fs.readFileSync(path.join(ROOT, 'ui', 'index.html'), 'utf8'), 'text/html; charset=utf-8');
      }
      const key = `${req.method} ${url.pathname}`;
      const handler = routes[key];
      if (!handler) return send(404, { message: 'Không có' });
      let body = {};
      if (req.method === 'POST') {
        if (req.headers['x-az-bot'] !== '1') return send(403, { message: 'Thiếu header x-az-bot' });
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > MAX_BODY) return send(413, { message: 'Dữ liệu quá lớn' });
        }
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          return send(400, { message: 'JSON không hợp lệ' });
        }
      }
      const out = await handler(body, Object.fromEntries(url.searchParams));
      return send(200, out ?? { ok: true });
    } catch (e) {
      return send(e instanceof UiError ? e.status : 500, { message: String(e?.message || e) });
    }
  });

  let lastErr;
  for (let p = preferredPort; p < preferredPort + tries && p <= 65535; p++) {
    try {
      port = await listenOn(server, p);
      break;
    } catch (e) {
      lastErr = e;
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    }
  }
  if (!port) throw new Error(`Không tìm được cổng rảnh cho giao diện (${preferredPort}-${preferredPort + tries - 1}): ${lastErr?.message}`);
  if (port !== preferredPort) log(`Cổng ${preferredPort} đang bị chương trình khác dùng, giao diện chuyển sang cổng ${port}.`);
  try {
    fs.mkdirSync(path.dirname(UI_PORT_FILE), { recursive: true });
    fs.writeFileSync(UI_PORT_FILE, String(port));
  } catch (e) {
    log(`  ! Không ghi được ${UI_PORT_FILE}: ${e.message}`);
  }
  return { port, close: () => server.close() };
}
