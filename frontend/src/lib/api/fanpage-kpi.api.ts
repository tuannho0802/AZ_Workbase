import axiosInstance from './axios-instance';
import { rethrowWithParsedBlobError, triggerBrowserDownload } from './attendance-export.api';

/** Báo cáo KPI Fanpage - quyền fanpage_kpi.view / fanpage_kpi.manage. KPI đặt theo TỪNG PAGE (không theo người). */
export type KpiMode = 'all' | 'page';

export interface KpiThreshold {
  minClips: number;
  minViews: number;
}

export interface FanpageKpiConfig {
  mode: KpiMode;
  all: KpiThreshold;
  /** Ngày áp KPI (0 = CN ... 6 = T7). Ngày khác = Ngày nghỉ (không chấm KPI). Mặc định T2-T6. */
  workDays?: number[];
  /** fanpageId -> mức riêng; thiếu field = dùng mức chung. */
  perPage: Record<string, Partial<KpiThreshold>>;
  /** Cấu hình cũ theo người (chỉ đọc, Page chưa có mức riêng kế thừa từ đây). */
  legacyPerUser?: Record<string, Partial<KpiThreshold>>;
}

export interface FanpageKpiClip {
  /** 'post' = bài viết (ảnh/chữ/link, không có lượt xem, không tính KPI clip). Backend cũ không có -> coi là clip. */
  kind?: 'clip' | 'post';
  externalId: string;
  url: string | null;
  title: string | null;
  publishedAt: string;
  views: number;
  viewsText: string | null;
  /** Cảm xúc (reaction). */
  likes: number;
  comments: number;
  /** null = bot chưa đọc được số chia sẻ (thiếu số liệu, cần Quét bù). Backend cũ không có trường này. */
  shares?: number | null;
  missingEngagement?: boolean;
  meetsViews: boolean;
}

/** Thống kê 1 loại mục: reel/video (có lượt xem) hoặc bài viết (views luôn 0). */
export interface KpiKindTotals {
  count: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}
/** Reel / bài viết của 1 lần gửi: mới - được cập nhật số liệu - không đổi (Tổng kết tuần, bot v1.2.0). */
export interface KpiUpdateCounts {
  added: number;
  updated: number;
  unchanged: number;
}
export interface KpiUpdates {
  clips: KpiUpdateCounts;
  posts: KpiUpdateCounts;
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
  /** Số bài viết (ảnh/chữ/link) bot quét được - không tính vào clipCount / KPI. Backend cũ không có. */
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares?: number;
  followers: number | null;
  newFollowers: number | null;
  /** Clip / bài đăng (ngày đăng = ngày này, link reel) còn thiếu số tương tác -> cần "Quét bù số liệu". */
  missingClips?: number;
  missingPosts?: number;
  /** no_reels = Page mới chưa có reel nào; before_first_reel = ngày trước reel đầu tiên của Page. Không tính KPI ngày này. */
  notStarted?: 'no_reels' | 'before_first_reel' | null;
  /** Lý do KHÔNG chấm KPI ngày này (không tính vào "Page đạt KPI"). */
  exempt?: KpiExempt | null;
  /** Trạng thái vòng đời HIỆN TẠI của Page. */
  lifecycle?: PageLifecycleInfo | null;
  firstReelDate?: string;
  kpi: KpiThreshold & { custom: boolean };
  passed: boolean;
  qualifiedClips: number;
  reason: string;
  clips: FanpageKpiClip[];
  /** Thống kê TÁCH RIÊNG reel/video và bài viết. Backend cũ không có -> FE tự tính từ `clips`. */
  reels?: KpiKindTotals;
  posts?: KpiKindTotals;
}

