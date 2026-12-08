import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followerCountIn, pageKeyOf, pickFollowers } from './followers.mjs';

const PAGE = 'https://www.facebook.com/people/Th%E1%BB%8B-Tr%C6%B0%E1%BB%9Dng-V%C3%A0ng/61597204020494';
const own = (text) => ({ href: 'https://www.facebook.com/profile.php?id=61597204020494&sk=followers', text });
const other = (text) => ({ href: 'https://www.facebook.com/profile.php?id=61500000000001&sk=followers', text });

test('đọc số follower trong chữ', () => {
  assert.equal(followerCountIn('0 followers'), 0);
  assert.equal(followerCountIn('0 người theo dõi'), 0);
  assert.equal(followerCountIn('1 follower'), 1);
  assert.equal(followerCountIn('1,6K người theo dõi • 2 đang theo dõi'), 1600);
  assert.equal(followerCountIn('12,5 N người theo dõi'), 12500);
  assert.equal(followerCountIn('50 lượt thích • 1.234 người theo dõi'), 1234);
  assert.equal(followerCountIn('5 following'), null);
  assert.equal(followerCountIn('Người theo dõi'), null);
});

test('danh tính Page trong link', () => {
  assert.equal(pageKeyOf(PAGE), '61597204020494');
  assert.equal(pageKeyOf('https://www.facebook.com/profile.php?id=61597204020494&sk=reels_tab'), '61597204020494');
  assert.equal(pageKeyOf('https://www.facebook.com/GiaVang/followers/'), 'giavang');
  assert.equal(pageKeyOf('https://example.com/GiaVang'), null);
});

test('sự cố 08/12: Page 0 follower, trang có Page khác 1,6K -> lấy 0', () => {
  assert.equal(pickFollowers({ links: [other('1,6K người theo dõi'), own('0 người theo dõi')] }, [PAGE]), 0);
});

test('không chắc -> null (không gửi)', () => {
  assert.equal(pickFollowers({ links: [other('1,6K người theo dõi')] }, [PAGE]), null);
  assert.equal(pickFollowers({ header: ['1,6K người theo dõi', '0 người theo dõi'] }, [PAGE]), null);
  assert.equal(pickFollowers({}, [PAGE]), null);
});

test('link đổi id <-> tên rút gọn; không có link thì dùng phần đầu Page', () => {
  const l = { href: 'https://www.facebook.com/GiaVang/followers/', text: '849 followers' };
  assert.equal(pickFollowers({ links: [l] }, [PAGE, 'https://www.facebook.com/giavang/reels/']), 849);
  assert.equal(pickFollowers({ header: ['849 người theo dõi', '849 người theo dõi • 1 đang theo dõi'] }, [PAGE]), 849);
});
