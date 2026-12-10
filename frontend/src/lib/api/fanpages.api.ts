import axiosInstance from './axios-instance';

export interface FanpagePlatform {
    id: number;
    name: string;
    color: string;
    isActive: boolean;
    sortOrder: number;
    /** Domain phân tách bằng dấu phẩy ("facebook.com,fb.com") - dùng tự nhận nền tảng khi dán link. */
    urlDomains?: string | null;
    /** Số Page đang dùng nền tảng này (chỉ có ở GET /fanpage-platforms). */
    fanpageCount?: number;
}

/** 5 trạng thái nhịp đăng - DO BE TÍNH (FE chỉ hiển thị, không tự tính lại). */
export type FanpageCadenceState = 'paused' | 'new' | 'silent' | 'at_risk' | 'ok';

export interface FanpageCadence {
    state: FanpageCadenceState;
    daysSinceLastPost: number | null;
    weekCount: number;
    target: number | null;
    /** Số ngày liên tiếp có bài (BE chặn trần 30). */
    streak: number;
    postedToday: boolean;
    /** Có bài hôm qua (bot đã chốt). Backend cũ không có. */
    postedYesterday?: boolean;
}

export interface FanpageHealthBrief {
    id: number;
    name: string;
    color: string;
    isBlocking?: boolean;
}

/** Danh mục "Tình trạng Page" (động, chỉ khoá - không xoá). */
export interface FanpageHealthStatus {
    id: number;
    name: string;
    color: string;
    isBlocking: boolean;
    isDefault: boolean;
    isLocked: boolean;
    sortOrder: number;
}

export interface FanpageUserBrief {
    id: number;
    name: string;
    employeeCode?: string;
    departmentId?: number | null;
}

/** Quyền của người xem trên TỪNG Page (BE tính sẵn) - FE ẩn nút theo đây, không tự đoán theo role. */
export interface FanpageFlags {
    canEdit: boolean;
    canDelete: boolean;
    canManageNotes: boolean;
    canDeleteNotes: boolean;
    /** Chỉ còn nghĩa "đặt mục tiêu follower theo tháng". Số liệu + bài đăng CHỈ XEM với mọi người (bot quét cập nhật). */
    canManageMetrics?: boolean;
    canExport?: boolean;
}

