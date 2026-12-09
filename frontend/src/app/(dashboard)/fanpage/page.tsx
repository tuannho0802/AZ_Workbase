'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { App, Badge, Button, Card, Collapse, Dropdown, Empty, Grid, Segmented, Space, Spin, Table, Tabs, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { MenuProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ApartmentOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, EyeOutlined, InboxOutlined, LinkOutlined, FlagOutlined, MoreOutlined, PlusOutlined, RobotOutlined, SettingOutlined, TableOutlined, TeamOutlined, UndoOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fanpageKpiApi } from '@/lib/api/fanpage-kpi.api';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useDebounce } from '@/lib/hooks/useDebounce';
import { useFanpageListView, type FanpageListView } from '@/lib/hooks/useFanpageListView';
import { useUsableUtms } from '@/lib/hooks/useUtms';
import {
    useArchiveFanpage,
    useDeleteFanpage,
    useFanpageHealthStatuses,
    useFanpageTeams,
    useFanpageOverview,
    useFanpageOwnerOptions,
    useFanpagePlatforms,
    useFanpageKpiLastScans,
    useFanpageKpiFill,
    useFanpages,
} from '@/lib/hooks/useFanpages';
import type { Fanpage, FanpageFilters, FanpageTeamChip, StatsPageFilters } from '@/lib/api/fanpages.api';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { PlatformTag } from '@/components/fanpage/PlatformTag';
import { OwnerTag } from '@/components/fanpage/OwnerTag';
import { HealthTag } from '@/components/fanpage/HealthTag';
import { CadenceBadge } from '@/components/fanpage/CadenceBadge';
import { FanpageFollowerCell } from '@/components/fanpage/FanpageFollowerCell';
import { FanpageKpiCards, type KpiFilter } from '@/components/fanpage/FanpageKpiCards';
import { FanpageTodayTab } from '@/components/fanpage/FanpageTodayTab';
import { FanpageStatsTab } from '@/components/fanpage/FanpageStatsTab';
import { FanpageFormModal } from '@/components/fanpage/FanpageFormModal';
import { FanpageBotScan } from '@/components/fanpage/FanpageBotScan';
import { FanpageDetailDrawer } from '@/components/fanpage/FanpageDetailDrawer';
import { FanpagePlatformsModal } from '@/components/fanpage/FanpagePlatformsModal';
import { TeamTag } from '@/components/fanpage/TeamTag';
import { FanpageTeamsModal } from '@/components/fanpage/FanpageTeamsModal';
import { FanpageHealthModal } from '@/components/fanpage/FanpageHealthModal';
import { FanpageExportModal } from '@/components/fanpage/FanpageExportModal';
import { isStatsPreset, presetRange, type StatsPreset } from '@/lib/utils/fanpageStatsRange';
import { sortOwnersPrimaryFirst } from '@/lib/utils/fanpageColors';
import { formatSinceLastPost, formatWeekProgress } from '@/lib/utils/fanpageCadence';
import { toastApiError } from '@/lib/utils/error-message.util';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

// Không còn tab "Nhập số liệu": follower / lượt xem / bài đăng CHỈ XEM, do bot quét Facebook cập nhật.
type TabKey = 'today' | 'list' | 'stats' | 'archived';
const TAB_KEYS: TabKey[] = ['today', 'list', 'stats', 'archived'];
const KPI_KEYS: KpiFilter[] = ['all', 'silent', 'at_risk', 'orphan'];

const MAX_OWNER_TAGS = 2;

// Độ rộng cột CỐ ĐỊNH để mọi bảng (bảng phẳng lẫn từng nhóm Team) thẳng hàng, không mỗi nơi một kiểu.
const COL_W = { page: 280, owner: 220, team: 140, health: 130, follower: 140, cadence: 170, bot: 190, actions: 110 } as const;
const NO_TEAM_KEY = 'none';

interface TeamGroup {
    key: string;
    team: FanpageTeamChip | null;
    pages: Fanpage[];
}

/** Gom Page theo Team của người phụ trách chính. Thứ tự theo `teamOrder` (thứ tự cấu hình), "Chưa có team" cuối; Team không có Page thì KHÔNG tạo nhóm. */
function groupByTeam(pages: Fanpage[], teamOrder: FanpageTeamChip[]): TeamGroup[] {
    const map = new Map<string, TeamGroup>();
    for (const p of pages) {
        const key = p.team ? String(p.team.id) : NO_TEAM_KEY;
        const g = map.get(key);
        if (g) g.pages.push(p);
        else map.set(key, { key, team: p.team ?? null, pages: [p] });
    }
    const rank = new Map(teamOrder.map((t, i) => [String(t.id), i]));
    return [...map.values()].sort((a, b) => {
        if (a.key === NO_TEAM_KEY) return 1;
        if (b.key === NO_TEAM_KEY) return -1;
        return (rank.get(a.key) ?? 9999) - (rank.get(b.key) ?? 9999) || (a.team?.name ?? '').localeCompare(b.team?.name ?? '', 'vi');
    });
}

