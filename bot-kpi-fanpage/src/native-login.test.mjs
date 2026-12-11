import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportWhenClosed, hiddenOpts, nativeArgs, nativeSession, profileDirFor } from './native-login.mjs';

const logged = (id) => ({ cookies: [{ name: 'c_user', value: id, domain: '.facebook.com', path: '/' }, { name: 'xs', value: 'x', domain: '.facebook.com', path: '/' }], origins: [] });

test('v1.2.2: Chromium THƯỜNG - hồ sơ riêng lưu lại (không ẩn danh), không cờ điều khiển tự động', () => {
  const dir = profileDirFor('active', '/data/chrome-profiles');
  assert.equal(dir, path.join('/data/chrome-profiles', 'active'));
  assert.equal(profileDirFor('../x', '/b'), path.join('/b', 'x'));
  const args = nativeArgs(dir);
  assert.ok(args.includes(`--user-data-dir=${dir}`));
  assert.ok(!args.some((a) => /automation|remote-debugging|incognito|headless/.test(a)), 'không phải Chromium điều khiển tự động / ẩn danh');
  assert.equal(args.at(-1), 'https://www.facebook.com/');
  assert.deepEqual(hiddenOpts({ legacy: true, executablePath: 'c:/c109/chrome.exe' }), { headless: false, args: ['--headless=new'], executablePath: 'c:/c109/chrome.exe' });
  assert.deepEqual(hiddenOpts({ legacy: false }), { headless: true, channel: 'chromium' });
});

test('v1.2.2: chép phiên vào hồ sơ -> mở Chromium thường -> người dùng đóng -> đọc cookie (thử lại khi hồ sơ còn bị giữ)', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nl-'));
  const exe = path.join(base, 'chrome');
  fs.writeFileSync(exe, '');
  const calls = [];
  const spawnFn = (file, args) => {
    calls.push({ file, args });
    const ch = new EventEmitter();
    setTimeout(() => ch.emit('exit', 0), 10);
    return ch;
  };
  let reads = 0;
  const said = [];
  const state = await nativeSession({
    profileDir: path.join(base, 'p'),
    seedState: logged('1000123'),
    say: (m) => said.push(m),
    deps: {
      loadPw: async () => ({ legacy: false, executablePath: exe, chromium: {} }),
      seed: async () => true,
      spawnFn,
      read: async () => {
        if (++reads < 2) throw new Error('ProcessSingleton: profile in use');
        return logged('1000123');
      },
    },
  }).catch((e) => e);
  assert.equal(calls[0].file, exe);
  assert.ok(calls[0].args[0].startsWith('--user-data-dir='));
  assert.ok(said.some((m) => /chép phiên đăng nhập hiện tại/.test(m)));
  assert.equal(reads, 2, 'hồ sơ còn bị giữ -> thử lại');
  assert.equal(state.cookies[0].value, '1000123');
});

test('v1.2.2: đóng cửa sổ mà chưa đăng nhập -> null; hết giờ chờ hồ sơ -> lỗi', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nl-'));
  const exe = path.join(base, 'chrome');
  fs.writeFileSync(exe, '');
  const spawnFn = () => {
    const ch = new EventEmitter();
    setTimeout(() => ch.emit('exit', 0), 5);
    return ch;
  };
  const r = await nativeSession({
    profileDir: path.join(base, 'p'),
    deps: { loadPw: async () => ({ executablePath: exe, chromium: {} }), spawnFn, read: async () => ({ cookies: [], origins: [] }) },
  });
  assert.equal(r, null);
  let t = 0;
  await assert.rejects(exportWhenClosed('x', { read: async () => { throw new Error('in use'); }, waitMs: 10, stepMs: 1, now: () => (t += 6) }), /in use/);
  await assert.rejects(
    nativeSession({ profileDir: path.join(base, 'q'), deps: { loadPw: async () => ({ executablePath: path.join(base, 'none'), chromium: {} }) } }),
    /Không thấy Chromium/,
  );
});
