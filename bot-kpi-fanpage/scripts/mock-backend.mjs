// Backend GIẢ cho CI: kiểm tra bot cài bằng bộ cài (tác vụ SYSTEM) có gửi heartbeat lên "web" không.
//   node scripts/mock-backend.mjs <port> <secret> <file-ghi-trang-thai.json>
// Ghi trạng thái (số heartbeat, heartbeat cuối) ra file để script CI đọc.
import fs from 'node:fs';
import http from 'node:http';

const [port = '39999', secret = 'ci-secret-0123456789abcdef', out = 'mock-state.json'] = process.argv.slice(2);
const state = { heartbeats: 0, last: null, pings: 0, waits: 0 };
const save = () => fs.writeFileSync(out, JSON.stringify(state, null, 2));
save();
http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (code, obj) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      const url = req.url.replace(/^\/api/, '');
      if (req.headers['x-bot-secret'] !== secret) return send(401, { message: 'Secret không hợp lệ.' });
      if (url === '/fanpage-kpi-bot/ping') {
        state.pings++;
        save();
        return send(200, { ok: true, serverTime: new Date().toISOString() });
      }
      if (url === '/fanpage-kpi-bot/pages') return send(200, { pages: [] });
      if (url === '/fanpage-kpi-bot/heartbeat') {
        state.heartbeats++;
        state.last = JSON.parse(body || '{}');
        save();
        return send(200, { job: null, serverTime: new Date().toISOString() });
      }
      // Chờ tín hiệu (long-poll): giữ kết nối tối đa waitSeconds (CI giả lập: tối đa 3 giây) rồi trả job null.
      if (url === '/fanpage-kpi-bot/wait') {
        const b = JSON.parse(body || '{}');
        state.waits++;
        state.heartbeats++;
        state.last = b;
        save();
        return setTimeout(() => send(200, { job: null, serverTime: new Date().toISOString() }), Math.min(3, b.waitSeconds || 1) * 1000);
      }
      if (url === '/fanpage-kpi-bot/runs') return send(200, { id: 'ci' });
      return send(404, { message: `Cannot ${req.method} ${req.url}` });
    });
  })
  .listen(Number(port), '127.0.0.1', () => console.log(`mock backend :${port}`));
