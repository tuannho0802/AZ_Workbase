import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkForUpdate, compareVersions, downloadUpdate, pickLatestRelease, sha256From, silentArgs } from './updater.mjs';

const asset = (name, url = `https://x/${name}`, size = 3) => ({ name, browser_download_url: url, size });
const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: [asset('AZBotKpiFanpage-Setup.exe'), asset('SHA256SUMS.txt')], ...extra });

test('so sánh phiên bản', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('1.0.0', '1.3.9') < 0);
  assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
});

test('chọn release bot mới nhất: bỏ nháp, pre-release, tag lạ, release thiếu bộ cài', () => {
  const latest = pickLatestRelease([
    rel('bot-v1.0.1'),
    rel('bot-v1.2.0', { draft: true }),
    rel('bot-v1.1.0', { prerelease: true }),
    rel('v9.9.9'),
    rel('bot-v1.0.9', { assets: [asset('other.zip')] }),
    rel('bot-v1.0.2'),
  ]);
  assert.equal(latest.version, '1.0.2');
  assert.equal(latest.setupUrl, 'https://x/AZBotKpiFanpage-Setup.exe');
  assert.equal(pickLatestRelease([]), null);
});

test('đọc SHA256SUMS.txt', () => {
  const h = 'a'.repeat(64);
  assert.equal(sha256From(`${'b'.repeat(64)}  other.zip\r\n${h}  AZBotKpiFanpage-Setup.exe\n`, 'AZBotKpiFanpage-Setup.exe'), h);
  assert.equal(sha256From('rác', 'AZBotKpiFanpage-Setup.exe'), null);
});

test('lệnh cài đè im lặng giữ cấu hình (không truyền MODE/APIURL/SECRET)', () => {
  const a = silentArgs('C:\\log.txt');
  assert.ok(a.includes('/VERYSILENT') && a.includes('/SUPPRESSMSGBOXES'));
  assert.ok(!a.some((x) => /MODE|APIURL|SECRET/.test(x)));
});

test('checkForUpdate: có bản mới / repo chưa có release / rate limit', async () => {
  const fake = (status, body, headers = {}) => async () => new Response(JSON.stringify(body), { status, headers });
  const r = await checkForUpdate({ repo: 'a/b', current: '1.0.0', fetchImpl: fake(200, [rel('bot-v1.0.1')]) });
  assert.equal(r.newer, true);
  assert.equal(r.latest.version, '1.0.1');
  assert.equal((await checkForUpdate({ repo: 'a/b', current: '1.0.0', fetchImpl: fake(200, []) })).latest, null);
  assert.equal((await checkForUpdate({ repo: 'a/b', current: '1.0.1', fetchImpl: fake(200, [rel('bot-v1.0.1')]) })).newer, false);
  await assert.rejects(checkForUpdate({ repo: 'a/b', current: '1.0.0', fetchImpl: fake(403, {}, { 'x-ratelimit-remaining': '0' }) }), /rate limit/);
  await assert.rejects(checkForUpdate({ repo: 'a/b', current: '1.0.0', fetchImpl: fake(403, {}) }), /từ chối/);
});

test('tải bộ cài: kiểm SHA256, sai mã thì huỷ, đúng thì dùng lại file đã tải', async () => {
  const good = Buffer.from('bo-cai-gia');
  let served = good;
  let downloads = 0;
  const srv = http.createServer((req, res) => {
    if (req.url === '/sums') return res.end(`${crypto.createHash('sha256').update(good).digest('hex')}  AZBotKpiFanpage-Setup.exe\n`);
    downloads++;
    res.end(served);
  });
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const latest = { version: '1.0.1', setupUrl: `${base}/setup`, setupSize: good.length, sumsUrl: `${base}/sums` };
  try {
    served = Buffer.from('bo-cai-hon'); // cùng kích thước, khác nội dung
    await assert.rejects(downloadUpdate(latest, dir), /SHA256/);
    assert.deepEqual(fs.readdirSync(dir), []);
    served = good;
    const file = await downloadUpdate(latest, dir);
    assert.equal(fs.readFileSync(file, 'utf8'), 'bo-cai-gia');
    const before = downloads;
    assert.equal(await downloadUpdate(latest, dir), file);
    assert.equal(downloads, before, 'file đúng đã có thì không tải lại');
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
