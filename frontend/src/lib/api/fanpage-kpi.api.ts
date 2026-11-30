import axiosInstance from './axios-instance';

/** Báo cáo KPI Fanpage - CHỈ Admin (BE chặn bằng AdminRoleGuard). */
export type KpiMode = 'all' | 'person';

export interface KpiThreshold {
  minClips: number;
  minViews: number;
}

export interface FanpageKpiConfig {
  mode: KpiMode;
  all: KpiThreshold;
  /** userId -> mức riêng; thiếu field = dùng mức chung. */
  perUser: Record<string, Partial<KpiThreshold>>;
}

export interface FanpageKpiClip {
  externalId: string;
  url: string | null;
  title: string | null;
  publishedAt: string;
  views: number;
  viewsText: string | null;
  likes: number;
  comments: number;
  meetsViews: boolean;
}

export interface FanpageKpiRow {
  fanpageId: number;
  pageName: string;
  url: string;
  ownerId: number | null;
  ownerNames: string[];
  scanned: boolean;
  isFinal: boolean;
  scannedAt: string | null;
  clipCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  followers: number | null;
  newFollowers: number | null;
  kpi: KpiThreshold & { custom: boolean };
  passed: boolean;
  qualifiedClips: number;
  reason: string;
  clips: FanpageKpiClip[];
}

export interface FanpageKpiReport {
  date: string;
  window: { start: string; end: string };
  isFinal: boolean;
  config: FanpageKpiConfig;
  summary: { pages: number; scannedPages: number; passedPages: number; totalClips: number; totalViews: number };
  rows: FanpageKpiRow[];
}

export interface FanpageKpiDates {
  currentKpiDate: string;
  dates: { date: string; isFinal: boolean }[];
}

export interface FanpageKpiSettings {
  config: FanpageKpiConfig;
  owners: { id: number; name: string }[];
}

export interface UpdateFanpageKpiSettingsPayload {
  mode: KpiMode;
  all: KpiThreshold;
  perUser: { userId: number; minClips?: number; minViews?: number }[];
}

// ===== Bot quét Facebook (agent chạy trên máy văn phòng, gọi ra backend bằng heartbeat) =====
export type BotScanMode = 'catchup' | 'today' | 'date';
export interface BotUserRef { id: number; name: string }
export interface BotScanRequest {
  id: string;
  mode: BotScanMode;
  date?: string;
  requestedAt: string;
  requestedBy: BotUserRef | null;
}
export interface BotRun {
  id: string;
  source: 'web' | 'schedule' | 'manual';
  mode: BotScanMode;
  date?: string;
  requestedBy?: BotUserRef | null;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'success' | 'failed';
  dates?: string[];
  pagesOk?: number;
  pagesFailed?: string[];
  message?: string;
}
export interface FanpageKpiBotStatus {
  online: boolean;
  status: 'offline' | 'idle' | 'running';
  heartbeat: {
    at: string;
    status: 'idle' | 'running';
    host?: string;
    version?: string;
    message?: string;
    pollSeconds?: number;
    nextScheduledAt?: string;
  } | null;
  request: BotScanRequest | null;
  runs: BotRun[];
  serverTime: string;
}

/** Lần bot quét gần nhất của 1 Page (trang Fanpage, chỉ người có fanpage_kpi.view). */
export interface FanpageKpiLastScan {
  fanpageId: number;
  reportDate: string;
  scannedAt: string;
  isFinal: boolean;
  clipCount: number;
  totalViews: number;
  followers: number | null;
}

export const fanpageKpiApi = {
  getReport: async (date?: string): Promise<FanpageKpiReport> => {
    const response = await axiosInstance.get<FanpageKpiReport>('/fanpage-kpi/report', { params: date ? { date } : undefined });
    return response.data;
  },
  getDates: async (): Promise<FanpageKpiDates> => {
    const response = await axiosInstance.get<FanpageKpiDates>('/fanpage-kpi/dates');
    return response.data;
  },
  getSettings: async (): Promise<FanpageKpiSettings> => {
    const response = await axiosInstance.get<FanpageKpiSettings>('/fanpage-kpi/settings');
    return response.data;
  },
  updateSettings: async (payload: UpdateFanpageKpiSettingsPayload): Promise<FanpageKpiSettings> => {
    const response = await axiosInstance.put<FanpageKpiSettings>('/fanpage-kpi/settings', payload);
    return response.data;
  },
  getLastScans: async (): Promise<{ pages: FanpageKpiLastScan[] }> => {
    const response = await axiosInstance.get<{ pages: FanpageKpiLastScan[] }>('/fanpage-kpi/pages/last-scans');
    return response.data;
  },
  getBotStatus: async (): Promise<FanpageKpiBotStatus> => {
    const response = await axiosInstance.get<FanpageKpiBotStatus>('/fanpage-kpi/bot');
    return response.data;
  },
  requestBotScan: async (payload: { mode: BotScanMode; date?: string }): Promise<{ request: BotScanRequest }> => {
    const response = await axiosInstance.post<{ request: BotScanRequest }>('/fanpage-kpi/bot/scan', payload);
    return response.data;
  },
  cancelBotScan: async (): Promise<{ cancelled: boolean }> => {
    const response = await axiosInstance.delete<{ cancelled: boolean }>('/fanpage-kpi/bot/scan');
    return response.data;
  },
};
