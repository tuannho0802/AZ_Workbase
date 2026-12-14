import axiosInstance from './axios-instance';

export interface MarketNewsItem {
  id: number;
  title: string;
  link: string;
  imageUrl: string | null;
  author: string | null;
  categories: string[];
  publishedAt: string;
}

export interface MarketNewsPage {
  items: MarketNewsItem[];
  total: number;
  page: number;
  limit: number;
  categories: Array<{ code: string; label: string }>;
  /** Server vừa khởi động đồng bộ nền (dữ liệu cũ hơn 3 tiếng). */
  refreshing?: boolean;
}

export type EventImpact = 'high' | 'medium' | 'low' | 'holiday' | 'other';

export interface EconomicEvent {
  id: number;
  eventAt: string;
  allDay: boolean;
  currency: string;
  currencyLabel: string;
  impact: EventImpact;
  title: string;
  titleVi: string | null;
  forecast: string | null;
  previous: string | null;
  actual: string | null;
}

export interface EconomicCalendar {
  from: string;
  to: string;
  events: EconomicEvent[];
}

export interface SyncRunInfo {
  status: 'running' | 'success' | 'partial' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  affected: number;
  message: string | null;
}

export interface MarketSyncStatus {
  news: { last: SyncRunInfo | null; lastSuccess: SyncRunInfo | null };
  calendar: { last: SyncRunInfo | null; lastSuccess: SyncRunInfo | null };
}

interface TargetResult {
  status: 'success' | 'partial' | 'failed';
  affected: number;
  errors: string[];
}

export interface MarketSyncResult {
  skipped?: 'RUNNING';
  news?: TargetResult;
  calendar?: TargetResult;
}

export const marketNewsApi = {
  list: async (params: { page?: number; limit?: number; category?: string; search?: string }): Promise<MarketNewsPage> =>
    (await axiosInstance.get<MarketNewsPage>('/market-news', { params })).data,

  calendar: async (params: { from?: string; to?: string; impacts?: string; currencies?: string }): Promise<EconomicCalendar> =>
    (await axiosInstance.get<EconomicCalendar>('/market-news/calendar', { params })).data,

  status: async (): Promise<MarketSyncStatus> => (await axiosInstance.get<MarketSyncStatus>('/market-news/status')).data,

  sync: async (): Promise<MarketSyncResult> => (await axiosInstance.post<MarketSyncResult>('/market-news/sync')).data,
};