const asInt = (v: string | null): number | undefined => {
    if (v == null || v === '') return undefined;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : undefined;
};

function FanpagePageContent() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { message, modal } = App.useApp();
    const screens = useBreakpoint();
    const isMobile = screens.md === false;
    const { can, scope, isLoading: permissionsLoading } = useMyPermissions();

    // Khớp nav-config (`fanpages.view`) - không cho mở bằng URL trực tiếp khi thiếu quyền.
    const canView = can('fanpages.view');
    const canKpi = can('fanpage_kpi.view');
    const { byPage: botScans, lifecycles: kpiLifecycles, watches: followerWatches } = useFanpageKpiLastScans(canKpi);
    const { byPage: kpiFill } = useFanpageKpiFill(canKpi);
    useEffect(() => {
        // [AGENT] OLD CODE (giữ để rollback): message.warning('Bạn không có quyền truy cập trang này');
        // NEW: redirect IM LẶNG (mục menu đã ẩn theo quyền).
        if (!permissionsLoading && !canView) router.replace('/');
    }, [permissionsLoading, canView, router]);

    const viewScope = scope('fanpages.view');
    // Người chỉ thấy Page của mình vào thẳng "Hôm nay"; Manager/Admin vào "Danh sách" (có thẻ KPI).
    const defaultTab: TabKey = viewScope === 'own' ? 'today' : 'list';
    const tabParam = searchParams.get('tab');
    // Tab thống kê chỉ hiện khi có quyền BE tương ứng (cùng key với @RequirePermission) - không để lộ rồi báo 403.
    const canStats = can('fanpage_stats.view');
    const tabAllowed = (k: string | null): k is TabKey => TAB_KEYS.includes(k as TabKey) && (k !== 'stats' || canStats);
    const tab: TabKey = tabAllowed(tabParam) ? tabParam : defaultTab;
    const kpiParam = searchParams.get('kpi');
    const kpi: KpiFilter = KPI_KEYS.includes(kpiParam as KpiFilter) ? (kpiParam as KpiFilter) : 'all';
    const platformId = asInt(searchParams.get('platform'));
    const ownerId = asInt(searchParams.get('owner'));
    const healthStatusId = asInt(searchParams.get('health'));
    const utmId = asInt(searchParams.get('utm'));
    // Team: id team, hoặc 'none' = Page chưa có team (gửi BE teamId=0).
    const teamParam = searchParams.get('team');
    const teamId = teamParam === 'none' ? 0 : asInt(teamParam);

    // Đồng bộ bộ lọc/tab lên URL: mở lại đúng chỗ, gửi link cho đồng nghiệp, nút Back không mất bộ lọc.
    const setParams = useCallback(
        (patch: Record<string, string | number | undefined | null>) => {
            const next = new URLSearchParams(searchParams.toString());
            for (const [k, v] of Object.entries(patch)) {
                if (v == null || v === '') next.delete(k);
                else next.set(k, String(v));
            }
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [searchParams, router, pathname],
    );

    const [search, setSearch] = useState('');
    const debouncedSearch = useDebounce(search, 300);

    const filters: FanpageFilters = useMemo(
        () => ({
            ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
            ...(platformId != null ? { platformId } : {}),
            ...(ownerId != null ? { ownerId } : {}),
            ...(healthStatusId != null ? { healthStatusId } : {}),
            ...(utmId != null ? { utmId } : {}),
            ...(teamId != null ? { teamId } : {}),
            ...(kpi === 'silent' || kpi === 'at_risk' ? { cadence: kpi } : {}),
            ...(kpi === 'orphan' ? { orphan: 'true' as const } : {}),
            // Mặc định BE ẩn Page đã lưu trữ; tab "Đã lưu trữ" chỉ xem Page đã lưu trữ.
            ...(tab === 'archived' ? { archived: 'true' as const } : {}),
        }),
        [debouncedSearch, platformId, ownerId, healthStatusId, utmId, teamId, kpi, tab],
    );

    const listEnabled = canView && (tab === 'list' || tab === 'archived');

    // Kỳ của tab Thống kê trên URL (`sr` = mốc nhanh, mặc định 30 ngày; `sr=custom` + `from`/`to`) - cũng là kỳ mặc định khi xuất Excel.
    const srParam = searchParams.get('sr');
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');
    const statsPreset: StatsPreset = srParam === 'custom' && fromParam && toParam ? 'custom' : isStatsPreset(srParam) ? srParam : '30';
    const statsRange = useMemo(
        () => (statsPreset === 'custom' ? { from: fromParam as string, to: toParam as string } : presetRange(statsPreset)),
        [statsPreset, fromParam, toParam],
    );
    const onStatsRangeChange = (preset: StatsPreset, r?: { from: string; to: string }) =>
        setParams(preset === 'custom' && r ? { sr: 'custom', from: r.from, to: r.to } : { sr: preset === '30' ? undefined : preset, from: undefined, to: undefined });
    // Bộ lọc Page của tab Thống kê = CÙNG bộ lọc (URL) với Danh sách (không gồm nhịp đăng / lưu trữ).
    const statsFilters: StatsPageFilters = useMemo(
        () => ({
            ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
            ...(platformId != null ? { platformId } : {}),
            ...(ownerId != null ? { ownerId } : {}),
            ...(healthStatusId != null ? { healthStatusId } : {}),
            ...(utmId != null ? { utmId } : {}),
            ...(teamId != null ? { teamId } : {}),
        }),
        [debouncedSearch, platformId, ownerId, healthStatusId, utmId, teamId],
    );
    const { utms: utmOptions } = useUsableUtms(undefined, listEnabled || tab === 'stats', false);
    const { fanpages, capabilities, isLoading, isFetching } = useFanpages(filters, listEnabled);
    const { overview, isLoading: overviewLoading } = useFanpageOverview(canView && tab !== 'archived');
    const { platforms } = useFanpagePlatforms(false, canView);
    const { statuses: healthStatuses } = useFanpageHealthStatuses(false, canView);
    const { teams } = useFanpageTeams(canView);
    // Bộ lọc "Người phụ trách" chỉ có ý nghĩa khi xem được Page của người khác (scope view rộng).
    const showOwnerFilter = viewScope === 'all' || viewScope === 'department';
    const { owners } = useFanpageOwnerOptions(canView && showOwnerFilter, true);
    const deleteMut = useDeleteFanpage();
    const archiveMut = useArchiveFanpage();
    const queryClient = useQueryClient();
    // Quét riêng 1 Page + bỏ cờ Nghi ngờ: cùng quyền với nút "Quét ngay" ở Báo cáo KPI Fanpage.
    const canKpiManage = can('fanpage_kpi.manage');
    const scanPage = useMutation({
        mutationFn: (p: Fanpage) => fanpageKpiApi.requestBotScan({ mode: 'page', fanpageId: p.id }),
        onSuccess: (_r, p) => {
            message.success(`Đã gửi yêu cầu quét lại "${p.name}". Bot quét ngay khi rảnh.`);
            void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
        },
        onError: (err) => toastApiError(message, err, 'Không gửi được yêu cầu quét'),
    });
    // Xác minh cờ Nghi ngờ: bot quét lại Page, đọc follower 2 lần rồi ghi đè số liệu đúng + gỡ cờ (bot v1.1.0+).
    const verifyFlag = useMutation({
        mutationFn: (p: Fanpage) => fanpageKpiApi.requestBotScan({ mode: 'page', fanpageId: p.id, verify: true }),
        onSuccess: (_r, p) => {
            message.success(`Đã gửi yêu cầu xác minh \"${p.name}\". Bot quét lại, ghi đè số liệu đúng và gỡ cờ khi rảnh.`);
            void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
        },
        onError: (err) => toastApiError(message, err, 'Không gửi được yêu cầu xác minh'),
    });
    const dismissFlag = useMutation({
        mutationFn: (p: Fanpage) => fanpageKpiApi.dismissFollowerFlag(p.id),
        onSuccess: () => {
            message.success('Đã bỏ cờ nghi ngờ');
            void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
        },
        onError: (err) => toastApiError(message, err, 'Không bỏ được cờ nghi ngờ'),
    });

    // Cách xem danh sách (bảng / theo Team) - nhớ lần chọn gần nhất trong localStorage.
    const [listView, setListView] = useFanpageListView();
    // Các nhóm Team đang THU GỌN (mặc định mở hết). Không lưu: chỉ là trạng thái xem tạm.
    const [collapsedTeams, setCollapsedTeams] = useState<string[]>([]);
    const teamGroups = useMemo(() => groupByTeam(fanpages, teams), [fanpages, teams]);

    const [formState, setFormState] = useState<{ open: boolean; page?: Fanpage }>({ open: false });
    const [detailId, setDetailId] = useState<number | null>(null);
    const [platformsOpen, setPlatformsOpen] = useState(false);
    const [healthOpen, setHealthOpen] = useState(false);
    const [teamsOpen, setTeamsOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);

    // Link từ thông báo nhắc việc: /fanpage?id=<id> -> mở Drawer. Đặt state ngay lúc render (derived, không qua effect),
    // rồi effect chỉ bỏ `id` khỏi URL để đóng Drawer + Back không mở lại.
    const idParam = searchParams.get('id');
    const [seenId, setSeenId] = useState<string | null>(null);
    if (canView && idParam !== seenId) {
        setSeenId(idParam);
        const id = asInt(idParam);
        if (id != null) setDetailId(id);
    }
    useEffect(() => {
        if (canView && asInt(idParam) != null) setParams({ id: undefined });
    }, [idParam, canView, setParams]);

    const confirmArchive = (page: Fanpage, archive: boolean) => {
        modal.confirm({
            title: archive ? `Lưu trữ Page "${page.name}"?` : `Bỏ lưu trữ Page "${page.name}"?`,
            content: archive
                ? 'Page sẽ ẩn khỏi danh sách và ngừng theo dõi/nhắc việc. Toàn bộ bài đăng, ghi chú và lịch sử vẫn được giữ.'
                : 'Page quay lại danh sách và được theo dõi lại.',
            okText: archive ? 'Lưu trữ' : 'Bỏ lưu trữ',
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    await archiveMut.mutateAsync({ id: page.id, archive });
                    message.success(archive ? 'Đã lưu trữ Page' : 'Đã bỏ lưu trữ Page');
                } catch (err) {
                    toastApiError(message, err, archive ? 'Không thể lưu trữ Page' : 'Không thể bỏ lưu trữ Page');
                }
            },
        });
    };

    // Xoá cứng CHỈ từ tab "Đã lưu trữ" và nói rõ số dữ liệu sẽ mất (đếm thật từ BE).
    const confirmDelete = (page: Fanpage) => {
        modal.confirm({
            title: `Xoá vĩnh viễn Page "${page.name}"?`,
            content: `Sẽ xoá kèm ${page.postCount ?? 0} bài đăng và ${page.noteCount ?? 0} ghi chú. Không thể hoàn tác.`,
            okText: 'Xoá vĩnh viễn',
            okButtonProps: { danger: true },
            cancelText: 'Huỷ',
            onOk: async () => {
                try {
                    await deleteMut.mutateAsync(page.id);
                    message.success('Đã xoá Page');
                } catch (err) {
                    toastApiError(message, err, 'Không thể xoá Page');
                }
            },
        });
    };

    const rowMenu = (p: Fanpage): MenuProps['items'] => {
        const items: NonNullable<MenuProps['items']> = [];
        if (canKpiManage && !p.archivedAt && /facebook\.com|fb\.com/i.test(p.url)) {
            items.push({ key: 'rescan', icon: <RobotOutlined />, label: 'Quét lại Page này', disabled: scanPage.isPending, onClick: () => scanPage.mutate(p) });
            if (followerWatches.get(p.id)?.flag) {
                items.push({ key: 'verify-flag', icon: <RobotOutlined />, label: 'Xác minh & quét đè (bot)', disabled: verifyFlag.isPending, onClick: () => verifyFlag.mutate(p) });
                items.push({ key: 'dismiss-flag', icon: <FlagOutlined />, label: 'Bỏ cờ nghi ngờ', disabled: dismissFlag.isPending, onClick: () => dismissFlag.mutate(p) });
            }
        }
        if (p.flags.canEdit) {
            items.push({
                key: 'archive',
                icon: p.archivedAt ? <UndoOutlined /> : <InboxOutlined />,
                label: p.archivedAt ? 'Bỏ lưu trữ' : 'Lưu trữ',
                onClick: () => confirmArchive(p, !p.archivedAt),
            });
        }
        if (p.flags.canDelete && p.archivedAt) {
            items.push({ key: 'delete', icon: <DeleteOutlined />, danger: true, label: 'Xoá vĩnh viễn', onClick: () => confirmDelete(p) });
        }
        return items;
    };

    const renderOwners = (p: Fanpage) => {
        const list = sortOwnersPrimaryFirst(p.owners, p.ownerId);
        if (list.length === 0) return <Text type="secondary">Chưa có</Text>;
        const shown = list.slice(0, MAX_OWNER_TAGS);
        const hidden = list.slice(MAX_OWNER_TAGS);
        return (
            <Space size={[0, 4]} wrap>
                {shown.map((o) => (
                    <OwnerTag key={o.id} user={o} primary={o.id === p.ownerId && list.length > 1} />
                ))}
                {hidden.length > 0 && (
                    <Tooltip title={hidden.map((o) => o.name).join(', ')}>
                        <Tag>+{hidden.length}</Tag>
                    </Tooltip>
                )}
                {p.isOrphan && (
                    <Tooltip title="Không còn người phụ trách đang hoạt động">
                        <Tag color="warning">Chưa có người chăm</Tag>
                    </Tooltip>
                )}
            </Space>
        );
    };

    // Team của người phụ trách chính (cột riêng ở bảng; ở Card mobile hiện cạnh tình trạng).
    const renderTeam = (p: Fanpage) => (
        <Tooltip title="Team của người phụ trách chính">
            <span>
                <TeamTag team={p.team ?? null} />
            </span>
        </Tooltip>
    );

    const renderCadence = (p: Fanpage) => {
        if (!p.cadence) return '—';
        const tip = `Tổng ${p.postCount ?? 0} bài · ${p.posts30d ?? 0} bài/30 ngày · ${p.noteCount ?? 0} ghi chú`;
        return (
            <Tooltip title={tip}>
                <Space orientation="vertical" size={0}>
                    <CadenceBadge cadence={p.cadence} />
                    {p.cadence.state !== 'paused' && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            {p.cadence.target != null ? `${formatWeekProgress(p.cadence)} · ` : ''}
                            {formatSinceLastPost(p.cadence)}
                        </Text>
                    )}
                </Space>
            </Tooltip>
        );
    };

    const renderActions = (p: Fanpage) => {
        const menu = rowMenu(p);
        return (
            <Space size="small">
                <Tooltip title="Xem chi tiết">
                    <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => setDetailId(p.id)} />
                </Tooltip>
                {p.flags.canEdit && !p.archivedAt && (
                    <Tooltip title="Sửa">
                        <Button type="text" size="small" icon={<EditOutlined />} onClick={() => setFormState({ open: true, page: p })} />
                    </Tooltip>
                )}
                {menu && menu.length > 0 && (
                    <Dropdown menu={{ items: menu }} trigger={['click']}>
                        <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thao tác khác" />
                    </Dropdown>
                )}
            </Space>
        );
    };

    // Bảng phẳng có cột Team; trong từng nhóm Team thì bỏ cột này (đã nằm ở tiêu đề nhóm). Độ rộng luôn như nhau.
    const buildColumns = (withTeam: boolean): ColumnsType<Fanpage> => [
        {
            title: 'Page',
            key: 'name',
            width: COL_W.page,
            render: (_: unknown, p) => (
                <Space orientation="vertical" size={0} style={{ maxWidth: COL_W.page - 32 }}>
                    <Space size={4} wrap>
                        <PlatformTag platform={p.platform} />
                        <Button type="link" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setDetailId(p.id)}>
                            {p.name}
                        </Button>
                    </Space>
                    <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>
                        <LinkOutlined /> Mở Page
                    </a>
                </Space>
            ),
        },
        { title: 'Người phụ trách', key: 'owner', width: COL_W.owner, render: (_: unknown, p) => renderOwners(p) },
        ...(withTeam ? [{ title: 'Team', key: 'team', width: COL_W.team, render: (_: unknown, p: Fanpage) => renderTeam(p) }] : []),
        { title: 'Tình trạng', key: 'health', width: COL_W.health, render: (_: unknown, p) => <HealthTag health={p.health} note={p.healthNote} /> },
        { title: 'Follower', key: 'followers', width: COL_W.follower, render: (_: unknown, p) => <FanpageFollowerCell fanpage={p} watch={followerWatches.get(p.id)} /> },
        {
            title: (
                <Tooltip title="Đếm MỌI bài đăng (bài viết, ảnh, reel) theo ngày lịch, gồm cả bài viết bot đã quét. Bài mới đăng chỉ được tính sau lượt quét của bot. Báo cáo KPI chỉ đếm reel / video trong khung 9:00 → 9:00 hôm sau, nên 2 số có thể khác nhau.">
                    <span>Nhịp đăng</span>
                </Tooltip>
            ),
            key: 'cadence',
            width: COL_W.cadence,
            render: (_: unknown, p) => renderCadence(p),
        },
        // Cột "Bot quét" chỉ cho người có fanpage_kpi.view (BE /fanpage-kpi/pages/last-scans cũng chặn 403 người khác).
        ...(canKpi
            ? [{ title: 'Bot quét', key: 'botScan', width: COL_W.bot, render: (_: unknown, p: Fanpage) => <FanpageBotScan scan={botScans.get(p.id)} fill={kpiFill.get(p.id)} lifecycle={kpiLifecycles.get(p.id)} /> }]
            : []),
        { title: 'Thao tác', key: 'actions', width: COL_W.actions, fixed: 'right' as const, render: (_: unknown, p) => renderActions(p) },
    ];
    // Tổng bề rộng = tổng các cột (để `tableLayout: fixed` + cuộn ngang không làm cột co giãn lệch nhau).
    const tableScrollX = (withTeam: boolean) =>
        COL_W.page + COL_W.owner + (withTeam ? COL_W.team : 0) + COL_W.health + COL_W.follower + COL_W.cadence + (canKpi ? COL_W.bot : 0) + COL_W.actions;

    if (!permissionsLoading && !canView) return null;

    const rowStyle = (p: Fanpage) => ({ opacity: p.cadence?.state === 'paused' || p.archivedAt ? 0.6 : 1 });
    const emptyText = tab === 'archived' ? 'Chưa có Page nào được lưu trữ' : 'Chưa có Page nào';

    const mobileCards = (list: Fanpage[]) => (
        <Space orientation="vertical" style={{ width: '100%' }} size={8}>
            {list.map((p) => (
                <Card key={p.id} size="small" style={rowStyle(p)}>
                    <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                        <Space wrap size={4}>
                            <PlatformTag platform={p.platform} />
                            <Button type="link" style={{ padding: 0, height: 'auto', fontWeight: 600 }} onClick={() => setDetailId(p.id)}>
                                {p.name}
                            </Button>
                        </Space>
                        <Space wrap size={4}>
                            {p.cadence && <CadenceBadge cadence={p.cadence} detail />}
                            <HealthTag health={p.health} note={p.healthNote} />
                            {listView === 'table' && renderTeam(p)}
                        </Space>
                        <FanpageFollowerCell fanpage={p} watch={followerWatches.get(p.id)} />
                        {renderOwners(p)}
                        <div style={{ textAlign: 'right' }}>{renderActions(p)}</div>
                    </Space>
                </Card>
            ))}
        </Space>
    );

    const flatTable = (
        <Table<Fanpage>
            rowKey="id"
            loading={isLoading || isFetching}
            columns={buildColumns(true)}
            dataSource={fanpages}
            onRow={(p) => ({ style: rowStyle(p) })}
            tableLayout="fixed"
            scroll={{ x: tableScrollX(true) }}
            pagination={{ pageSize: 20, showSizeChanger: true, showTotal: (t) => `Tổng cộng ${t} Page` }}
            locale={{ emptyText: <Empty description={emptyText} /> }}
        />
    );

    // View gom theo Team: mỗi Team CÓ Page là 1 Collapse; Team rỗng không render.
    const activeTeamKeys = teamGroups.map((g) => g.key).filter((k) => !collapsedTeams.includes(k));
    const teamCollapse = (
        <Collapse
            activeKey={activeTeamKeys}
            onChange={(keys) => {
                const open = new Set(Array.isArray(keys) ? keys.map(String) : [String(keys)]);
                setCollapsedTeams(teamGroups.map((g) => g.key).filter((k) => !open.has(k)));
            }}
            items={teamGroups.map((g) => ({
                key: g.key,
                label: (
                    <Space size={8}>
                        <TeamTag team={g.team} />
                        <Text type="secondary">{g.pages.length} Page</Text>
                    </Space>
                ),
                children: isMobile ? (
                    mobileCards(g.pages)
                ) : (
                    <Table<Fanpage>
                        rowKey="id"
                        columns={buildColumns(false)}
                        dataSource={g.pages}
                        onRow={(p) => ({ style: rowStyle(p) })}
                        tableLayout="fixed"
                        scroll={{ x: tableScrollX(false) }}
                        pagination={g.pages.length > 20 ? { pageSize: 20, size: 'small', showSizeChanger: false } : false}
                    />
                ),
            }))}
        />
    );

    const listContent = isMobile ? (
        fanpages.length === 0 && !isLoading ? (
            <Empty description={emptyText} />
        ) : listView === 'team' ? (
            teamCollapse
        ) : (
            mobileCards(fanpages)
        )
    ) : listView === 'team' ? (
        fanpages.length === 0 && !isLoading ? <Empty description={emptyText} /> : teamCollapse
    ) : (
        flatTable
    );

    const listBody = (
        <>
            <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }} wrap>
                <Segmented<FanpageListView>
                    value={listView}
                    onChange={setListView}
                    options={[
                        { value: 'table', icon: <TableOutlined />, label: 'Bảng' },
                        { value: 'team', icon: <ApartmentOutlined />, label: 'Theo Team' },
                    ]}
                />
                {listView === 'team' && teamGroups.length > 0 && (
                    <Space size={4}>
                        <Text type="secondary">{teamGroups.length} Team · {fanpages.length} Page</Text>
                        <Button size="small" type="link" onClick={() => setCollapsedTeams([])}>
                            Mở hết
                        </Button>
                        <Button size="small" type="link" onClick={() => setCollapsedTeams(teamGroups.map((g) => g.key))}>
                            Thu gọn hết
                        </Button>
                    </Space>
                )}
            </Space>
            {listView === 'team' && (isLoading || isFetching) && fanpages.length === 0 ? <Spin style={{ display: 'block', margin: '32px auto' }} /> : listContent}
        </>
    );

    // Nhãn bộ lọc đang áp dụng (hiện trong hộp xuất Excel để người dùng biết file sẽ lọc gì).
    const exportFilterLabels = [
        ...(debouncedSearch.trim() ? [`Tìm: "${debouncedSearch.trim()}"`] : []),
        ...(platformId != null ? [`Nền tảng: ${platforms.find((p) => p.id === platformId)?.name ?? platformId}`] : []),
        ...(ownerId != null ? [`Người phụ trách: ${owners.find((u) => u.id === ownerId)?.name ?? ownerId}`] : []),
        ...(healthStatusId != null ? [`Tình trạng: ${healthStatuses.find((h) => h.id === healthStatusId)?.name ?? healthStatusId}`] : []),
        ...(teamId != null ? [`Team: ${teamId === 0 ? 'Chưa có team' : (teams.find((t) => t.id === teamId)?.name ?? teamId)}`] : []),
        ...(utmId != null ? [`UTM: ${utmOptions.find((u) => u.id === utmId)?.name ?? utmId}`] : []),
        ...(tab !== 'stats' && kpi !== 'all' ? [kpi === 'silent' ? 'Im lặng' : kpi === 'at_risk' ? 'Nguy cơ trễ tuần' : 'Chưa có người phụ trách'] : []),
        ...(tab === 'archived' ? ['Đã lưu trữ'] : []),
    ];

    const filterBar = (
        <ListFilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Tìm theo tên hoặc link Page..."
            dropdowns={[
                {
                    key: 'platform',
                    placeholder: 'Nền tảng',
                    value: platformId,
                    onChange: (v) => setParams({ platform: v }),
                    searchable: true,
                    options: platforms.map((p) => ({ value: p.id, label: <PlatformTag platform={p} />, searchText: p.name })),
                },
                ...(showOwnerFilter
                    ? [
                        {
                            key: 'owner',
                            placeholder: 'Người phụ trách',
                            value: ownerId,
                            onChange: (v: number | undefined) => setParams({ owner: v }),
                            searchable: true,
                            options: owners.map((u) => ({ value: u.id, label: <OwnerTag user={u} />, searchText: `${u.name} ${u.employeeCode ?? ''}` })),
                        },
                    ]
                    : []),
                {
                    key: 'health',
                    placeholder: 'Tình trạng Page',
                    value: healthStatusId,
                    onChange: (v) => setParams({ health: v }),
                    options: healthStatuses.map((h) => ({ value: h.id, label: <Tag color={h.color}>{h.name}</Tag>, searchText: h.name })),
                },
                {
                    key: 'team',
                    placeholder: 'Team',
                    value: teamId == null ? undefined : teamId === 0 ? -1 : teamId,
                    onChange: (v: number | undefined) => setParams({ team: v == null ? undefined : v === -1 ? 'none' : v }),
                    options: [
                        ...teams.map((t) => ({ value: t.id, label: <TeamTag team={t} />, searchText: t.name })),
                        { value: -1, label: <TeamTag team={null} />, searchText: 'Chưa có team' },
                    ],
                },
                {
                    key: 'utm',
                    placeholder: 'UTM',
                    value: utmId,
                    onChange: (v: number | undefined) => setParams({ utm: v }),
                    searchable: true,
                    options: utmOptions.map((u) => ({ value: u.id, label: <Tag color={u.color}>{u.name}</Tag>, searchText: u.name })),
                },
            ]}
        />
    );

    return (
        <div>
            <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }} wrap>
                <Title level={4} style={{ margin: 0 }}>
                    Quản lý Fanpage
                </Title>
                <Space wrap>
                    {can('fanpage_teams.manage') && (
                        <Button icon={<TeamOutlined />} onClick={() => setTeamsOpen(true)}>
                            Team
                        </Button>
                    )}
                    {can('fanpage_platforms.manage') && (
                        <Button icon={<SettingOutlined />} onClick={() => setPlatformsOpen(true)}>
                            Nền tảng
                        </Button>
                    )}
                    {can('fanpage_statuses.manage') && (
                        <Button icon={<SettingOutlined />} onClick={() => setHealthOpen(true)}>
                            Tình trạng
                        </Button>
                    )}
                    {can('fanpages.export') && (
                        <Button icon={<DownloadOutlined />} onClick={() => setExportOpen(true)}>
                            Xuất Excel
                        </Button>
                    )}
                    {capabilities.canCreate && (
                        <Button type="primary" icon={<PlusOutlined />} onClick={() => setFormState({ open: true })}>
                            Thêm Page
                        </Button>
                    )}
                </Space>
            </Space>

            <Tabs
                activeKey={tab}
                onChange={(k) => setParams({ tab: k === defaultTab ? undefined : k, kpi: undefined })}
                destroyOnHidden
                items={[
                    {
                        key: 'today',
                        label: 'Hôm nay',
                        children: <FanpageTodayTab enabled={canView && tab === 'today'} onOpenDetail={setDetailId} />,
                    },
                    {
                        key: 'list',
                        label: 'Danh sách',
                        children: (
                            <>
                                <FanpageKpiCards overview={overview} loading={overviewLoading} active={kpi} onPick={(f) => setParams({ kpi: f === 'all' ? undefined : f })} />
                                {filterBar}
                                {listBody}
                            </>
                        ),
                    },
                    ...(canStats
                        ? [
                            {
                                key: 'stats',
                                label: 'Thống kê',
                                children: (
                                    <FanpageStatsTab
                                        enabled={canView && tab === 'stats'}
                                        onOpenDetail={setDetailId}
                                        range={statsRange}
                                        preset={statsPreset}
                                        onRangeChange={onStatsRangeChange}
                                        filters={statsFilters}
                                        filterBar={filterBar}
                                    />
                                ),
                            },
                        ]
                        : []),
                    {
                        key: 'archived',
                        label: (
                            <span>
                                Đã lưu trữ <Badge count={overview?.archivedPages ?? 0} showZero={false} color="#8c8c8c" overflowCount={99} />
                            </span>
                        ),
                        children: (
                            <>
                                {filterBar}
                                {listBody}
                            </>
                        ),
                    },
                ]}
            />

            <FanpageFormModal
                open={formState.open}
                fanpage={formState.page}
                canAssignOwner={capabilities.canAssignOwner}
                onClose={() => setFormState({ open: false })}
            />
            <FanpageDetailDrawer fanpageId={detailId} onClose={() => setDetailId(null)} onEdit={(page) => setFormState({ open: true, page })} />
            <FanpagePlatformsModal open={platformsOpen} onClose={() => setPlatformsOpen(false)} />
            <FanpageHealthModal open={healthOpen} onClose={() => setHealthOpen(false)} />
            {exportOpen && (
                <FanpageExportModal
                    open={exportOpen}
                    onClose={() => setExportOpen(false)}
                    canStats={canStats}
                    defaultMode={tab === 'stats' ? 'stats' : 'table'}
                    defaultRange={statsRange}
                    // Tab Thống kê: bỏ lọc nhịp đăng / lưu trữ (không áp cho thống kê); tab khác giữ ĐÚNG bộ lọc danh sách.
                    filters={tab === 'stats' ? statsFilters : filters}
                    filterLabels={exportFilterLabels}
                />
            )}
            <FanpageTeamsModal open={teamsOpen} onClose={() => setTeamsOpen(false)} />
        </div>
    );
}

// useSearchParams() bắt buộc bọc Suspense ở App Router, nếu không `next build` lỗi (cùng cách customers/page.tsx).
export default function FanpagePage() {
    return (
        <Suspense fallback={null}>
            <FanpagePageContent />
        </Suspense>
    );
}
