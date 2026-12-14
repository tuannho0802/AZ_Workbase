import { translateEventTitle } from './event-title-vi';

/** 1 dòng lịch kinh tế đã chuẩn hoá từ feed Forex Factory (hàm THUẦN - không gọi mạng). */
export interface CalendarEventRow {
  eventAt: Date;
  /** true = FF chỉ ghi ngày ("All Day" / "Tentative"), không có giờ cụ thể. */
  allDay: boolean;
  currency: string;
  impact: 'high' | 'medium' | 'low' | 'holiday' | 'other';
  title: string;
  titleVi: string | null;
  forecast: string | null;
  previous: string | null;
  actual: string | null;
}

const IMPACTS: Record<string, CalendarEventRow['impact']> = {
  high: 'high', medium: 'medium', low: 'low', holiday: 'holiday', 'non-economic': 'other',
};

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Feed `ff_calendar_thisweek.json`: mảng `{ title, country, date, impact, forecast, previous }`, `date` ISO có múi giờ
 * (vd "2026-12-14T08:30:00-05:00"). Dòng hỏng (thiếu tiêu đề / ngày không đọc được) bị bỏ qua.
 * Giờ 00:00 đúng (theo múi giờ của feed) được coi là "cả ngày" (FF ghi All Day / Tentative như vậy).
 */
export function parseFfCalendar(data: unknown): CalendarEventRow[] {
  if (!Array.isArray(data)) throw new Error('Feed lịch kinh tế không đúng định dạng (không phải mảng)');
  const out: CalendarEventRow[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const title = str(r.title, 255);
    const date = str(r.date, 40);
    if (!title || !date) continue;
    const t = Date.parse(date);
    if (Number.isNaN(t)) continue;
    out.push({
      eventAt: new Date(t),
      allDay: /T00:00:00/.test(date),
      currency: (str(r.country, 10) ?? 'ALL').toUpperCase(),
      impact: IMPACTS[String(r.impact ?? '').trim().toLowerCase()] ?? 'other',
      title,
      titleVi: translateEventTitle(title),
      forecast: str(r.forecast, 50),
      previous: str(r.previous, 50),
      actual: str(r.actual, 50),
    });
  }
  return out;
}