export const METRIC_KEYS = ['followers', 'views'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** Follower nhập tay mới nhất + chênh lệch so với lần nhập trước (kèm số ngày cách nhau). */
export interface LatestMetric {
    date: string;
    followers: number;
    delta: number | null;
    deltaDays: number | null;
}

// ── Team nhân sự (Team A, B, C...) ──
export interface FanpageTeamChip {
    id: number;
    name: string;
    color: string;
}

export interface FanpageTeam extends FanpageTeamChip {
    sortOrder: number;
    members: Array<{ id: number; name: string; employeeCode: string | null }>;
    /** Số Page (chưa lưu trữ) có người phụ trách chính thuộc team. */
    pageCount: number;
}

export interface FanpageTeamUserOption {
    id: number;
    name: string;
    employeeCode: string | null;
    /** Team hiện tại (null = chưa vào team). */
    teamId: number | null;
    /** Số Page (chưa lưu trữ) đang là người phụ trách CHÍNH. */
    pageCount?: number;
    /** false = thành viên cũ không còn phụ trách chính Page nào (chỉ để hiển thị, không chọn mới được). */
    ownsPage?: boolean;
}

export interface FanpageTeamPayload {
    name?: string;
    color?: string;
    sortOrder?: number;
    /** Ít nhất 1 người; người đang ở team khác sẽ được chuyển sang. */
    memberIds?: number[];
}

/** 1 dòng so sánh team (`GET /fanpages/stats/teams`). teamId = 0 là nhóm "Chưa có team". */
export interface TeamCompareRow {
    teamId: number;
    name: string;
    color: string;
    members: number;
    pages: number;
    followers: number;
    gain: number;
    gainPct: number | null;
    pagesWithGain: number;
    posts: number;
    postsPrev: number;
    postsChangePct: number | null;
    postsPerPage: number | null;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    viewsPerPost: number | null;
    series: number[];
    rank: number;
}

export interface TeamsStatsResponse {
    from: string;
    to: string;
    prevFrom: string;
    prevTo: string;
    groupBy: 'week' | 'month';
    buckets: string[];
    teams: TeamCompareRow[];
}

export interface Fanpage {
    id: number;
    platformId: number;
    platform: FanpagePlatform;
    name: string;
    url: string;
    /** Người phụ trách CHÍNH (tương thích ngược). */
    ownerId: number | null;
    owner: FanpageUserBrief | null;
    /** TẤT CẢ người phụ trách (gồm cả người chính). */
    owners: FanpageUserBrief[];
    createdBy?: { id: number; name: string } | null;
    createdAt: string;
    updatedAt: string;
    /** Tổng bài (kể cả bài chưa có ngày). */
    postCount?: number;
    noteCount?: number;
    /** Ngày đăng gần nhất (YYYY-MM-DD). */
    lastPostDate?: string | null;
    /** Bài trong 30 ngày gần nhất / trong tuần Thứ Hai-CN hiện tại. */
    posts30d?: number;
    weekCount?: number;
    /** isTracked = đang theo dõi + chưa lưu trữ + tình trạng không "ngưng hoạt động". */
    isTracked?: boolean;
    /** Không còn người phụ trách đang hoạt động. */
    isOrphan?: boolean;
    cadence?: FanpageCadence;
    /** null = chưa có số liệu follower nào. */
    latestMetrics?: LatestMetric | null;
    /** UTM đang gắn (GĐ5) - BE đã che tên UTM hạn chế người xem không được dùng. */
    utms?: FanpageUtmChip[];
    /** Team của người phụ trách CHÍNH (null = chưa vào team). Backend cũ không có. */
    team?: FanpageTeamChip | null;
    health?: FanpageHealthBrief | null;
    healthStatusId?: number | null;
    healthNote?: string | null;
    targetPostsPerWeek?: number | null;
    archivedAt?: string | null;
    flags: FanpageFlags;
}

/** `GET /fanpages/overview` - cùng scope/nguồn nhịp đăng với danh sách. */
export interface FanpageOverview {
    totalPages: number;
    trackedPages: number;
    pausedPages: number;
    newPages: number;
    okPages: number;
    atRiskPages: number;
    silentPages: number;
    postedTodayPages: number;
    /** Page đã có bài HÔM QUA (bot đã chốt). Backend cũ không có. */
    postedYesterdayPages?: number;
    orphanPages: number;
    archivedPages: number;
    postsThisWeek: number;
    posts30d: number;
    /** Follower tăng/giảm 30 ngày (nhập tay); null = chưa Page nào đủ ≥ 2 mốc. */
    followerGain30d: number | null;
    pagesWithoutMetrics: number;
}

/** 1 dòng của tab "Hôm nay". */
export interface FanpageTodayItem {
    id: number;
    name: string;
    url: string;
    platform: { id: number; name: string; color: string; isActive: boolean };
    ownerId: number | null;
    owners: Array<{ id: number; name: string }>;
    health: FanpageHealthBrief | null;
    lastPostDate: string | null;
    posts30d: number;
    cadence: FanpageCadence;
    isTracked: boolean;
}

export interface FanpageTodayResponse {
    /** Hôm nay theo giờ VN (YYYY-MM-DD). */
    today: string;
    /** Hôm qua theo giờ VN (YYYY-MM-DD). */
    yesterday: string;
    /** Lần bot quét Facebook gần nhất (ISO), null = chưa có. */
    lastBotScanAt: string | null;
    daysLeftInWeek: number;
    needAction: FanpageTodayItem[];
    /** Page đã có bài HÔM QUA (bot đã chốt ngày hôm qua). */
    postedYesterday: FanpageTodayItem[];
    ok: FanpageTodayItem[];
    counts: { needAction: number; postedYesterday: number; ok: number };
}

export type FanpageHistoryType = 'created' | 'owners' | 'health' | 'tracking' | 'archive';

export interface FanpageHistoryEvent {
    id: string;
    type: FanpageHistoryType;
    at: string;
    actor: { id: number; name: string } | null;
    before: unknown;
    after: unknown;
}

/** 1 dòng "Nhật ký cập nhật" của Page: thao tác tay hoặc bot đồng bộ từ Báo cáo KPI Fanpage. */
export interface FanpageActivityItem {
    id: number;
    source: 'manual' | 'bot';
    action: string;
    summary: string;
    data: Record<string, unknown> | null;
    actor: { id: number; name: string } | null;
    createdAt: string;
}
export interface FanpageActivityPage {
    items: FanpageActivityItem[];
    /** Truyền vào `before` để tải trang kế; null = hết. */
    nextBefore: number | null;
}

export interface FanpageListResponse {
    data: Fanpage[];
    capabilities: { canCreate: boolean; canAssignOwner: boolean };
}

export interface FanpageFilters {
    platformId?: number;
    ownerId?: number;
    search?: string;
    healthStatusId?: number;
    /** Chỉ Page đang gắn UTM này (GĐ5). */
    utmId?: number;
    /** Team của người phụ trách chính (0 = Page chưa có team). */
    teamId?: number;
    cadence?: FanpageCadenceState;
    /** Mặc định BE = 'false' (ẩn Page đã lưu trữ). */
    archived?: 'false' | 'true' | 'all';
    orphan?: 'true';
}

export interface FanpageUserRef {
    id: number;
    name: string;
}

export interface FanpagePost {
    id: number;
    fanpageId: number;
    title: string | null;
    url: string;
    /** YYYY-MM-DD */
    postedDate: string | null;
    note: string | null;
    views: number | null;
    /** Cảm xúc / bình luận / chia sẻ do bot quét reel (chỉ đọc). null = chưa quét. Backend cũ không có. */
    likes?: number | null;
    comments?: number | null;
    shares?: number | null;
    /** 'bot' = do bot quét Facebook (Báo cáo KPI Fanpage) tạo; người dùng sửa tay thì thành 'manual'. Thiếu = 'manual' (BE cũ). */
    source?: 'manual' | 'bot';
    externalId?: string | null;
    /**
     * 'post' = BÀI VIẾT bot quét (ảnh / chữ / link, nguồn fanpage_kpi_clips): id ÂM, không có lượt xem (cảm xúc / bình luận /
     * chia sẻ lấy đúng số bên Báo cáo KPI), không sửa được ghi chú. Thiếu = reel.
     */
    kind?: 'post';
    /** Bài viết: ngày KPI (9:00 -> 9:00) chứa bài trong Báo cáo KPI Fanpage - để mở đúng ngày. BE cũ không có. */
    kpiDate?: string | null;
    createdBy: FanpageUserRef | null;
    updatedBy: FanpageUserRef | null;
    createdAt: string;
    updatedAt: string;
}

export interface FanpageNote {
    id: number;
    fanpageId: number;
    note: string;
    editCount: number;
    /** GĐ5b: khách do ghi chú này sinh ra (null = ghi chú thường). */
    leadCustomerId?: number | null;
    createdBy: FanpageUserRef | null;
    updatedBy: FanpageUserRef | null;
    createdAt: string;
    updatedAt: string;
}

/** GĐ5b - Lead (khách hàng) nhập từ Page. `phone` BẮT BUỘC (khoá chống trùng, PLAN 15.8). */
export interface FanpageLeadDraft {
    name: string;
    phone: string;
    email?: string;
    /** Bỏ trống = BE dùng nền tảng của Page nếu khớp 1 nguồn đang mở. */
    source?: string;
    note?: string;
}

export interface FanpageLeadRow {
    id: number;
    name: string;
    phone?: string | null;
    email?: string | null;
    source: string;
    status: string;
    inputDate: string | null;
    createdAt: string;
    salesUser?: { id: number; name: string } | null;
    createdBy: { id: number; name: string } | null;
    /** Ghi chú Page đã sinh ra khách này (null = nhập tay trực tiếp). */
    noteId: number | null;
}

export interface FanpageLeadsParams {
    page?: number;
    limit?: number;
    search?: string;
}

export interface FanpageLeadsResponse {
    data: FanpageLeadRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    /** Scope customers.view đang áp - hiện nhãn "theo phạm vi dữ liệu của bạn" (X32). */
    customerScope: string;
}

export type CreateFanpageLeadPayload = FanpageLeadDraft;

export interface CreateFanpageNotePayload {
    note: string;
    /** Tạo kèm khách từ ghi chú (cần thêm quyền customers.create). */
    lead?: FanpageLeadDraft;
}

export interface CreateFanpagePayload {
    platformId: number;
    name: string;
    url: string;
    /** Phần tử đầu = người phụ trách chính. Bỏ trống khi tạo = chính người tạo. */
    ownerIds?: number[];
    healthStatusId?: number;
    healthNote?: string | null;
    /** 1-35; null = bỏ mục tiêu. */
    targetPostsPerWeek?: number | null;
}

export type UpdateFanpagePayload = Partial<CreateFanpagePayload>;

/** `GET /fanpages/stats/rankings` (B5, PLAN 3.8) - chỉ cột đóng góp dữ liệu, không khách/tiền. */
export interface RankingRow {
    userId: number;
    name: string;
    employeeCode: string | null;
    posts: number;
    snapshots: number;
    pages: number;
    weeksTracked: number;
    weeksOnTarget: number;
    /** 0-100; null = chưa có tuần nào để xét. */
    targetRate: number | null;
    rank: number;
    isMe: boolean;
}

export interface RankingsResponse {
    from: string;
    to: string;
    scope: 'own' | 'department' | 'all';
    rows: RankingRow[];
    nonOwnerPosts: number;
}

// ── Số liệu định kỳ / thống kê (GĐ4) ──
export interface FanpageSnapshot {
    id: number;
    fanpageId: number;
    /** YYYY-MM-DD */
    snapshotDate: string;
    /** Ngày ĐẦU kỳ của `views`; null = kỳ 1 ngày (= snapshotDate = ngày cuối kỳ). */
    periodStart: string | null;
    followers: number | null;
    views: number | null;
    note: string | null;
    /** 'bot' = follower do bot quét ghi (Báo cáo KPI Fanpage); 'manual' = số nhập tay CŨ (trước khi khoá số liệu). */
    source?: 'manual' | 'bot';
    createdBy: FanpageUserRef | null;
    updatedBy: FanpageUserRef | null;
    createdAt: string;
    updatedAt: string;
}

export interface FanpageTarget {
    /** YYYY-MM */
    month: string;
    targetFollowerGain: number | null;
    actualGain: number | null;
}

/** Chip UTM của 1 Page (GĐ5). `locked` = UTM hạn chế người xem không được dùng: tên đã bị che, không gỡ/đổi chính được. */
export interface FanpageUtmChip {
    utmId: number;
    name: string;
    color: string | null;
    isActive: boolean;
    restricted: boolean;
    locked: boolean;
    /** true = Page này là Page CHÍNH (ghi công) của UTM. */
    isPrimary: boolean;
    primaryFanpage: { id: number; name: string } | null;
    sharedWith: Array<{ id: number; name: string }>;
}

/** Body 409 khi gỡ Page chính còn Page khác dùng chung (R10). */
export interface FanpageUtmBlocked {
    utmId: number;
    utmName: string;
    otherPages: Array<{ id: number; name: string }>;
}

/** Chỉ số 1 nhóm (ghi công / tham gia). `deposit` CHỈ có khi qua cổng tiền 4 lớp - không có = không hiển thị. */
export interface OutcomeBucket {
    customers: number;
    closed: number;
    closeRate: number | null;
    utmCount: number;
    deposit?: number;
}

export interface OutcomeUtmRow {
    utmId: number;
    name: string;
    locked: boolean;
    isPrimary: boolean;
    primaryFanpage: { id: number; name: string } | null;
    customers: number;
    deposit?: number;
}

export interface PageOutcomeRow {
    fanpageId: number;
    name: string;
    archived: boolean;
    posts: number;
    customersPerPost: number | null;
    primary: OutcomeBucket;
    participating: OutcomeBucket;
    utms: OutcomeUtmRow[];
}

/** `GET /fanpages/stats/outcomes`. */
export interface OutcomesResponse {
    from: string;
    to: string;
    statsScope: string;
    /** null = người xem không có `customers.view` -> mọi số = 0. */
    customerScope: string | null;
    hasRevenue: boolean;
    pages: PageOutcomeRow[];
    total: { customers: number; closed: number; closeRate: number | null; deposit?: number };
    /** null = không hiển thị (chỉ scope rộng mới có). */
    unassigned: { customers: number; closed: number } | null;
}

export interface OutcomeCustomersParams extends StatsRange {
    kind: 'primary' | 'participating';
    fanpageId: number;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
}

export interface OutcomeCustomerRow {
    id: number;
    name: string;
    phone?: string;
    status: string;
    inputDate: string | null;
    utm: { id: number; name: string; color: string | null; isActive: boolean } | null;
    salesUser?: { id: number; name: string } | null;
    marketingUser?: { id: number; name: string } | null;
    [key: string]: unknown;
}

export interface OutcomeCustomersResponse {
    data: OutcomeCustomerRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}

export interface StatsRange {
    from?: string;
    to?: string;
}

/** Bộ lọc Page cho các khối thống kê (cùng nghĩa với danh sách Page). Chỉ gửi cho growth / posts / top-posts / teams / summary. */
export interface StatsPageFilters {
    platformId?: number;
    ownerId?: number;
    healthStatusId?: number;
    /** 0 = Page chưa có team. */
    teamId?: number;
    utmId?: number;
    search?: string;
}

export type StatsQuery = StatsRange & StatsPageFilters;

export interface StatsGroupRow {
    id: number | null;
    name: string;
    color?: string | null;
    pages: number;
    posts: number;
    views: number;
}

export interface StatsSummaryPage {
    id: number;
    name: string;
    url: string | null;
    platform: string | null;
    owner: string | null;
    posts: number;
    postsPrev: number;
    activeDays: number;
    views: number;
    postsWithViews: number;
    avgViews: number | null;
    likes: number;
    comments: number;
    shares: number;
    lastPostDate: string | null;
    targetPerWeek: number | null;
    weeksHit: number | null;
    tracked: boolean;
}

/** `GET /fanpages/stats/summary` - tổng hợp kỳ (cùng nguồn với sheet "Thống kê" khi xuất Excel). */
export interface StatsSummaryResponse {
    from: string;
    to: string;
    prevFrom: string;
    prevTo: string;
    totals: {
        pages: number;
        trackedPages: number;
        activeTrackedPages: number;
        idleTrackedPages: number;
        posts: number;
        postsPrev: number;
        postsChangePct: number | null;
        activeDays: number;
        days: number;
        weeks: number;
        avgPostsPerWeek: number;
        weeklyTarget: number;
        weeksHit: number | null;
        pagesWithTarget: number;
        pagesOnTarget: number;
        views: number;
        postsWithViews: number;
        avgViewsPerPost: number | null;
        likes: number;
        comments: number;
        shares: number;
    };
    weeks: Array<{ weekStart: string; weekEnd: string; count: number }>;
    byWeekday: Array<{ label: string; posts: number }>;
    byPlatform: StatsGroupRow[];
    byOwner: StatsGroupRow[];
    perPage: StatsSummaryPage[];
}

export interface GrowthResponse {
    from: string;
    to: string;
    groupBy: 'week' | 'month';
    points: Array<{ key: string; total: number; pagesWithData: number }>;
    perPage: Array<{ id: number; name: string; values: Array<number | null> }>;
    pagesWithoutMetrics: number;
    totalPages: number;
    gain: { total: number; pagesWithGain: number };
    pageRows: Array<{ id: number; name: string; followers: number; latestDate: string; gain: number; baselineDate: string }>;
    pages: Array<{ id: number; name: string }>;
}

export interface PostsStatsResponse {
    from: string;
    to: string;
    weeks: Array<{ weekStart: string; weekEnd: string; count: number }>;
    totalPosts: number;
    weeklyTarget: number;
    /** Chi tiết từng Page trong kỳ. Backend cũ không có. */
    perPage?: Array<{ id: number; name: string; posts: number; activeDays: number; lastPostDate: string | null; targetPerWeek: number | null; tracked: boolean }>;
}

export interface TopPostRow {
    id: number;
    fanpageId: number;
    fanpageName: string;
    title: string | null;
    url: string;
    postedDate: string | null;
    views: number | null;
}

export interface TopPostsResponse {
    from: string;
    to: string;
    posts: TopPostRow[];
    postsWithoutMetrics: number;
}

export interface HeatmapResponse {
    from: string;
    to: string;
    weeks: number;
    cells: Array<{ date: string; count: number; future: boolean }>;
}

export interface FanpagePlatformPayload {
    name?: string;
    color?: string;
    sortOrder?: number;
    /** "" = xoá. */
    urlDomains?: string | null;
}

export interface FanpageHealthStatusPayload {
    name?: string;
    color?: string;
    isBlocking?: boolean;
    sortOrder?: number;
}

export const fanpagesApi = {
    list: async (filters: FanpageFilters): Promise<FanpageListResponse> =>
        (await axiosInstance.get<FanpageListResponse>('/fanpages', { params: filters })).data,

    get: async (id: number): Promise<Fanpage> => (await axiosInstance.get<Fanpage>(`/fanpages/${id}`)).data,

    overview: async (): Promise<FanpageOverview> => (await axiosInstance.get<FanpageOverview>('/fanpages/overview')).data,

    today: async (): Promise<FanpageTodayResponse> => (await axiosInstance.get<FanpageTodayResponse>('/fanpages/today')).data,

    history: async (id: number): Promise<FanpageHistoryEvent[]> =>
        (await axiosInstance.get<FanpageHistoryEvent[]>(`/fanpages/${id}/history`)).data,

    activity: async (id: number, params: { source?: 'manual' | 'bot'; before?: number } = {}): Promise<FanpageActivityPage> =>
        (await axiosInstance.get<FanpageActivityPage>(`/fanpages/${id}/activity`, { params })).data,

    archive: async (id: number): Promise<Fanpage> => (await axiosInstance.patch<Fanpage>(`/fanpages/${id}/archive`)).data,

    unarchive: async (id: number): Promise<Fanpage> => (await axiosInstance.patch<Fanpage>(`/fanpages/${id}/unarchive`)).data,

    ownerOptions: async (onlyWithPages = false): Promise<FanpageUserBrief[]> =>
        (await axiosInstance.get<FanpageUserBrief[]>('/fanpages/owner-options', { params: onlyWithPages ? { onlyWithPages: true } : undefined })).data,

    create: async (data: CreateFanpagePayload): Promise<Fanpage> => (await axiosInstance.post<Fanpage>('/fanpages', data)).data,

    update: async (id: number, data: UpdateFanpagePayload): Promise<Fanpage> =>
        (await axiosInstance.patch<Fanpage>(`/fanpages/${id}`, data)).data,

    remove: async (id: number): Promise<void> => {
        await axiosInstance.delete(`/fanpages/${id}`);
    },

    // ── Bài đăng ──
    listPosts: async (fanpageId: number): Promise<FanpagePost[]> =>
        (await axiosInstance.get<FanpagePost[]>(`/fanpages/${fanpageId}/posts`)).data,

    /** Sửa nhanh GHI CHÚ của bài (null / rỗng = xoá). Số liệu bài vẫn chỉ xem. Quyền: ghi chú của Page. */
    updatePostNote: async (fanpageId: number, postId: number, note: string | null): Promise<FanpagePost> =>
        (await axiosInstance.patch<FanpagePost>(`/fanpages/${fanpageId}/posts/${postId}/note`, { note })).data,

    // ── Ghi chú tiến trình ──
    listNotes: async (fanpageId: number): Promise<FanpageNote[]> =>
        (await axiosInstance.get<FanpageNote[]>(`/fanpages/${fanpageId}/notes`)).data,

    createNote: async (fanpageId: number, payload: CreateFanpageNotePayload): Promise<FanpageNote> =>
        (await axiosInstance.post<FanpageNote>(`/fanpages/${fanpageId}/notes`, payload)).data,

    // ── GĐ5b: Data khách hàng (Lead) của Page ──
    listLeads: async (fanpageId: number, params: FanpageLeadsParams): Promise<FanpageLeadsResponse> =>
        (await axiosInstance.get<FanpageLeadsResponse>(`/fanpages/${fanpageId}/customers`, { params })).data,

    createLead: async (fanpageId: number, payload: CreateFanpageLeadPayload): Promise<FanpageLeadRow> =>
        (await axiosInstance.post<FanpageLeadRow>(`/fanpages/${fanpageId}/customers`, payload)).data,

    updateNote: async (fanpageId: number, noteId: number, note: string): Promise<FanpageNote> =>
        (await axiosInstance.patch<FanpageNote>(`/fanpages/${fanpageId}/notes/${noteId}`, { note })).data,

    removeNote: async (fanpageId: number, noteId: number): Promise<void> => {
        await axiosInstance.delete(`/fanpages/${fanpageId}/notes/${noteId}`);
    },

    // ── Nền tảng ──
    listPlatforms: async (activeOnly = false): Promise<FanpagePlatform[]> =>
        (await axiosInstance.get<FanpagePlatform[]>('/fanpage-platforms', { params: activeOnly ? { activeOnly: true } : undefined }))
            .data,

    createPlatform: async (data: FanpagePlatformPayload & { name: string }): Promise<FanpagePlatform> =>
        (await axiosInstance.post<FanpagePlatform>('/fanpage-platforms', data)).data,

    updatePlatform: async (id: number, data: FanpagePlatformPayload): Promise<FanpagePlatform> =>
        (await axiosInstance.patch<FanpagePlatform>(`/fanpage-platforms/${id}`, data)).data,

    lockPlatform: async (id: number): Promise<FanpagePlatform> =>
        (await axiosInstance.patch<FanpagePlatform>(`/fanpage-platforms/${id}/lock`)).data,

    unlockPlatform: async (id: number): Promise<FanpagePlatform> =>
        (await axiosInstance.patch<FanpagePlatform>(`/fanpage-platforms/${id}/unlock`)).data,

    // ── Tình trạng Page ──
    listHealthStatuses: async (activeOnly = false): Promise<FanpageHealthStatus[]> =>
        (
            await axiosInstance.get<FanpageHealthStatus[]>('/fanpage-health-statuses', {
                params: activeOnly ? { activeOnly: true } : undefined,
            })
        ).data,

    createHealthStatus: async (data: FanpageHealthStatusPayload & { name: string }): Promise<FanpageHealthStatus> =>
        (await axiosInstance.post<FanpageHealthStatus>('/fanpage-health-statuses', data)).data,

    updateHealthStatus: async (id: number, data: FanpageHealthStatusPayload): Promise<FanpageHealthStatus> =>
        (await axiosInstance.patch<FanpageHealthStatus>(`/fanpage-health-statuses/${id}`, data)).data,

    lockHealthStatus: async (id: number): Promise<FanpageHealthStatus> =>
        (await axiosInstance.patch<FanpageHealthStatus>(`/fanpage-health-statuses/${id}/lock`)).data,

    unlockHealthStatus: async (id: number): Promise<FanpageHealthStatus> =>
        (await axiosInstance.patch<FanpageHealthStatus>(`/fanpage-health-statuses/${id}/unlock`)).data,

    // ── Số liệu định kỳ / thống kê (GĐ4) ──
    listSnapshots: async (fanpageId: number): Promise<FanpageSnapshot[]> =>
        (await axiosInstance.get<FanpageSnapshot[]>(`/fanpages/${fanpageId}/snapshots`)).data,

    listTargets: async (fanpageId: number): Promise<FanpageTarget[]> =>
        (await axiosInstance.get<FanpageTarget[]>(`/fanpages/${fanpageId}/targets`)).data,

    setTarget: async (fanpageId: number, month: string, target: number | null): Promise<void> => {
        await axiosInstance.put(`/fanpages/${fanpageId}/targets/${month}`, { targetFollowerGain: target });
    },

    heatmap: async (fanpageId: number, weeks = 12): Promise<HeatmapResponse> =>
        (await axiosInstance.get<HeatmapResponse>(`/fanpages/${fanpageId}/heatmap`, { params: { weeks } })).data,

    statsGrowth: async (params: StatsQuery & { groupBy?: 'week' | 'month'; pageIds?: number[] }): Promise<GrowthResponse> =>
        (
            await axiosInstance.get<GrowthResponse>('/fanpages/stats/growth', {
                params: { ...params, pageIds: params.pageIds?.length ? params.pageIds.join(',') : undefined },
            })
        ).data,

    statsSummary: async (params: StatsQuery): Promise<StatsSummaryResponse> =>
        (await axiosInstance.get<StatsSummaryResponse>('/fanpages/stats/summary', { params })).data,

    statsPosts: async (params: StatsQuery): Promise<PostsStatsResponse> =>
        (await axiosInstance.get<PostsStatsResponse>('/fanpages/stats/posts', { params })).data,

    setUtms: async (fanpageId: number, utmIds: number[]): Promise<FanpageUtmChip[]> =>
        (await axiosInstance.put<FanpageUtmChip[]>(`/fanpages/${fanpageId}/utms`, { utmIds })).data,

    setPrimaryUtm: async (fanpageId: number, utmId: number): Promise<FanpageUtmChip[]> =>
        (await axiosInstance.patch<FanpageUtmChip[]>(`/fanpages/${fanpageId}/utms/${utmId}/primary`)).data,

    statsOutcomes: async (params: StatsRange): Promise<OutcomesResponse> =>
        (await axiosInstance.get<OutcomesResponse>('/fanpages/stats/outcomes', { params })).data,

    statsOutcomeCustomers: async (params: OutcomeCustomersParams): Promise<OutcomeCustomersResponse> =>
        (await axiosInstance.get<OutcomeCustomersResponse>('/fanpages/stats/outcomes/customers', { params })).data,

    statsTeams: async (params: StatsQuery): Promise<TeamsStatsResponse> =>
        (await axiosInstance.get<TeamsStatsResponse>('/fanpages/stats/teams', { params })).data,

    // ── Team nhân sự ──
    listTeams: async (): Promise<FanpageTeam[]> => (await axiosInstance.get<FanpageTeam[]>('/fanpage-teams')).data,

    teamUserOptions: async (): Promise<FanpageTeamUserOption[]> =>
        (await axiosInstance.get<FanpageTeamUserOption[]>('/fanpage-teams/user-options')).data,

    createTeam: async (data: FanpageTeamPayload & { name: string; memberIds: number[] }): Promise<FanpageTeam> =>
        (await axiosInstance.post<FanpageTeam>('/fanpage-teams', data)).data,

    updateTeam: async (id: number, data: FanpageTeamPayload): Promise<FanpageTeam> =>
        (await axiosInstance.patch<FanpageTeam>(`/fanpage-teams/${id}`, data)).data,

    deleteTeam: async (id: number): Promise<void> => {
        await axiosInstance.delete(`/fanpage-teams/${id}`);
    },

    statsRankings: async (params: StatsRange): Promise<RankingsResponse> =>
        (await axiosInstance.get<RankingsResponse>('/fanpages/stats/rankings', { params })).data,

    statsTopPosts: async (params: StatsQuery & { limit?: number }): Promise<TopPostsResponse> =>
        (await axiosInstance.get<TopPostsResponse>('/fanpages/stats/top-posts', { params })).data,
};