export interface FanpageKpiReport {
  date: string;
  window: { start: string; end: string };
  isFinal: boolean;
  config: FanpageKpiConfig;
  summary: {
    pages: number;
    /** Page chưa có reel / ngày trước reel đầu tiên (không tính vào số Page). */
    notStartedPages?: number;
    exemptPages?: number;
    finalPages?: number;
    provisionalPages?: number;
    unscannedPages?: number;
    /** Ngày đang xem là ngày nghỉ (không chấm KPI). */
    dayOff?: boolean;
    scannedPages: number;
    passedPages: number;
    totalClips: number;
    /** Tổng số bài viết của ngày (backend mới). */
    totalPosts?: number;
    totalViews: number;
    totalShares?: number;
    /** Phát hiện thiếu số liệu tương tác (cảm xúc / bình luận / chia sẻ) của ngày. Backend cũ không có. */
    missing?: { clips: number; posts: number; pages: number };
    /** Tổng TÁCH RIÊNG reel/video và bài viết của ngày. Backend cũ không có. */
    reels?: KpiKindTotals;
    posts?: KpiKindTotals;
  };
  rows: FanpageKpiRow[];
}

// ===== Tổng kết tuần (bot v1.2.0) =====
export interface FanpageKpiWeeklyDay {
  date: string;
  scanned: boolean;
  isFinal: boolean;
  clips: number;
  posts: number;
  views: number;
}
export interface FanpageKpiWeeklyRow {
  fanpageId: number;
  pageName: string;
  url: string;
  ownerNames: string[];
  days: FanpageKpiWeeklyDay[];
  scannedDays: number;
  reels: KpiKindTotals;
  posts: KpiKindTotals;
  /** Lượt tổng kết gần nhất đã cập nhật gì cho Page (null = chưa có lượt tổng kết gửi số liệu Page này). */
  updates: KpiUpdates | null;
  scanError?: string;
  urlFixed?: { from: string; to: string; saved: boolean };
}
export interface FanpageKpiWeekly {
  weekStart: string;
  weekEnd: string;
  days: string[];
  currentKpiDate: string;
  run: { id: string; source: string; status: string; startedAt: string; finishedAt: string | null; message: string | null; pagesOk: number | null } | null;
  summary: {
    pages: number;
    fullPages: number;
    reels: KpiKindTotals;
    posts: KpiKindTotals;
    updates: KpiUpdates | null;
    updatedPages: number;
    errorPages: number;
  };
  rows: FanpageKpiWeeklyRow[];
}

export interface FanpageKpiDates {
  currentKpiDate: string;
  /** Ngày KPI có dữ liệu đầu tiên (null = chưa có ngày nào). Backend cũ không có -> lấy ngày cũ nhất trong `dates`. */
  firstDate?: string | null;
  dates: { date: string; isFinal: boolean }[];
}

export interface FanpageKpiSettingsPage {
  id: number;
  name: string;
  url: string;
  ownerName: string | null;
  /** Mức riêng đã lưu cho Page (null = chưa đặt). */
  custom: Partial<KpiThreshold> | null;
  /** Mức đang áp thực tế (kể cả kế thừa cấu hình cũ theo người). */
  effective: KpiThreshold & { custom: boolean };
}

export interface FanpageKpiSettings {
  config: FanpageKpiConfig;
  pages: FanpageKpiSettingsPage[];
}

export interface UpdateFanpageKpiSettingsPayload {
  mode: KpiMode;
  all: KpiThreshold;
  perPage: { fanpageId: number; minClips?: number; minViews?: number }[];
  workDays?: number[];
}

/** ok = vào được Facebook; logged_out = bị đăng xuất; checkpoint = Facebook bắt xác minh / captcha; missing = chưa có phiên. */
export type BotFbStatus = 'ok' | 'logged_out' | 'checkpoint' | 'error' | 'missing' | 'unknown';
export interface BotFacebookStatus {
  status: BotFbStatus;
  checkedAt?: string;
  detail?: string;
  account?: string;
  label?: string;
  backups?: number;
  healthyBackups?: number;
}
export interface KpiBackupTotals {
  clipCount: number;
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  followers: number | null;
}
export interface KpiBackup {
  id: number;
  fanpageId: number;
  pageName: string;
  /** replace = trước khi bot quét lại ghi đè; merge = trước khi quét bù; restore = trước khi khôi phục. */
  reason: 'replace' | 'merge' | 'restore' | string;
  runId: string | null;
  createdAt: string;
  backup: KpiBackupTotals;
  current: KpiBackupTotals | null;
}
export interface KpiBackupList {
  date: string;
  retentionDays: number;
  backups: KpiBackup[];
}

