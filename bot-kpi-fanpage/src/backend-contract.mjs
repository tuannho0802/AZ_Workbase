// Kiểm tra backend có ĐỦ các API bot cần và đúng bản (npm run check, mục "API bot dùng").
// AN TOÀN với backend production: chỉ gọi API ĐỌC, hoặc gửi dữ liệu CỐ Ý SAI để backend từ chối (400) - không ghi gì vào DB.
// 400 với lý do đúng = API có và đang kiểm tra dữ liệu; 404 = backend bản cũ chưa có API đó; lỗi khác = sự cố kết nối / server.
import { addDays, kpiDateOf } from './kpi-time.mjs';

const brief = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 200);
const isOld = (e) => e?.status === 404;

/**
 * Trả danh sách { name, level: 'ok' | 'warn' | 'bad', msg }.
 * `now` / `startHour` cho test.
 */
export async function checkBackendContract(api, { now = new Date(), startHour = 9 } = {}) {
  const out = [];
  const push = (name, level, msg) => out.push({ name, level, msg });
  const yesterday = addDays(kpiDateOf(now, startHour), -1);

  // 1) API đọc
  const reads = [
    ['Độ phủ số liệu (coverage)', () => api.coverage({ days: 7 }), (r) => `${r?.total ?? '?'} Page, ${r?.pages?.length ?? 0} Page còn thiếu ngày`],
    ['Kiểm tra lại follower (follower-watch)', () => api.followerWatch(), (r) => `${r?.length ?? 0} Page cần kiểm tra`],
    [`Danh sách quét bù ngày ${yesterday} (backfill-targets)`, () => api.backfillTargets(yesterday), (r) => `${(r?.pages ?? []).reduce((a, p) => a + (p.items?.length ?? 0), 0)} reel / bài`],
  ];
  for (const [name, fn, desc] of reads) {
    try {
      push(name, 'ok', desc(await fn()));
    } catch (e) {
      push(name, isOld(e) ? 'warn' : 'bad', isOld(e) ? 'Backend bản cũ chưa có API này - deploy backend mới nhất' : brief(e));
    }
  }

  // 2) API ghi: gửi dữ liệu SAI có chủ đích -> phải bị từ chối 400 (không ghi gì).
  const rejects = [
    {
      name: 'Gửi số liệu (ingest, chế độ cập nhật)',
      // Ngày rất xa trong tương lai -> backend mới: "Ngày KPI chưa bắt đầu"; backend chưa có chế độ cập nhật: "mode must be...".
      fn: () => api.ingest({ date: '2999-01-01', mode: 'merge', pages: [] }),
      expect: /chưa bắt đầu/i,
      oldIf: /mode must be one of/i,
      oldMsg: 'Backend chưa có chế độ CẬP NHẬT (merge) - Tổng kết tuần / Page đọc thiếu sẽ không gửi được. Deploy backend mới nhất.',
    },
    {
      name: 'Gửi follower (followers)',
      fn: () => api.sendFollowers({ fanpageId: 0, followers: -1 }),
      expect: /fanpageId|followers/i,
    },
    {
      name: 'Sửa link chia sẻ (page-url)',
      fn: () => api.fixPageUrl({ fanpageId: 0, from: '', url: '' }),
      expect: /fanpageId|url|from/i,
      // api.fixPageUrl tự đổi 404 thành { updated: false, reason } -> xem nhánh "không lỗi" bên dưới.
    },
    {
      name: 'Kết thúc lượt quét (runs/:id/finish)',
      fn: () => api.finishRun('kiem-tra-ket-noi-khong-ton-tai', { status: 'success', message: 'kiểm tra kết nối' }),
      expect: /Không thấy lượt chạy/i,
      okStatus: 404,
    },
  ];
  for (const c of rejects) {
    try {
      const r = await c.fn();
      if (r && r.updated === false && /deploy backend/i.test(String(r.reason))) push(c.name, 'warn', 'Backend bản cũ chưa có API này - deploy backend mới nhất');
      else push(c.name, 'bad', 'Backend NHẬN dữ liệu sai (lẽ ra phải từ chối) - kiểm tra lại bản backend');
    } catch (e) {
      const msg = brief(e);
      if ((e?.status === 400 || e?.status === c.okStatus) && c.expect.test(e.message)) push(c.name, 'ok', 'API có, kiểm tra dữ liệu đúng');
      else if (c.oldIf?.test(e.message)) push(c.name, 'warn', c.oldMsg);
      else if (isOld(e) && !c.okStatus) push(c.name, 'warn', 'Backend bản cũ chưa có API này - deploy backend mới nhất');
      else push(c.name, 'bad', msg);
    }
  }
  return out;
}
