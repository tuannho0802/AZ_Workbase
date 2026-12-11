import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptServerName, agentFields, cleanName, loadAgentIdentity, setAgentName } from './agent-id.mjs';

const store = (init = {}) => {
  let st = { ...init };
  return { read: () => st, write: (p) => (st = { ...st, ...p }), get: () => st };
};

test('v1.1.9: mã máy sinh 1 lần, giữ nguyên các lần sau', () => {
  const s = store();
  const a = loadAgentIdentity({ host: 'WIN165377', ...s });
  assert.match(a.id, /^[0-9a-f]{12}$/);
  assert.equal(a.cloned, undefined);
  const b = loadAgentIdentity({ host: 'WIN165377', ...s });
  assert.equal(b.id, a.id);
});

test('v1.1.9: chép thư mục bot sang VPS khác (tên máy khác) -> mã mới, bỏ tên của máy gốc', () => {
  const s = store({ agent: { id: 'aaaabbbbcccc', host: 'WIN165377', name: 'A4', nameAt: '2026-12-10T00:00:00.000Z' } });
  const a = loadAgentIdentity({ host: 'WIN999', ...s });
  assert.notEqual(a.id, 'aaaabbbbcccc');
  assert.equal(a.name, null);
  assert.equal(a.cloned, true);
  assert.equal(s.get().agent.host, 'WIN999');
});

test('v1.1.9: đổi tên ở Tool / web - bên đổi sau thắng', () => {
  const s = store();
  let a = loadAgentIdentity({ host: 'H', ...s });
  a = setAgentName(a, '  A4  ', { now: new Date('2026-12-11T01:00:00Z'), write: s.write });
  assert.equal(a.name, 'A4');
  assert.deepEqual(agentFields(a), { agentId: a.id, agentName: 'A4', agentNameAt: '2026-12-11T01:00:00.000Z' });
  // Web trả tên cũ hơn -> giữ.
  assert.equal(adoptServerName(a, { id: a.id, name: 'X', nameAt: '2026-12-11T00:00:00.000Z' }, { write: s.write }), null);
  // Web đổi sau -> nhận.
  const b = adoptServerName(a, { id: a.id, name: 'A12', nameAt: '2026-12-11T02:00:00.000Z' }, { write: s.write });
  assert.equal(b.name, 'A12');
  assert.equal(s.get().agent.name, 'A12');
  // Không đúng máy / không mốc -> bỏ qua.
  assert.equal(adoptServerName(b, { id: 'other', name: 'Z', nameAt: '2027-01-01T00:00:00Z' }), null);
  assert.equal(adoptServerName(b, { id: b.id, name: 'Z' }), null);
  assert.equal(cleanName('   '), null);
});