// ===== Bot quét Facebook (agent chạy trên máy văn phòng, gọi ra backend bằng heartbeat) =====
/** backfill = quét bù số liệu reel (lượt xem, cảm xúc, bình luận, chia sẻ) của 1 ngày KPI. */
/** newpages = kéo số liệu các ngày gần nhất cho Page mới thêm / còn thiếu ngày (bot v1.0.5+). */
/** weekly = Tổng kết tuần: quét lại T2-T7 của tuần (cập nhật, không ghi đè) - bot v1.2.0+. */
export type BotScanMode = 'catchup' | 'today' | 'date' | 'backfill' | 'newpages' | 'page' | 'weekly';
/** Lượt chạy: thêm `range` (quét lại khoảng ngày bấm ở giao diện bot) - bot v1.0.5+. */
export type BotRunMode = BotScanMode | 'range';
/** Page còn thiếu số liệu so với các Page khác (mốc = ngày đã chốt mới nhất có số liệu). */
export interface KpiPagesMissing {
  /** Ngày đã chốt mới nhất (cuối khung). */
  reference: string | null;
  /** Mốc = ngày đã chốt cũ nhất trong Workbase (đầu khung, tối đa 60 ngày). Backend cũ không có. */
  anchor?: string | null;
  days?: number;
  total: number;
  missing: { id: number; name: string; lastDate: string | null; haveDays?: number; missingDays?: number; firstMissing?: string | null; firstReelDate?: string;
    /** filling = bot đang / sẽ bù; stuck = bot báo lỗi Page này trong 24 giờ qua (kèm lý do). */
    status?: 'filling' | 'stuck';
    reason?: string;
    /** gap = thiếu thật; new_page = Page mới / reel đầu tiên mới hơn lịch sử chung (không cảnh báo). */
    category?: 'gap' | 'new_page';
    /** Ngày có clip đầu tiên trong Workbase khi mọi ngày thiếu đều trước ngày đó. */
    estimatedStart?: string;
    lastMissing?: string | null;
    missingDates?: string[];
  }[];
  counts?: { gaps: number; newPages: number; stuck: number; noReels: number };
  /** Page mới chưa có reel nào: không tính thiếu, bot không kéo bù (lượt tối kiểm tra lại). */
  noReels?: { id: number; name: string; since: string; checkedAt: string }[];
  /** Page nghi bị ẩn / đổi link (có clip gần đây mà bot không thấy video nào nhiều lượt). */
  suspectHidden?: { id: number; name: string; since: string; checkedAt: string }[];
}
export interface KpiAlertRecipients {
  userIds: number[];
  /** Chưa chỉ định ai -> những người này nhận (Admin gốc). */
  defaultUserIds: number[];
  users: { id: number; name: string; email: string | null; isRootAdmin: boolean }[];
}
export interface BotUserRef { id: number; name: string }
export interface BotScanRequest {
  id: string;
  mode: BotScanMode;
  date?: string;
  fanpageId?: number;
  /** mode page: xác minh cờ Nghi ngờ + quét đè (bot v1.1.0+). */
  verify?: boolean;
  /** v1.1.9: yêu cầu dành cho máy này. */
  agentId?: string;
  /** v1.2.1 (mode date): bổ sung / chỉ Page còn thiếu. */
  write?: BotScanWrite;
  requestedAt: string;
  requestedBy: BotUserRef | null;
}
/** Tuổi Page + cờ Nghi ngờ follower (spike = đột biến, young = Page quá mới mà follower cao). */
export interface FanpageFollowerWatch {
  fanpageId: number;
  pageCreatedDate: string | null;
  ageDays: number | null;
  flag: 'spike' | 'young' | null;
  from: number | null;
  to: number | null;
  flaggedAt: string | null;
  confirmedAt: string | null;
}
export interface FanpageKpiLastScans {
  pages: FanpageKpiLastScan[];
  lifecycles?: (PageLifecycleInfo & { fanpageId: number })[];
  followerWatch?: FanpageFollowerWatch[];
}
export interface BotRun {
  id: string;
  source: 'web' | 'schedule' | 'manual';
  mode: BotRunMode;
  date?: string;
  requestedBy?: BotUserRef | null;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'success' | 'failed';
  dates?: string[];
  pagesOk?: number;
  pagesFailed?: string[];
  message?: string;
  /** v1.1.9: máy (VPS) chạy lượt này - thiếu = bot cũ / 1 máy. */
  agentId?: string;
}

