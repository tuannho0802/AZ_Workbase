'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Input, Row, Segmented, Select, Space, Statistic, Tabs, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { CalendarOutlined, DownloadOutlined, LineChartOutlined, ReloadOutlined, SettingOutlined, TableOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { fanpageKpiApi, type FanpageKpiClip, type FanpageKpiRow } from '@/lib/api/fanpage-kpi.api';
import { PostTitle } from '@/components/fanpage/PostTitle';
import KpiSettingsModal from './KpiSettingsModal';
import KpiExportModal from './KpiExportModal';
import BotPanel from './BotPanel';
import { filterRows, isPostItem, reliabilityText, ROW_FILTERS, reportStatusText, splitKinds, workDaysText, type RowFilter } from './kpi-format';
import WeeklySection from './WeeklySection';
import GrowthSection from './GrowthSection';
import KpiDateFilter from './KpiDateFilter';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';
import { EXEMPT, KpiLegend, LifecycleTag } from '@/components/fanpage/kpi-status';
import { scrollXOf } from '@/lib/utils/table-scroll';

const { Title, Text } = Typography;

const fmt = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('vi-VN'));
/** "09:41" hoặc "09:41 27/11" theo giờ VN (UTC+7, không có giờ mùa hè). */
const vnTime = (iso: string, withDate = false) => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const hm = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  return withDate ? `${hm} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}` : hm;
};
const dmy = (d: string) => d.split('-').reverse().slice(0, 2).join('/');

const clipColumns: ColumnsType<FanpageKpiClip> = [
  { title: '#', width: 44, render: (_, __, i) => i + 1 },
  { title: 'Giờ đăng', dataIndex: 'publishedAt', width: 120, render: (v: string) => vnTime(v, true) },
  { title: 'Loại', dataIndex: 'kind', width: 84, render: (_: unknown, c) => (isPostItem(c) ? <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>Bài viết</Tag> : <Tag style={{ marginInlineEnd: 0 }}>Reel/Video</Tag>) },
  {
    title: 'Tiêu đề',
    dataIndex: 'title',
    // Cắt ~50 ký tự + "…", rê chuột xem đầy đủ, hashtag được tô màu (dùng chung với trang Fanpage).
    render: (t: string | null, c) => <PostTitle text={t} href={c.url} fallback={c.externalId} />,
  },
  { title: 'Lượt xem', dataIndex: 'views', align: 'right', width: 100, render: (v: number, c) => (isPostItem(c) ? <Tooltip title="Bài viết không có lượt xem trên Facebook"><Text type="secondary">—</Text></Tooltip> : (c.viewsText ?? fmt(v))) },
  { title: 'Cảm xúc', dataIndex: 'likes', align: 'right', width: 80, render: (v: number, c) => (c.missingEngagement ? <Text type="secondary">{fmt(v)}</Text> : fmt(v)) },
  { title: 'Bình luận', dataIndex: 'comments', align: 'right', width: 90, render: (v: number, c) => (c.missingEngagement ? <Text type="secondary">{fmt(v)}</Text> : fmt(v)) },
  {
    title: 'Chia sẻ',
    dataIndex: 'shares',
    align: 'right',
    width: 90,
    render: (v: number | null | undefined, c) =>
      isPostItem(c) && v == null ? (
        <Tooltip title="Bot chưa đọc được số chia sẻ của bài viết này">
          <Text type="secondary">—</Text>
        </Tooltip>
      ) : c.missingEngagement || v == null ? (
        <Tooltip title="Bot chưa đọc được số tương tác của reel này (dữ liệu quét bằng bot cũ). Bấm &quot;Quét bù số liệu&quot; ở thẻ Bot.">
          <Tag color="warning" style={{ marginInlineEnd: 0 }}>thiếu</Tag>
        </Tooltip>
      ) : (
        fmt(v)
      ),
  },
  {
    title: 'So với KPI',
    dataIndex: 'meetsViews',
    width: 120,
    render: (ok: boolean, c) =>
      isPostItem(c) ? (
        <Tooltip title="KPI chỉ tính clip (reel / video). Bài viết chỉ thống kê cảm xúc, bình luận, chia sẻ.">
          <Text type="secondary">Không tính KPI</Text>
        </Tooltip>
      ) : ok ? (
        <Text type="success">✓ Đủ view</Text>
      ) : (
        <Text type="danger">✗ Thiếu view</Text>
      ),
  },
];

