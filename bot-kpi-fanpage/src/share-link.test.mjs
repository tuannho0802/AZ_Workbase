import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalPageUrl, isShareLink, pageUrlForScan, resolveShareLink } from './share-link.mjs';

test('isShareLink: nhận link chia sẻ / rút gọn của Facebook', () => {
  assert.equal(isShareLink('https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr'), true);
  assert.equal(isShareLink('https://facebook.com/share/14vxauHXcuS'), true);
  assert.equal(isShareLink('https://m.facebook.com/share/p/1AbC/'), true);
  assert.equal(isShareLink('https://web.facebook.com/share/r/1AbC/'), true);
  assert.equal(isShareLink('https://fb.me/abc123'), true);
  assert.equal(isShareLink('https://www.facebook.com/giavang'), false);
  assert.equal(isShareLink('https://www.facebook.com/profile.php?id=61550000000000'), false);
  assert.equal(isShareLink('https://www.facebook.com/shareholders'), false);
  assert.equal(isShareLink('không phải link'), false);
});

test('canonicalPageUrl: link Facebook chuyển hướng tới -> link gốc Page', () => {
  assert.equal(canonicalPageUrl('https://www.facebook.com/profile.php?id=61550000000000&mibextid=wwXIfr&rdid=xyz'), 'https://www.facebook.com/profile.php?id=61550000000000');
  assert.equal(canonicalPageUrl('https://m.facebook.com/giavang.online/?mibextid=wwXIfr'), 'https://www.facebook.com/giavang.online');
  assert.equal(canonicalPageUrl('https://www.facebook.com/people/Gia-Vang/61550000000000/?mibextid=1'), 'https://www.facebook.com/people/Gia-Vang/61550000000000/');
  assert.equal(canonicalPageUrl('https://www.facebook.com/giavang/posts/pfbid0abc'), 'https://www.facebook.com/giavang');
  assert.equal(canonicalPageUrl('https://www.facebook.com/permalink.php?story_fbid=123456&id=61550000000000'), 'https://www.facebook.com/profile.php?id=61550000000000');
  assert.equal(canonicalPageUrl('https://www.facebook.com/pg/giavang/about'), 'https://www.facebook.com/giavang');
  // Không suy ra được Page
  assert.equal(canonicalPageUrl('https://www.facebook.com/share/14vxauHXcuS/'), null);
  assert.equal(canonicalPageUrl('https://www.facebook.com/login/?next=x'), null);
  assert.equal(canonicalPageUrl('https://www.facebook.com/reel/123456789'), null);
  assert.equal(canonicalPageUrl('https://www.facebook.com/watch/?v=1'), null);
  assert.equal(canonicalPageUrl('https://www.facebook.com/profile.php'), null);
  assert.equal(canonicalPageUrl('https://example.com/giavang'), null);
});

/** Trang giả: goto() đặt địa chỉ, sau `afterPolls` lần đọc url() thì "chuyển hướng" sang `target`. */
function fakePage(target, { afterPolls = 2, meta = [] } = {}) {
  let cur = '';
  let polls = 0;
  return {
    goto: async (u) => {
      cur = u;
    },
    url: () => (++polls > afterPolls && target ? target : cur),
    evaluate: async () => meta,
  };
}

test('resolveShareLink: chờ Facebook chuyển hướng bằng JS rồi lấy link Page', async () => {
  const page = fakePage('https://www.facebook.com/profile.php?id=61550000000000&mibextid=wwXIfr');
  const r = await resolveShareLink(page, 'https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr', { pollMs: 1 });
  assert.equal(r.url, 'https://www.facebook.com/profile.php?id=61550000000000');
  assert.equal(r.via, 'redirect');
});

test('resolveShareLink: không chuyển hướng -> đọc link canonical; không có -> lỗi dễ hiểu; trang đăng nhập -> lỗi', async () => {
  const viaMeta = await resolveShareLink(fakePage(null, { meta: ['https://www.facebook.com/giavang/'] }), 'https://www.facebook.com/share/abc/', { timeoutMs: 5, pollMs: 1 });
  assert.equal(viaMeta.url, 'https://www.facebook.com/giavang');
  await assert.rejects(resolveShareLink(fakePage(null), 'https://www.facebook.com/share/abc/', { timeoutMs: 5, pollMs: 1 }), /không mở ra Page/);
  await assert.rejects(resolveShareLink(fakePage('https://www.facebook.com/login/?next=1', { afterPolls: 0 }), 'https://www.facebook.com/share/abc/', { pollMs: 1 }), /đăng nhập/);
});

test('pageUrlForScan: link thường giữ nguyên; link chia sẻ -> mở 1 lần (nhớ cache) + báo web sửa link', async () => {
  const normal = await pageUrlForScan(null, { id: 1, name: 'A', url: 'https://www.facebook.com/a' }, { log: () => {} });
  assert.deepEqual(normal, { url: 'https://www.facebook.com/a', fixed: null });

  const store = new Map();
  const cache = { get: (k) => store.get(k) ?? null, set: (k, v) => store.set(k, v) };
  const calls = [];
  const api = { fixPageUrl: async (b) => (calls.push(b), { updated: true }) };
  let opened = 0;
  const resolve = async () => (opened++, { url: 'https://www.facebook.com/profile.php?id=61550000000000' });
  const p = { id: 7, name: 'B', url: 'https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr' };
  const r1 = await pageUrlForScan({}, p, { api, cache, resolve, log: () => {} });
  const r2 = await pageUrlForScan({}, p, { api, cache, resolve, log: () => {} });
  assert.equal(r1.url, 'https://www.facebook.com/profile.php?id=61550000000000');
  assert.deepEqual(r1.fixed, { from: p.url, to: r1.url, saved: true });
  assert.equal(r2.url, r1.url);
  assert.equal(opened, 1, 'lượt sau dùng link đã nhớ, không mở lại link chia sẻ');
  assert.deepEqual(calls[0], { fanpageId: 7, from: p.url, url: r1.url });

  // Web lỗi -> vẫn quét bằng link thật
  const bad = { fixPageUrl: async () => { throw new Error('500'); } };
  const r3 = await pageUrlForScan({}, p, { api: bad, cache, resolve, log: () => {} });
  assert.equal(r3.url, r1.url);
  assert.equal(r3.fixed.saved, false);
});