/** v1.2.1 - cách xử lý số liệu đang có khi quét lại 1 ngày. */
export type BotScanWrite = 'replace' | 'merge' | 'missing';
export interface BotScanPreview {
  date: string;
  isCurrent: boolean;
  total: number;
  /** Số Page đã có số liệu CHỐT / mới tạm tính / chưa có gì của ngày này. */
  final: number;
  provisional: number;
  missing: number;
  missingPages: string[];
  /** Page chưa chốt (chưa có hoặc mới tạm tính) - phạm vi "Chỉ quét Page còn thiếu". */
  notFinal: number;
  notFinalPages: string[];
  lastScannedAt: string | null;
}

/** v1.1.9 - 1 máy (VPS) chạy bot. */
export interface BotAgent {
  id: string;
  /** Tên tự đặt (vd "A4") - null = chưa đặt (hiện tên máy Windows). */
  name: string | null;
  host: string | null;
  version: string | null;
  online: boolean;
  status: 'offline' | 'idle' | 'running' | 'stopped';
  /** Còn được tính khi chia Page (liên lạc trong 30 phút, chưa tắt). */
  active: boolean;
  lastSeenAt: string;
  message: string | null;
  progress: { done: number; total: number } | null;
  tabs: number | null;
  ignoreRam: boolean;
  /** Bot cũ (< v1.1.9) không gửi mã máy - quét tất cả Page. */
  legacy: boolean;
  /** v1.2.1: trạng thái phiên Facebook của máy (hỏng -> Page dồn sang máy khác). */
  fbStatus?: string | null;
  /** Số Page máy này đang phụ trách. */
  pageCount: number;
  /** Trong đó số Page gán tay. */
  manualCount: number;
}
export interface BotFleet {
  /** auto = các máy tự chia đều; manual = có Page gán tay. */
  mode: 'auto' | 'manual';
  /** true = đang chia Page cho từ 2 máy trở lên. */
  split: boolean;
  agents: BotAgent[];
  /** Page -> máy đang phụ trách (chỉ khi chia). */
  assignments: Record<string, string>;
  /** Page gán tay -> máy. */
  manual: Record<string, string>;
  /** Chỉ có ở GET /bot/agents: danh sách Page để gán. */
  pages?: { id: number; name: string }[];
}
export interface FanpageKpiBotStatus {
  online: boolean;
  /** stopped = bot đã TẮT bằng nút nguồn trên máy bot (không tự chạy lại). */
  status: 'offline' | 'idle' | 'running' | 'stopped';
  heartbeat: {
    at: string;
    status: 'idle' | 'running' | 'stopped';
    host?: string;
    version?: string;
    message?: string;
    pollSeconds?: number;
    nextScheduledAt?: string;
    /** Trạng thái tài khoản Facebook của bot (bot v1.0.3+), từ lần kiểm tra thật gần nhất. */
    facebook?: BotFacebookStatus;
    /** Số Page bot đang biết (đồng bộ từ web qua heartbeat, bot v1.0.5+). */
    pageCount?: number;
    /** Lịch 2 lượt chính của bot (v1.0.6): sáng chốt hôm qua, tối tạm tính hôm nay. */
    schedule?: { enabled: boolean; morning?: string; evening?: string; weekly?: string; weeklyDay?: number };
    /** Bot v1.0.7+: mã lượt đang chạy (null = rảnh) -> web phát hiện lượt treo ngay. */
    runTracking?: boolean;
    activeRunId?: string | null;
    /** Bot v1.0.7+: tiến độ lượt đang chạy. */
    progress?: { done: number; total: number };
    /** v1.1.9: mã + tên máy. */
    agentId?: string;
    name?: string | null;
  } | null;
  request: BotScanRequest | null;
  /** v1.1.9: yêu cầu đang chờ (nhiều máy: mỗi máy 1 yêu cầu). */
  requests?: BotScanRequest[];
  /** v1.1.9: các máy (VPS) + cách chia Page. Backend cũ / chưa migrate: không có. */
  fleet?: BotFleet;
  runs: BotRun[];
  serverTime: string;
  /** Số Page Facebook bot cần quét trên web. */
  pagesTotal?: number;
}

