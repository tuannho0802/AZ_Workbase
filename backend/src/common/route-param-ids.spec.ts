/**
 * Audit 14/12/2026 - PARAM-ID-01 (AZ-Workbase Skills/SYSTEM_AUDIT_CASES.md).
 *
 * Route `:id` không có ParseIntPipe -> `GET /customers/abc` chạy thẳng xuống
 * SQL thành "Unknown column 'NaN'" -> 500 (lộ cả câu lỗi SQL) thay vì 400.
 * Spec quét tĩnh mọi controller: tham số đường dẫn kiểu số (`id`, `...Id`)
 * PHẢI qua ParseIntPipe, trừ danh sách ngoại lệ là id dạng chuỗi thật.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const ROOT = join(__dirname, '..');

// id KHÔNG phải số nguyên (uuid, mã bot...) - thêm vào đây kèm lý do nếu cần.
const STRING_ID_ALLOWLIST = new Set([
  'modules/fanpage-kpi/fanpage-kpi.controller.ts:id', // id lượt quét bot (chuỗi)
  'modules/fanpage-kpi/fanpage-kpi-bot.controller.ts:id', // id lượt quét bot (chuỗi)
  'modules/fanpage-kpi/fanpage-kpi.controller.ts:agentId', // mã máy chạy bot
]);

function controllers(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return controllers(p);
    return name.endsWith('.controller.ts') ? [p] : [];
  });
}

describe('PARAM-ID-01: tham số id trên URL luôn qua ParseIntPipe', () => {
  it('không còn @Param(\'id\'|\'...Id\') thô ở controller', () => {
    const offenders: string[] = [];
    for (const file of controllers(join(ROOT, 'modules'))) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/@Param\('(id|[a-z]+Id)'(\s*,\s*[A-Za-z]+)?\)/g)) {
        if (m[2]?.includes('ParseIntPipe')) continue;
        if (STRING_ID_ALLOWLIST.has(`${rel}:${m[1]}`)) continue;
        const line = src.slice(0, m.index).split('\n').length;
        offenders.push(`${rel}:${line} @Param('${m[1]}')`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