/** Bảng chi tiết tách riêng: Reels / Video (đủ cột) và Bài viết (bỏ Loại / Lượt xem / So với KPI - bài viết không có). */
const colKey = (c: ColumnsType<FanpageKpiClip>[number]) => ('dataIndex' in c ? String(c.dataIndex) : '');
const reelColumns = clipColumns.filter((c) => colKey(c) !== 'kind');
const postColumns = clipColumns.filter((c) => !['kind', 'views', 'meetsViews'].includes(colKey(c)));

function FanpageKpiReportPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can, isLoading: permissionsLoading } = useMyPermissions();
  // Khớp BE: @RequirePermission('fanpage_kpi.view') xem; 'fanpage_kpi.manage' lưu Cài đặt + Quét ngay (mặc định chỉ Admin, cấp thêm ở trang Phân quyền).
  const allowed = can('fanpage_kpi.view');
  const canManage = can('fanpage_kpi.manage');
  const canOpenFanpage = can('fanpages.view');
  // Link từ trang Fanpage: ?date=YYYY-MM-DD&page=<fanpageId> -> mở đúng ngày + bung dòng của Page đó.
  const dateParam = searchParams.get('date');
  const pageParam = Number(searchParams.get('page'));
  const focusPageId = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : null;
  const [date, setDate] = useState<string | undefined>(dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // Bộ lọc nhanh bảng theo Page (chỉ lọc phía trình duyệt).
  const [statusFilter, setStatusFilter] = useState<RowFilter>('all');
  const [ownerFilter, setOwnerFilter] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<number[]>(focusPageId ? [focusPageId] : []);
  const [tab, setTab] = useState<'daily' | 'growth' | 'weekly'>('daily');

  // Chỉ là lớp ẩn UI - chặn thật ở BE (PermissionGuard trên /fanpage-kpi/*). Đợi tải xong quyền rồi mới đẩy ra, tránh đá nhầm khi vừa mở trang.
  useEffect(() => {
    if (!permissionsLoading && !allowed) router.replace('/');
  }, [permissionsLoading, allowed, router]);

  const datesQuery = useQuery({ queryKey: ['fanpage-kpi', 'dates'], queryFn: fanpageKpiApi.getDates, enabled: allowed });
  // Mặc định mở ngày ĐÃ CHỐT gần nhất (số tạm tính chỉ để xem thêm).
  const defaultDate = datesQuery.data?.dates.find((d) => d.isFinal)?.date ?? datesQuery.data?.dates[0]?.date;
  const selectedDate = date ?? defaultDate;
  const reportQuery = useQuery({
    queryKey: ['fanpage-kpi', 'report', selectedDate ?? 'latest'],
    queryFn: () => fanpageKpiApi.getReport(selectedDate),
    enabled: allowed && datesQuery.isFetched,
  });
  const report = reportQuery.data;

  // Chọn ngày -> ghi `?date=` lên URL (giữ `page`): tải lại / gửi link vẫn mở đúng ngày.
  const pickDate = (d: string) => {
    setDate(d);
    const params = new URLSearchParams(searchParams.toString());
    params.set('date', d);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  if (!allowed) return null;

  const columns: ColumnsType<FanpageKpiRow> = [
    { title: 'Ngày', key: 'date', width: 64, render: () => (report ? dmy(report.date) : '') },
    { title: 'Người phụ trách', dataIndex: 'ownerNames', width: 150, render: (n: string[]) => n.join(', ') || '—' },
    {
      key: 'page',
      title: 'Link Page',
      dataIndex: 'pageName',
      width: 220, // tên Page dài (tới 150 ký tự) trước đây gãy 6 dòng ở 150px
      render: (name: string, r) => (
        <Space orientation="vertical" size={0}>
          <a href={r.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{name}</a>
          <Space size={4} wrap>
            <LifecycleTag lc={r.lifecycle} />
            {canOpenFanpage && (
              <Link href={`/fanpage?id=${r.fanpageId}`} onClick={(e) => e.stopPropagation()} style={{ fontSize: 12 }}>
                Chi tiết Page
              </Link>
            )}
          </Space>
          {r.scannedAt ? (
            <Tooltip title={r.isFinal ? 'Lần bot quét số liệu ngày này (đã chốt sau 9:00 hôm sau)' : 'Lần bot quét gần nhất của ngày này (tạm tính, số còn tăng)'}>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Quét {vnTime(r.scannedAt, true)} · {r.isFinal ? 'đã chốt' : 'tạm tính'}
              </Text>
            </Tooltip>
          ) : (
            <Text type="secondary" style={{ fontSize: 11 }}>Bot chưa quét ngày này</Text>
          )}
        </Space>
      ),
    },
    {
      // Thống kê TÁCH RIÊNG reel/video (tính KPI) và bài viết (ảnh / chữ / link, không có lượt xem, không tính KPI).
      title: 'Reels / Video',
      children: [
        {
          title: (
            <Tooltip title="Số reel / video đăng trong khung ngày KPI 9:00 → 9:00 hôm sau (bot quét). Khác cột Nhịp đăng ở trang Fanpage (đếm mọi bài đăng theo ngày lịch).">
              <span>Số clip</span>
            </Tooltip>
          ),
          key: 'reelCount',
          align: 'right',
          width: 86,
          render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).reels.count),
        },
        { title: 'Lượt xem', key: 'reelViews', align: 'right', width: 96, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).reels.views) },
        { title: 'Cảm xúc', key: 'reelLikes', align: 'right', width: 86, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).reels.likes) },
        { title: 'Bình luận', key: 'reelComments', align: 'right', width: 84, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).reels.comments) },
        { title: 'Chia sẻ', key: 'reelShares', align: 'right', width: 84, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).reels.shares) },
      ],
    },
    {
      title: (
        <Tooltip title="Bài viết (ảnh / chữ / link) bot quét trên dòng thời gian Page. Không có lượt xem, KHÔNG tính vào số clip / KPI - thống kê riêng.">
          <span>Bài viết</span>
        </Tooltip>
      ),
      children: [
        { title: 'Số bài', key: 'postCount', align: 'right', width: 80, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).posts.count) },
        { title: 'Cảm xúc', key: 'postLikes', align: 'right', width: 86, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).posts.likes) },
        { title: 'Bình luận', key: 'postComments', align: 'right', width: 84, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).posts.comments) },
        { title: 'Chia sẻ', key: 'postShares', align: 'right', width: 84, render: (_: unknown, r: FanpageKpiRow) => fmt(splitKinds(r).posts.shares) },
      ],
    },
    { title: 'Follower mới', dataIndex: 'newFollowers', align: 'right', width: 96, render: fmt },
    {
      title: 'KPI',
      width: 210,
      render: (_, r) => {
        // Không chấm KPI ngày này (ngày nghỉ, chưa có reel, đang khởi động, nghi bị ẩn...): 1 nhãn, lý do ở tooltip.
        const ex = r.exempt ?? r.notStarted;
        if (ex)
          return (
            <Tooltip title={r.reason}>
              <Tag color={EXEMPT[ex].color}>{EXEMPT[ex].label}</Tag>
            </Tooltip>
          );
        if (!r.scanned) return <Tag>Chưa tính</Tag>;
        return (
          <Space orientation="vertical" size={2}>
            <Space size={4} wrap>
              <Tooltip title={`KPI Page: ${r.kpi.minClips} clip, mỗi clip ≥ ${fmt(r.kpi.minViews)} view`}>
                <Tag color={r.passed ? 'success' : 'error'}>{r.passed ? 'Đạt' : 'Chưa đạt'}</Tag>
              </Tooltip>
              {!r.isFinal && <Tag color="warning">tạm</Tag>}
              {report?.config.mode === 'page' && r.kpi.custom && <Tag color="blue">KPI riêng</Tag>}
              {(r.missingClips ?? 0) + (r.missingPosts ?? 0) > 0 && (
                <Tooltip title={`${r.missingClips ?? 0} clip / ${r.missingPosts ?? 0} bài đăng chưa có số cảm xúc / bình luận / chia sẻ. Bấm "Quét bù số liệu" ở thẻ Bot.`}>
                  <Tag color="warning">thiếu số liệu</Tag>
                </Tooltip>
              )}
            </Space>
            <Text type="secondary" style={{ fontSize: 12 }}>{r.reason}</Text>
          </Space>
        );
      },
    },
  ];

  const cfg = report?.config;
  const ruleText = !cfg
    ? ''
    : cfg.mode === 'page'
      ? `KPI riêng từng Page (Page không đặt riêng dùng mức chung ${cfg.all.minClips} clip, mỗi clip ≥ ${fmt(cfg.all.minViews)} view)`
      : `KPI chung cho mọi Page: tối thiểu ${cfg.all.minClips} clip, mỗi clip ≥ ${fmt(cfg.all.minViews)} view`
  const workText = cfg ? ` · Áp KPI: ${workDaysText(cfg.workDays)}` : '';

  return (
    <div style={{ padding: 24 }}>
      <Row justify="space-between" align="bottom" gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col>
          <Title level={4} style={{ margin: 0 }}>Báo cáo KPI Fanpage</Title>
          <Text type="secondary">
            {report
              ? `Khung giờ ${vnTime(report.window.start, true)} đến ${vnTime(report.window.end, true)} (giờ VN). Số liệu do bot quét Facebook tự động.`
              : 'Số liệu do bot quét Facebook tự động.'}
          </Text>
        </Col>
        <Col>
          <Space wrap>
            <KpiDateFilter info={datesQuery.data} value={selectedDate ?? report?.date} onChange={pickDate} loading={reportQuery.isFetching} />
            <Button icon={<ReloadOutlined />} onClick={() => { void datesQuery.refetch(); void reportQuery.refetch(); }} loading={reportQuery.isFetching}>
              Làm mới
            </Button>
            <Button icon={<DownloadOutlined />} onClick={() => setExportOpen(true)}>
              Xuất Excel
            </Button>
            {canManage && (
              <Button type="primary" icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
                Cài đặt KPI
              </Button>
            )}
          </Space>
        </Col>
      </Row>

      <BotPanel
        canManage={canManage}
        selectedDate={selectedDate ?? report?.date}
        currentKpiDate={datesQuery.data?.currentKpiDate}
        missing={report && report.date === (selectedDate ?? report.date) ? report.summary.missing : undefined}
      />

      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as 'daily' | 'growth' | 'weekly')}
        items={[
          { key: 'daily', label: <span><TableOutlined /> Báo cáo theo ngày</span> },
          { key: 'weekly', label: <span><CalendarOutlined /> Tổng kết tuần</span> },
          { key: 'growth', label: <span><LineChartOutlined /> Thống kê tăng trưởng</span> },
        ]}
      />

      {tab === 'growth' ? (
        <GrowthSection currentKpiDate={datesQuery.data?.currentKpiDate} />
      ) : tab === 'weekly' ? (
        <WeeklySection canManage={canManage} currentKpiDate={datesQuery.data?.currentKpiDate} selectedDate={selectedDate ?? report?.date} />
      ) : (
      <>

      {reportQuery.isError && <Alert type="error" showIcon title="Không tải được báo cáo" style={{ marginBottom: 16 }} />}

      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title={
                report?.summary.notStartedPages && !report.summary.dayOff ? (
                  <Tooltip title={`${report.summary.notStartedPages} Page không chấm KPI ngày này (chưa có reel, đang khởi động, nghi bị ẩn...) - không tính vào số Page.`}>
                    <span>Page đạt KPI ⓘ</span>
                  </Tooltip>
                ) : (
                  'Page đạt KPI'
                )
              }
              value={!report ? '—' : report.summary.dayOff ? 'Ngày nghỉ' : `${report.summary.passedPages}/${report.summary.pages}`}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Reels / Video" value={report?.summary.totalClips ?? '—'} suffix={report ? 'clip' : undefined} />
            {report && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                ≈ {fmt(report.summary.totalViews)} lượt xem
                {report.summary.reels ? ` · ${fmt(report.summary.reels.likes)} cảm xúc · ${fmt(report.summary.reels.comments)} bình luận · ${fmt(report.summary.reels.shares)} chia sẻ` : ''}
              </Text>
            )}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic
              title={
                <Tooltip title="Bài viết (ảnh / chữ / link): không có lượt xem, không tính KPI - thống kê riêng.">
                  <span>Bài viết ⓘ</span>
                </Tooltip>
              }
              value={report ? (report.summary.posts?.count ?? report.summary.totalPosts ?? 0) : '—'}
              suffix={report ? 'bài' : undefined}
            />
            {report?.summary.posts && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {fmt(report.summary.posts.likes)} cảm xúc · {fmt(report.summary.posts.comments)} bình luận · {fmt(report.summary.posts.shares)} chia sẻ
              </Text>
            )}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="Trạng thái" value={reportStatusText(report)} />
            {report?.summary.finalPages != null && (
              <Tooltip title="Độ tin cậy số liệu của ngày: số Page đã chốt / còn tạm tính / bot chưa quét (trong các Page có chấm KPI).">
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {reliabilityText(report.summary)}
                </Text>
              </Tooltip>
            )}
          </Card>
        </Col>
      </Row>

      <Card title="Bảng thống kê theo Page" styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '10px 16px' }}>
          <Space size={8} wrap>
            <Text type="secondary">{ruleText}{workText}</Text>
            <KpiLegend />
          </Space>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {/* Mobile: 5 lựa chọn dài hơn màn hình -> tự cuộn ngang (quy tắc .ant-segmented trong globals.css). */}
            <Segmented<RowFilter>
              size="small"
              value={statusFilter}
              onChange={setStatusFilter}
              options={ROW_FILTERS.map((f) => ({ value: f.value, label: `${f.label} (${(report?.rows ?? []).filter(f.match).length})` }))}
            />
            <Select
              size="small"
              allowClear
              showSearch
              placeholder="Người phụ trách"
              style={{ flex: '1 1 180px', minWidth: 0 }}
              value={ownerFilter}
              onChange={setOwnerFilter}
              options={[...new Set((report?.rows ?? []).flatMap((r) => r.ownerNames))].sort((a, b) => a.localeCompare(b, 'vi')).map((n) => ({ value: n, label: n }))}
            />
            <Input.Search size="small" allowClear placeholder="Tìm tên Page" style={{ flex: '1 1 200px', minWidth: 0 }} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <ResponsiveTable<FanpageKpiRow>
          rowKey="fanpageId"
          loading={reportQuery.isLoading}
          dataSource={filterRows(report?.rows ?? [], statusFilter, ownerFilter, search)}
          columns={columns}
          pagination={false}
          scroll={{ x: scrollXOf(columns, { extra: 48 }) }}
          mobileHeaderKey="page"
          mobileHideKeys={['date']}
          locale={{ emptyText: <Empty description="Chưa có Page Facebook nào trong module Fanpage" /> }}
          rowClassName={(r) => (focusPageId === r.fanpageId ? 'ant-table-row-selected' : '')}
          // Page chưa được quét ngày này (hoặc chưa có reel) -> làm mờ để thấy ngay Page nào số liệu chưa có.
          onRow={(r) => ({ style: r.scanned ? undefined : { opacity: 0.55 } })}
          expandable={{
            expandedRowKeys: expandedKeys,
            onExpandedRowsChange: (keys) => setExpandedKeys(keys as number[]),
            expandRowByClick: true,
            rowExpandable: (r) => r.clips.length > 0,
            expandedRowRender: (r) => {
              // Tách 2 bảng: Reels / Video (tính KPI) và Bài viết (thống kê riêng, không có lượt xem).
              const reels = r.clips.filter((c) => !isPostItem(c));
              const posts = r.clips.filter((c) => isPostItem(c));
              return (
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                  {reels.length > 0 && (
                    <div>
                      <Text strong>Reels / Video ({reels.length})</Text>
                      <ResponsiveTable<FanpageKpiClip> size="small" rowKey="externalId" columns={reelColumns} dataSource={reels} pagination={false} scroll={{ x: 760 }} />
                    </div>
                  )}
                  {posts.length > 0 && (
                    <div>
                      <Text strong>Bài viết ({posts.length})</Text>
                      <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>không có lượt xem, không tính KPI</Text>
                      <ResponsiveTable<FanpageKpiClip> size="small" rowKey="externalId" columns={postColumns} dataSource={posts} pagination={false} scroll={{ x: 640 }} />
                    </div>
                  )}
                </Space>
              );
            },
          }}
        />
        <div style={{ padding: '10px 16px' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Bấm vào một dòng để xem chi tiết từng clip / bài viết. Bài viết (ảnh, chữ, link) không có lượt xem và không tính KPI - được thống kê riêng ở nhóm cột &quot;Bài viết&quot;. Lượt xem Facebook chỉ hiện số làm tròn (ví dụ 1,8K), nên tổng lượt xem là số gần đúng.
            Follower mới cần dữ liệu của ngày trước để so sánh. Cảm xúc / bình luận / chia sẻ bot đọc trên trang từng reel; reel
            &quot;thiếu&quot; số liệu (quét bằng bot cũ) được cập nhật khi bấm &quot;Quét bù số liệu&quot;.
          </Text>
        </div>
      </Card>
      </>
      )}

      <KpiSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <KpiExportModal open={exportOpen} onClose={() => setExportOpen(false)} endDate={selectedDate ?? report?.date} />
    </div>
  );
}

// useSearchParams() bắt buộc bọc Suspense ở App Router (cùng cách fanpage/page.tsx).
export default function FanpageKpiReportPage() {
  return (
    <Suspense fallback={null}>
      <FanpageKpiReportPageContent />
    </Suspense>
  );
}