/** Lần bot quét gần nhất của 1 Page (trang Fanpage, chỉ người có fanpage_kpi.view). */
export type KpiExempt = 'day_off' | 'no_reels' | 'suspect_hidden' | 'before_first_reel' | 'starting';
export type PageLifecycle = 'no_reels' | 'suspect_hidden' | 'starting' | 'active' | 'silent';
export interface PageLifecycleInfo {
  status: PageLifecycle;
  since?: string;
  /** Nên đổi Tình trạng Page sang "Ngưng hoạt động". */
  suggestInactive?: boolean;
}
export interface FanpageKpiLastScan {
  fanpageId: number;
  reportDate: string;
  scannedAt: string;
  isFinal: boolean;
  clipCount: number;
  totalViews: number;
  followers: number | null;
}

// ===== Chi tiết 1 lượt quét (nút "Chi tiết" ở Lịch sử chạy) =====
export interface RunPageSnapshot {
  clipCount: number;
  /** Số bài viết (không tính reel / KPI). Backend / lượt quét cũ không có. */
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares?: number;
  followers: number | null;
}
export interface RunIngestPage {
  fanpageId: number;
  pageName: string;
  before: RunPageSnapshot | null;
  after: RunPageSnapshot;
  newFollowers: number | null;
  clipsAdded: number;
  clipsRemoved: number;
  /** Bài viết mới / không còn thấy so với lần quét trước. Backend cũ không có. */
  postsAdded?: number;
  postsRemoved?: number;
  skippedOutsideWindow: number;
  sync: { postsCreated: number; postsUpdated: number; postsSkipped: number; postsFilled?: number; followers: 'saved' | 'skipped_manual' | 'held' | 'none' };
  /** true = bot gửi 0 clip đè lên ngày đang có clip -> server GIỮ NGUYÊN số liệu cũ. */
  keptExisting?: boolean;
  /** Reel / bài viết gửi lên lần này: mới - cập nhật - không đổi (backend mới). */
  updates?: KpiUpdates;
  /** Gửi chế độ cập nhật (quét bù / tổng kết tuần): không xoá mục khác. */
  merged?: boolean;
}
export interface RunIngest {
  date: string;
  isFinal: boolean;
  at: string;
  pages: RunIngestPage[];
}
export interface RunBotPage {
  fanpageId: number;
  name: string;
  ok: boolean;
  error?: string;
  clipsFound?: number;
  followers?: number | null;
  durationMs?: number;
  perDate?: { date: string; clips: number; views: number }[];
  /** Chẩn đoán của bot: thấy bao nhiêu video ở tab Reels/Video, bao nhiêu trong / ngoài khung giờ... */
  diag?: string;
  /** Page mới chưa có reel / video nào (bot v1.0.7). */
  noReels?: boolean;
  /** Ngày KPI reel đầu tiên của Page (bot v1.0.7). */
  firstReelDate?: string;
  /** Bot v1.2.0: link Page là link CHIA SẺ -> bot mở ra link thật (`saved` = đã sửa trong module Fanpage). */
  urlFixed?: { from: string; to: string; saved: boolean };
  /** Bot v1.2.0 (Tổng kết tuần): reel / bài viết mới - cập nhật - không đổi. */
  updates?: KpiUpdates;
}
export interface BotRunDetail {
  run: BotRun | null;
  details: { ingests: RunIngest[]; botPages: RunBotPage[] | null; logs: { at: string; msg: string }[] } | null;
}

