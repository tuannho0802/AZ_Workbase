// Gọi API của web AZWorkbase (module fanpage-kpi). Xác thực bằng header x-bot-secret.
import { randomUUID } from 'node:crypto';
// Có: timeout, tự thử lại khi backend Vercel đang "ngủ" (cold start / 502-504), và thông báo lỗi DỄ HIỂU
// cho các lỗi cấu hình hay gặp (trỏ nhầm domain frontend, sai secret, chưa đặt secret trên Vercel...).

const TIMEOUT_MS = 90_000;
const RETRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(message, { status, hint, retryable = false } = {}) {
    super(hint ? `${message}\n  -> ${hint}` : message);
    this.status = status;
    this.hint = hint;
    this.retryable = retryable;
  }
}

/**
 * Chuẩn hoá AZ_API_URL: bỏ "/" cuối, tự thêm "/api" nếu người dùng chỉ dán domain.
 * Trả về { base, warning }.
 */
export function normalizeApiUrl(raw) {
  if (!raw) return { base: '', warning: null };
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return { base: raw.trim().replace(/\/+$/, ''), warning: `AZ_API_URL không phải URL hợp lệ: ${raw}` };
  }
  let path = u.pathname.replace(/\/+$/, '');
  let warning = null;
  if (path === '') {
    path = '/api';
    warning = `AZ_API_URL thiếu "/api" ở cuối, bot tự dùng ${u.origin}/api`;
  }
  return { base: `${u.origin}${path}`, warning };
}

