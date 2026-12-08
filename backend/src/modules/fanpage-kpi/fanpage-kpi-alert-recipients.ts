/** Người nhận thông báo bot Báo cáo KPI Fanpage - lưu ở `settings` (không cần migration). */
export const ALERT_RECIPIENTS_KEY = 'fanpage_kpi.alert_recipients';

export function parseAlertRecipients(raw: string | null | undefined): { userIds: number[] } {
  if (!raw) return { userIds: [] };
  try {
    const v = JSON.parse(raw) as { userIds?: unknown };
    const ids = Array.isArray(v.userIds) ? v.userIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    return { userIds: [...new Set(ids)] };
  } catch {
    return { userIds: [] };
  }
}