// ===== Thống kê tăng trưởng =====
export interface TrendDay {
  date: string;
  scanned: boolean;
  isFinal: boolean;
  clipCount: number;
  /** Số bài viết (không tính reel / KPI). Backend cũ không có. */
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  followers: number | null;
  newFollowers: number | null;
  passed: boolean | null;
  /** Ngày nghỉ: không chấm KPI. */
  dayOff?: boolean;
}
export interface TrendPage {
  fanpageId: number;
  pageName: string;
  url: string;
  ownerNames: string[];
  kpi: KpiThreshold & { custom: boolean };
  days: TrendDay[];
  summary: {
    scannedDays: number;
    passedDays: number;
    /** Số ngày đã quét có chấm KPI (bỏ ngày nghỉ). Backend cũ không có. */
    kpiDays?: number;
    totalClips: number;
    /** Tổng bài viết trong kỳ (không tính reel / KPI). Backend cũ không có. */
    totalPosts?: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    avgViewsPerClip: number | null;
    avgClipsPerDay: number | null;
    followersStart: number | null;
    followersEnd: number | null;
    followersGrowth: number | null;
    followersGrowthPct: number | null;
  };
}
export interface TrendTotalDay {
  date: string;
  scannedPages: number;
  passedPages: number;
  clipCount: number;
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  followers: number | null;
  newFollowers: number | null;
}
export interface TrendPageQuality {
  /** Lượt xem trung vị mỗi clip. */
  medianViews: number | null;
  /** (cảm xúc + bình luận + chia sẻ) / lượt xem, %. */
  engagementRate: number | null;
  /** Lượt xem TB/clip 7 ngày cuối so với trước đó trong kỳ, % (kỳ < 14 ngày = null). */
  viewChangePct: number | null;
  viewDrop: boolean;
  followerDrop: boolean;
}
export interface TrendGroupRow {
  id: number;
  name: string;
  pages: number;
  kpiDays: number;
  passedDays: number;
  passRate: number | null;
  /** Chênh lệch điểm % tỷ lệ đạt so với kỳ trước. */
  passRateDiff: number | null;
  clips: number;
  views: number;
  viewsDiffPct: number | null;
  medianViews: number | null;
}
export interface TrendTopClip {
  fanpageId: number;
  pageName: string;
  date: string;
  externalId: string;
  url: string;
  title: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number | null;
}
export interface FanpageKpiTrend {
  from: string;
  to: string;
  currentKpiDate: string;
  dates: string[];
  pages: TrendPage[];
  totals: TrendTotalDay[];
  /** Thống kê nâng cao (backend cũ không có). */
  insights?: {
    pages: Record<string, TrendPageQuality>;
    owners: TrendGroupRow[];
    teams: TrendGroupRow[];
    topClips: TrendTopClip[];
    previous: { from: string; to: string };
  };
}

// ===== Lịch sử lượt quét (phân trang) + dọn log =====
export interface RunLogSettings {
  /** Cron tự xoá log cũ (mặc định TẮT). */
  cleanupEnabled: boolean;
  /** Giữ lịch sử bao nhiêu ngày gần nhất (mặc định 30). */
  keepDays: number;
}
export interface BotRunsPage {
  items: Array<BotRun & { hasDetails: boolean }>;
  total: number;
  page: number;
  limit: number;
  settings: RunLogSettings;
}