function explain(status, body, contentType, url, headers) {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  const isHtml = /text\/html/i.test(contentType || '') || /^\s*<(!doctype|html)/i.test(text);
  if (isHtml) {
    const h = (k) => (headers && typeof headers.get === 'function' ? headers.get(k) : null) || '';
    const title = (text.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim();
    const vercelError = h('x-vercel-error');
    // Vercel Firewall / Bot Protection / Attack Challenge Mode: trình duyệt qua được (giải JS), bot thì nhận trang thử thách HTML.
    if (h('x-vercel-mitigated') || /security checkpoint|vercel.*challenge|checking your browser/i.test(`${title} ${text.slice(0, 2000)}`))
      return `Vercel Firewall đang CHẶN bot (trang thử thách "Security Checkpoint", HTTP ${status}). Trình duyệt mở được nhưng bot thì không. Vào Vercel > project backend > Firewall: tắt Bot Protection / Attack Challenge Mode, hoặc thêm rule Bypass cho đường dẫn /api/fanpage-kpi-bot/.`;
    if (status === 401 || /vercel authentication|_vercel_sso|sso-api/i.test(text))
      return 'Vercel đang bật "Deployment Protection" cho domain này nên bot bị chặn. Dùng domain PRODUCTION của backend (không dùng link preview), hoặc tắt Vercel Authentication cho project backend.';
    if (/DEPLOYMENT_NOT_FOUND|NOT_FOUND/.test(vercelError) || /deployment could not be found/i.test(text))
      return `Vercel báo không có deployment ở ${url} (${vercelError || 'NOT_FOUND'}). Kiểm tra lại domain backend trong Vercel > project backend > Settings > Domains.`;
    if (/FUNCTION_INVOCATION|crashed/i.test(`${vercelError} ${title}`))
      return `Backend đang bị lỗi/crash (${vercelError || title}). Xem Vercel > project backend > Logs.`;
    return `Địa chỉ ${url} trả về trang HTML chứ không phải API (HTTP ${status}${vercelError ? `, ${vercelError}` : ''}${title ? `, trang "${title.slice(0, 60)}"` : ''}). Có thể AZ_API_URL đang trỏ vào domain FRONTEND, hoặc có proxy/tường lửa chặn giữa máy này và backend. Phải dùng domain của BACKEND + /api (ví dụ https://<backend>.vercel.app/api).`;
  }
  const msg = String(body?.message ?? text);
  if (status === 503 && /FANPAGE_KPI_BOT_SECRET/.test(msg))
    return 'Backend chưa có biến môi trường FANPAGE_KPI_BOT_SECRET. Vào Vercel > project backend > Settings > Environment Variables, thêm biến này (giống hệt trong .env của bot) rồi Redeploy.';
  if (status === 401)
    return 'FANPAGE_KPI_BOT_SECRET trong .env của bot KHÁC với giá trị trên backend. Sao chép lại cho giống hệt (không dấu cách thừa).';
  if (status === 404 && /Cannot (GET|POST)/i.test(msg))
    return 'Backend đang chạy bản CŨ chưa có API này. Deploy lại backend bản mới nhất (nhánh main).';
  if (status >= 500 && /ER_NO_SUCH_TABLE|doesn't exist|fanpage_kpi/i.test(msg))
    return 'Database chưa có bảng của Báo cáo KPI Fanpage. Chạy migration trên DB production: cd backend && npm run migration:run (với biến DB_* của production).';
  if (status === 500)
    return 'Backend lỗi 500. Xem Vercel > project backend > Logs. Hay gặp nhất: database production chưa chạy migration bảng KPI (cd backend && npm run migration:run với biến DB_* production).';
  if (status === 400) return `Dữ liệu bị từ chối: ${msg.slice(0, 300)}`;
  return null;
}

/**
 * `timeoutMs` / `retryDelayMs`: thời gian chờ mỗi lần gọi + nghỉ giữa các lần thử lại (mặc định 90 giây / 3-6 giây; test đặt nhỏ).
 */
export function createApi(
  baseUrl,
  secret,
  { userAgent = 'az-bot-kpi-fanpage', timeoutMs: defaultTimeoutMs = TIMEOUT_MS, retryDelayMs = 3000, agentId = null, onScope = null } = {},
) {
  const { base } = normalizeApiUrl(baseUrl);
  // v1.1.9 nhiều máy: mã máy gửi kèm (query) -> web chỉ trả phần Page của máy này. Backend cũ bỏ qua tham số lạ -> quét hết như cũ.
  const aid = () => (typeof agentId === 'function' ? agentId() : agentId) || null;
  const scoped = (path) => (aid() ? `${path}${path.includes('?') ? '&' : '?'}agentId=${encodeURIComponent(aid())}` : path);
  /** Web báo phần Page của máy này ({ agentId, count, total }) - null = máy này quét tất cả (1 máy / backend cũ). */
  const seeScope = (b) => {
    if (onScope) onScope(b?.scope ?? null);
    return b;
  };

  async function once(path, init) {
    const url = base + path;
    const { timeoutMs = defaultTimeoutMs, abortSignal, ...fetchInit } = init;
    const timeout = AbortSignal.timeout(timeoutMs);
    let res;
    try {
      res = await fetch(url, {
        ...fetchInit,
        signal: abortSignal ? AbortSignal.any([timeout, abortSignal]) : timeout,
        headers: {
          'content-type': 'application/json',
          'x-bot-secret': secret,
          'user-agent': userAgent,
          ...(init.headers || {}),
        },
      });
    } catch (e) {
      // Bot tự huỷ (vd bấm "Quét ngay" ở giao diện khi đang chờ tín hiệu) -> báo riêng, không coi là lỗi mạng.
      if (abortSignal?.aborted) throw new ApiError(`${init.method || 'GET'} ${path}: đã huỷ`, { status: 0, retryable: false });
      const c = e?.cause;
      const code = c?.code || c?.errors?.[0]?.code || c?.cause?.code || (e?.name === 'TimeoutError' ? 'Timeout' : '') || e?.name || '';
      const hint = /ENOTFOUND|EAI_AGAIN/.test(code)
        ? `Không tìm thấy domain trong AZ_API_URL (${base}). Kiểm tra lại chính tả / mạng Internet.`
        : /ECONNREFUSED/.test(code)
          ? `Không kết nối được ${base}. Nếu chạy local: backend đã bật chưa (cd backend && npm run start:dev / start:prod)?`
          : /Timeout|AbortError/i.test(code)
            ? `Backend phản hồi quá chậm (quá ${Math.round(timeoutMs / 1000)} giây).`
            : null;
      throw new ApiError(`${init.method || 'GET'} ${path}: không gọi được API (${code || e.message})`, { hint, retryable: true });
    }
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = text;
    }
    if (!res.ok || typeof body === 'string') {
      const hint = explain(res.status, body, contentType, url, res.headers);
      const brief = typeof body === 'string' ? body.replace(/\s+/g, ' ').slice(0, 160) : JSON.stringify(body).slice(0, 300);
      const secretMissing = res.status === 503 && /FANPAGE_KPI_BOT_SECRET/.test(brief);
      throw new ApiError(`${init.method || 'GET'} ${path} lỗi ${res.status}: ${brief}`, {
        status: res.status,
        hint,
        // v1.1.7: DB khoá chết / chờ khoá quá lâu (nhiều tab gửi cùng lúc) -> gửi lại an toàn: ingest ghi đè theo (Page, ngày),
        // chế độ cập nhật gộp theo id -> gửi 2 lần cho cùng kết quả (MySQL: "always be prepared to re-issue a transaction").
        retryable: ([502, 503, 504].includes(res.status) && !secretMissing) || (res.status >= 500 && /deadlock|ER_LOCK_DEADLOCK|Lock wait timeout|ER_LOCK_WAIT_TIMEOUT/i.test(brief)),
      });
    }
    return body;
  }

  async function call(path, init = {}) {
    let lastErr;
    for (let i = 0; i < RETRIES; i++) {
      try {
        return await once(path, init);
      } catch (e) {
        lastErr = e;
        if (!(e instanceof ApiError) || !e.retryable || i === RETRIES - 1) throw e;
        await sleep(retryDelayMs * (i + 1));
      }
    }
    throw lastErr;
  }

  const post = (path, body, opts = {}) => call(path, { method: 'POST', body: JSON.stringify(body ?? {}), ...opts });
  // Backend BẢN CŨ (chưa có "Chi tiết" lượt quét) từ chối field lạ ("property X should not exist") -> gửi lại bản rút gọn.
  const isUnknownField = (e, fields) =>
    e instanceof ApiError && e.status === 400 && fields.some((f) => new RegExp(`${f}[^\\n]*should not exist`).test(e.message));
  const postCompat = async (path, body, fields) => {
    try {
      return await post(path, body);
    } catch (e) {
      if (!isUnknownField(e, fields)) throw e;
      const slim = { ...body };
      for (const f of fields) delete slim[f];
      return post(path, slim);
    }
  };

  // Như postCompat nhưng chỉ bỏ ĐÚNG các field backend báo lạ (backend có mã máy nhưng chưa có requestKey -> vẫn giữ mã máy).
  const postStrip = async (path, body, fields) => {
    let b = body;
    for (;;) {
      try {
        return await post(path, b);
      } catch (e) {
        const bad = fields.filter((f) => f in b && isUnknownField(e, [f]));
        if (!bad.length) throw e;
        b = Object.fromEntries(Object.entries(b).filter(([k]) => !bad.includes(k)));
      }
    }
  };

  // Backend chưa có "dấu Page" (Page mới chưa có reel / ngày reel đầu tiên) -> gửi kết quả từng Page không kèm 2 field đó.
  let noPageMarks = false;
  const stripMarks = ({ noReels, firstReelDate, ...p }) => p;

  // Backend bản cũ chưa nhận các field mới trong heartbeat (`facebook` v1.0.3, `pageCount` v1.0.5, theo dõi lượt v1.0.7) -> nhớ lại, bỏ field đó.
  // v1.1.9: mã / tên máy + số tab - backend cũ không nhận thì bỏ (máy đó quét tất cả như 1 máy).
  const HB_OPTIONAL = ['facebook', 'pageCount', 'schedule', 'runTracking', 'activeRunId', 'lockedElsewhere', 'progress', 'agentId', 'agentName', 'agentNameAt', 'tabs', 'ignoreRam'];
  const unsupported = new Set();
  // v1.1.9+: backend vừa được cập nhật thì trường mới (mã máy...) lại dùng được -> cứ 30 phút thử gửi lại đủ trường.
  let unsupportedAt = 0;
  const hbBody = (hb) => {
    if (unsupported.size && Date.now() - unsupportedAt > 30 * 60_000) unsupported.clear();
    if (!hb || !unsupported.size) return hb;
    return Object.fromEntries(Object.entries(hb).filter(([k]) => !unsupported.has(k)));
  };
  const withFbCompat = async (fn, hb) => {
    for (let i = 0; ; i++) {
      try {
        return await fn(hbBody(hb));
      } catch (e) {
        const bad = HB_OPTIONAL.filter((k) => hb?.[k] !== undefined && !unsupported.has(k) && isUnknownField(e, [k]));
        if (!bad.length || i > HB_OPTIONAL.length) throw e;
        bad.forEach((k) => unsupported.add(k));
        unsupportedAt = Date.now();
      }
    }
  };

  return {
    base,
    ping: () => call('/fanpage-kpi-bot/ping'),
    listPages: () => call(scoped('/fanpage-kpi-bot/pages')).then((b) => seeScope(b).pages),
    /** Độ phủ số liệu đã chốt (v1.0.6): Page còn thiếu ngày trong [from | mốc cũ nhất, to | ngày chốt mới nhất]. 404 = backend cũ. */
    coverage: ({ from, to, days } = {}) => {
      const q = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(days ? { days: String(days) } : {}) });
      return call(scoped(`/fanpage-kpi-bot/coverage${q.toString() ? `?${q}` : ''}`));
    },
    ingest: async (payload) => {
      // v1.1.2: gửi `kind` ('post' / 'clip') để backend (v1.1.1+) tách bài viết khỏi clip - link bài có ẢNH (/photo/?fbid=) không suy
      // được loại từ link. Backend bản cũ whitelist DTO và từ chối trường lạ -> gửi lại bản không có `kind`.
      const stripKind = (pl) => ({ ...pl, pages: pl.pages.map((p) => ({ ...p, clips: p.clips.map(({ kind, ...c }) => c) })) });
      const send = async (pl) => {
        try {
          return await postCompat('/fanpage-kpi-bot/ingest', pl, ['runId']);
        } catch (e) {
          // Backend bản cũ chưa có cột "chia sẻ" -> gửi lại không kèm `shares` (quét bù `mode: merge` thì KHÔNG hạ cấp:
          // backend cũ sẽ ghi đè cả ngày bằng vài clip, mất dữ liệu).
          if (pl.mode === 'merge' || !isUnknownField(e, ['shares'])) throw e;
          const slim = { ...pl, pages: pl.pages.map((p) => ({ ...p, clips: p.clips.map(({ shares, ...c }) => c) })) };
          return postCompat('/fanpage-kpi-bot/ingest', slim, ['runId']);
        }
      };
      try {
        return await send(payload);
      } catch (e) {
        if (!isUnknownField(e, ['kind'])) throw e;
        return send(stripKind(payload));
      }
    },
    /** Quét bù: danh sách reel / bài đăng của 1 ngày KPI cần đọc lại số liệu. */
    backfillTargets: (date) => call(`/fanpage-kpi-bot/backfill-targets?date=${encodeURIComponent(date)}`),
    /** Quét bù: cập nhật số liệu bài đăng nằm ngoài khung giờ của ngày (không phải clip KPI). */
    postMetrics: (payload) => post('/fanpage-kpi-bot/post-metrics', payload),
    heartbeat: (hb) => withFbCompat((b) => post('/fanpage-kpi-bot/heartbeat', b), hb),
    /**
     * CHỜ TÍN HIỆU (long-poll): web giữ kết nối tối đa `waitSeconds` giây, có lệnh "Quét" thì trả `job` ngay.
     * Gọi 1 lần (không tự thử lại) - vòng lặp của agent tự xử lý lỗi/timeout. `abortSignal` để huỷ sớm.
     */
    wait: (hb, waitSeconds, abortSignal) =>
      withFbCompat(
        (b) =>
          once('/fanpage-kpi-bot/wait', {
            method: 'POST',
            body: JSON.stringify({ ...b, waitSeconds }),
            timeoutMs: (waitSeconds + 20) * 1000,
            abortSignal,
          }),
        hb,
      ),
    /** Báo web "bot đã TẮT bằng nút nguồn". Backend bản cũ chưa biết trạng thái 'stopped' -> gửi 'idle' kèm lời nhắn. */
    reportStopped: async (hb) => {
      // Field backend cũ không nhận (vd mã máy v1.1.9) được bỏ như heartbeat thường.
      const send = (extra) => withFbCompat((b) => once('/fanpage-kpi-bot/heartbeat', { method: 'POST', body: JSON.stringify({ ...b, ...extra }), timeoutMs: 15_000 }), hb);
      try {
        return await send({ status: 'stopped' });
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 400) throw e;
        return send({ status: 'idle', claim: false });
      }
    },
    /** Page cần kiểm tra lại follower / tuổi Page lúc rảnh (v1.0.9). */
    followerWatch: () => call(scoped('/fanpage-kpi-bot/follower-watch')).then((b) => b.items ?? []),
    /**
     * v1.2.1: Page đã có số liệu CHỐT / tạm tính theo từng ngày -> { 'YYYY-MM-DD': { final: [id], provisional: [id] } }.
     * Backend cũ chưa có API (404) -> null (bot quét như cũ).
     */
    finalStatus: async (dates) => {
      if (!dates?.length) return {};
      try {
        const b = await call(scoped(`/fanpage-kpi-bot/final-status?dates=${encodeURIComponent(dates.join(','))}`));
        return b?.dates ?? {};
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    /**
     * v1.2.0: Page đang lưu LINK CHIA SẺ (facebook.com/share/...) -> báo web sửa thành link Page thật bot vừa mở ra.
     * Trả { updated, reason?, duplicateOf? }. Backend cũ chưa có API (404) -> { updated: false, reason: 'unsupported' }.
     */
    fixPageUrl: async (body) => {
      try {
        return await post('/fanpage-kpi-bot/page-url', body);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return { updated: false, reason: 'backend chưa hỗ trợ sửa link (cần deploy backend mới)' };
        throw e;
      }
    },
    /** Chỉ cập nhật follower / ngày tạo Page (không đụng số liệu clip). */
    sendFollowers: (body) => post('/fanpage-kpi-bot/followers', body),
    // v1.1.9: kèm mã máy (lượt của máy nào) - backend cũ từ chối field lạ -> gửi lại không kèm.
    // `requestKey`: 1 mã cho 1 lần bắt đầu lượt - thử lại sau timeout (lần đầu đã ghi trên web) dùng CÙNG mã -> web trả lại lượt cũ,
    // không tạo thêm 1 lượt "đang chạy" mồ côi (bị báo "ngừng giữa chừng"). Backend cũ không nhận -> gửi lại không kèm.
    startRun: (input) =>
      postStrip('/fanpage-kpi-bot/runs', { ...input, ...(aid() ? { agentId: aid() } : {}), requestKey: randomUUID() }, ['agentId', 'requestKey']).then((b) => b.id),
    finishRun: async (id, r) => {
      const body = () => ({
        status: r.status === 'success' ? 'success' : 'failed',
        ...(r.message ? { message: String(r.message).slice(0, 1000) } : {}),
        ...(Array.isArray(r.dates) ? { dates: r.dates.slice(0, 31) } : {}),
        ...(Number.isInteger(r.pagesOk) ? { pagesOk: r.pagesOk } : {}),
        ...(Array.isArray(r.pagesFailed) ? { pagesFailed: r.pagesFailed.slice(0, 500).map((n) => String(n).slice(0, 200)) } : {}),
        // `skipped` chỉ dùng trong bot (Page bỏ qua vẫn gửi dạng ok=false + lý do) -> không gửi field lạ cho backend.
        // `noReels` / `firstReelDate` (v1.0.7, dấu Page): backend cũ không nhận -> nhớ lại, bỏ 2 field này (vẫn giữ Chi tiết).
        ...(Array.isArray(r.pages) ? { pages: r.pages.slice(0, 500).map(({ skipped, ...p }) => (noPageMarks ? stripMarks(p) : p)) } : {}),
        ...(Array.isArray(r.logs) ? { logs: r.logs.slice(-400) } : {}),
      });
      const path = `/fanpage-kpi-bot/runs/${encodeURIComponent(id)}/finish`;
      try {
        return await post(path, body());
      } catch (e) {
        // Backend chưa có dấu Page -> bỏ noReels / firstReelDate rồi gửi lại (vẫn giữ Chi tiết từng Page).
        if (!noPageMarks && isUnknownField(e, ['noReels', 'firstReelDate'])) {
          noPageMarks = true;
          return postCompat(path, body(), ['pages', 'logs']);
        }
        if (!isUnknownField(e, ['pages', 'logs'])) throw e;
        const { pages, logs, ...slim } = body();
        return post(path, slim);
      }
    },
  };
}
