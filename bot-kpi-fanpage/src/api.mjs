// Gọi API của web AZWorkbase (module fanpage-kpi). Xác thực bằng header x-bot-secret.
export function createApi(baseUrl, secret) {
  const base = baseUrl.replace(/\/+$/, '');
  async function call(path, init = {}) {
    const res = await fetch(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-bot-secret': secret, ...(init.headers || {}) },
    });
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { raw: text.slice(0, 300) };
    }
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} lỗi ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
    return body;
  }
  return {
    listPages: () => call('/fanpage-kpi-bot/pages').then((b) => b.pages),
    ingest: (payload) => call('/fanpage-kpi-bot/ingest', { method: 'POST', body: JSON.stringify(payload) }),
  };
}