export const fanpageKpiApi = {
  getReport: async (date?: string): Promise<FanpageKpiReport> => {
    const response = await axiosInstance.get<FanpageKpiReport>('/fanpage-kpi/report', { params: date ? { date } : undefined });
    return response.data;
  },
  /** Tổng kết tuần (T2-T7 của tuần chứa `date`, mặc định tuần hiện tại). */
  getWeekly: async (date?: string): Promise<FanpageKpiWeekly> => {
    const response = await axiosInstance.get<FanpageKpiWeekly>('/fanpage-kpi/weekly', { params: date ? { date } : undefined });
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
  /** Xuất Excel báo cáo KPI [from, to] (tối đa 31 ngày) - tải file về máy. */
  exportReport: async (from: string, to: string): Promise<string> => {
    const filename = `BaoCaoKpiFanpage_${from}_${to}.xlsx`;
    try {
      const res = await axiosInstance.get('/fanpage-kpi/report/export', { params: { from, to }, responseType: 'blob' });
      triggerBrowserDownload(res.data, filename);
      return filename;
    } catch (error) {
      return rethrowWithParsedBlobError(error);
    }
  },
  /** Tên + link Facebook của mọi Page (để tên Page bấm mở đúng Page). */
  getPageLinks: async (): Promise<{ pages: { id: number; name: string; url: string }[] }> => {
    const response = await axiosInstance.get<{ pages: { id: number; name: string; url: string }[] }>('/fanpage-kpi/pages/links');
    return response.data;
  },
  getPagesMissing: async (): Promise<KpiPagesMissing> => {
    const response = await axiosInstance.get<KpiPagesMissing>('/fanpage-kpi/pages/missing-data');
    return response.data;
  },
  getBackups: async (date: string): Promise<KpiBackupList> => {
    const response = await axiosInstance.get<KpiBackupList>('/fanpage-kpi/backups', { params: { date } });
    return response.data;
  },
  restoreBackup: async (id: number): Promise<{ restored: boolean; fanpageId: number; date: string; clipCount: number; postCount?: number; totalViews: number }> => {
    const response = await axiosInstance.post(`/fanpage-kpi/backups/${id}/restore`);
    return response.data;
  },
  getLastScans: async (): Promise<FanpageKpiLastScans> => {
    const response = await axiosInstance.get<FanpageKpiLastScans>('/fanpage-kpi/pages/last-scans');
    return response.data;
  },
  dismissFollowerFlag: async (fanpageId: number): Promise<void> => {
    await axiosInstance.post(`/fanpage-kpi/pages/${fanpageId}/dismiss-flag`);
  },
  getBotStatus: async (): Promise<FanpageKpiBotStatus> => {
    const response = await axiosInstance.get<FanpageKpiBotStatus>('/fanpage-kpi/bot');
    return response.data;
  },
  /** `verify` (chỉ mode page, bot v1.1.0+): quét lại + xác minh follower, ghi đè số liệu đúng, gỡ cờ Nghi ngờ. */
  /** v1.2.1: trước khi "Quét lại ngày" - ngày đó đã có số liệu của bao nhiêu Page. */
  getBotScanPreview: async (date: string): Promise<BotScanPreview> => {
    const response = await axiosInstance.get<BotScanPreview>('/fanpage-kpi/bot/scan-preview', { params: { date } });
    return response.data;
  },
  /** `write` (chỉ mode date, bot v1.2.1+): replace = ghi đè | merge = bổ sung | missing = chỉ Page chưa chốt. */
  requestBotScan: async (payload: { mode: BotScanMode; date?: string; fanpageId?: number; verify?: boolean; write?: BotScanWrite }): Promise<{ request: BotScanRequest }> => {
    const response = await axiosInstance.post<{ request: BotScanRequest }>('/fanpage-kpi/bot/scan', payload);
    return response.data;
  },
  /** v1.1.9 - nhiều máy (VPS). */
  getBotAgents: async (): Promise<BotFleet> => {
    const response = await axiosInstance.get<BotFleet>('/fanpage-kpi/bot/agents');
    return response.data;
  },
  renameBotAgent: async (agentId: string, name: string | null): Promise<{ id: string; name: string | null }> => {
    const response = await axiosInstance.patch<{ id: string; name: string | null }>(`/fanpage-kpi/bot/agents/${encodeURIComponent(agentId)}`, { name });
    return response.data;
  },
  forgetBotAgent: async (agentId: string): Promise<void> => {
    await axiosInstance.delete(`/fanpage-kpi/bot/agents/${encodeURIComponent(agentId)}`);
  },
  assignBotPages: async (items: { fanpageId: number; agentId: string | null }[]): Promise<BotFleet> => {
    const response = await axiosInstance.post<BotFleet>('/fanpage-kpi/bot/agents/assign', { items });
    return response.data;
  },
  rebalanceBotPages: async (mode: 'even' | 'auto'): Promise<BotFleet> => {
    const response = await axiosInstance.post<BotFleet>('/fanpage-kpi/bot/agents/rebalance', { mode });
    return response.data;
  },
  getBotRunDetail: async (id: string): Promise<BotRunDetail> => {
    const response = await axiosInstance.get<BotRunDetail>(`/fanpage-kpi/bot/runs/${encodeURIComponent(id)}`);
    return response.data;
  },
  getTrend: async (params: { from?: string; to?: string; fanpageId?: number }): Promise<FanpageKpiTrend> => {
    const response = await axiosInstance.get<FanpageKpiTrend>('/fanpage-kpi/trend', { params });
    return response.data;
  },
  getBotRuns: async (params: { page?: number; limit?: number }): Promise<BotRunsPage> => {
    const response = await axiosInstance.get<BotRunsPage>('/fanpage-kpi/bot/runs', { params });
    return response.data;
  },
  deleteBotRun: async (id: string): Promise<{ deleted: number }> => {
    const response = await axiosInstance.delete<{ deleted: number }>(`/fanpage-kpi/bot/runs/${encodeURIComponent(id)}`);
    return response.data;
  },
  deleteBotRuns: async (params: { olderThanDays: number } | { all: true }): Promise<{ deleted: number }> => {
    const response = await axiosInstance.delete<{ deleted: number }>('/fanpage-kpi/bot/runs', {
      params: 'all' in params ? { all: 'true' } : params,
    });
    return response.data;
  },
  /** Người nhận thông báo bot (chỉ định). Trống = chỉ Admin gốc. Quyền fanpage_kpi.manage. */
  getAlertRecipients: async (): Promise<KpiAlertRecipients> => {
    const response = await axiosInstance.get<KpiAlertRecipients>('/fanpage-kpi/bot/alert-recipients');
    return response.data;
  },
  updateAlertRecipients: async (userIds: number[]): Promise<KpiAlertRecipients> => {
    const response = await axiosInstance.put<KpiAlertRecipients>('/fanpage-kpi/bot/alert-recipients', { userIds });
    return response.data;
  },
  getRunLogSettings: async (): Promise<RunLogSettings> => {
    const response = await axiosInstance.get<RunLogSettings>('/fanpage-kpi/bot/run-log-settings');
    return response.data;
  },
  updateRunLogSettings: async (payload: Partial<RunLogSettings>): Promise<RunLogSettings> => {
    const response = await axiosInstance.put<RunLogSettings>('/fanpage-kpi/bot/run-log-settings', payload);
    return response.data;
  },
  cancelBotScan: async (): Promise<{ cancelled: boolean }> => {
    const response = await axiosInstance.delete<{ cancelled: boolean }>('/fanpage-kpi/bot/scan');
    return response.data;
  },
};
