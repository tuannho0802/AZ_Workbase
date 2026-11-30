'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Row, Select, Space, Statistic, Table, Tag, Typography } from 'antd';
import { ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useAuthStore } from '@/lib/stores/auth.store';
import { fanpageKpiApi, type FanpageKpiClip, type FanpageKpiRow } from '@/lib/api/fanpage-kpi.api';
import KpiSettingsModal from './KpiSettingsModal';
import BotPanel from './BotPanel';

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
  {
    title: 'Tiêu đề clip',
    dataIndex: 'title',
    render: (t: string | null, c) => (c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{t || c.externalId}</a> : t || c.externalId),
  },
  { title: 'Lượt xem', dataIndex: 'views', align: 'right', width: 100, render: (v: number, c) => c.viewsText ?? fmt(v) },
  { title: 'Thích', dataIndex: 'likes', align: 'right', width: 80, render: fmt },
  { title: 'Bình luận', dataIndex: 'comments', align: 'right', width: 90, render: fmt },
  {
    title: 'So với KPI',
    dataIndex: 'meetsViews',
    width: 120,
    render: (ok: boolean) => (ok ? <Text type="success">✓ Đủ view</Text> : <Text type="danger">✗ Thiếu view</Text>),
  },
];

export default function FanpageKpiReportPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const allowed = user?.role === 'admin';
  const [date, setDate] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Chỉ là lớp ẩn UI - chặn thật ở BE (AdminRoleGuard trên /fanpage-kpi/*).
  useEffect(() => {
    if (user && !allowed) router.replace('/');
  }, [user, allowed, router]);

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

  const dateOptions = useMemo(() => {
    const list = datesQuery.data?.dates ?? [];
    const current = datesQuery.data?.currentKpiDate;
    const all = current && !list.some((d) => d.date === current) ? [{ date: current, isFinal: false }, ...list] : list;
    return all.map((d) => ({ value: d.date, label: `${dmy(d.date)}${d.isFinal ? '' : ' (tạm tính)'}` }));
  }, [datesQuery.data]);

  if (!allowed) return null;

  const columns: ColumnsType<FanpageKpiRow> = [
    { title: 'Ngày', width: 64, render: () => (report ? dmy(report.date) : '') },
    { title: 'Người phụ trách', dataIndex: 'ownerNames', width: 150, render: (n: string[]) => n.join(', ') || '—' },
    {
      title: 'Link Page',
      dataIndex: 'pageName',
      width: 150,
      render: (name: string, r) => <a href={r.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{name}</a>,
    },
    { title: 'Số lượng clip', dataIndex: 'clipCount', align: 'right', width: 96, render: fmt },
    { title: 'Lượt xem', dataIndex: 'totalViews', align: 'right', width: 96, render: fmt },
    { title: 'Lượt thích', dataIndex: 'totalLikes', align: 'right', width: 96, render: fmt },
    { title: 'Lượt bình luận', dataIndex: 'totalComments', align: 'right', width: 96, render: fmt },
    { title: 'Follower mới', dataIndex: 'newFollowers', align: 'right', width: 96, render: fmt },
    {
      title: 'KPI',
      width: 210,
      render: (_, r) =>
        !r.scanned ? (
          <Tag>Chưa quét</Tag>
        ) : (
          <Space orientation="vertical" size={2}>
            <Space size={4} wrap>
              <Tag color={r.passed ? 'success' : 'error'}>{r.passed ? 'Đạt' : 'Chưa đạt'}</Tag>
              {!r.isFinal && <Tag color="warning">tạm</Tag>}
              {report?.config.mode === 'person' && r.kpi.custom && <Tag color="blue">KPI riêng</Tag>}
            </Space>
            <Text type="secondary" style={{ fontSize: 12 }}>{r.reason}</Text>
          </Space>
        ),
    },
  ];

  const cfg = report?.config;
  const ruleText = !cfg
    ? ''
    : cfg.mode === 'person'
      ? `KPI riêng từng người (mức chung ${cfg.all.minClips} clip, ≥ ${fmt(cfg.all.minViews)} view)`
      : `KPI chung: tối thiểu ${cfg.all.minClips} clip, mỗi clip ≥ ${fmt(cfg.all.minViews)} view`;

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
            <Select
              style={{ minWidth: 170 }}
              placeholder="Chọn ngày"
              value={selectedDate ?? report?.date}
              options={dateOptions}
              onChange={setDate}
              loading={datesQuery.isLoading}
            />
            <Button icon={<ReloadOutlined />} onClick={() => { void datesQuery.refetch(); void reportQuery.refetch(); }} loading={reportQuery.isFetching}>
              Làm mới
            </Button>
            <Button type="primary" icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
              Cài đặt KPI
            </Button>
          </Space>
        </Col>
      </Row>

      <BotPanel />

      {reportQuery.isError && <Alert type="error" showIcon title="Không tải được báo cáo" style={{ marginBottom: 16 }} />}

      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Page đạt KPI" value={report ? `${report.summary.passedPages}/${report.summary.pages}` : '—'} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Tổng số clip" value={report?.summary.totalClips ?? '—'} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Tổng lượt xem (≈)" value={report ? fmt(report.summary.totalViews) : '—'} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Trạng thái" value={!report ? '—' : report.isFinal ? 'Đã chốt' : 'Tạm tính'} /></Card></Col>
      </Row>

      <Card title="Bảng thống kê theo Page" styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '10px 16px' }}>
          <Text type="secondary">{ruleText}</Text>
        </div>
        <Table<FanpageKpiRow>
          rowKey="fanpageId"
          loading={reportQuery.isLoading}
          dataSource={report?.rows ?? []}
          columns={columns}
          pagination={false}
          scroll={{ x: 1080 }}
          locale={{ emptyText: <Empty description="Chưa có Page Facebook nào trong module Fanpage" /> }}
          expandable={{
            expandRowByClick: true,
            rowExpandable: (r) => r.clips.length > 0,
            expandedRowRender: (r) => (
              <Table<FanpageKpiClip> size="small" rowKey="externalId" columns={clipColumns} dataSource={r.clips} pagination={false} scroll={{ x: 700 }} />
            ),
          }}
        />
        <div style={{ padding: '10px 16px' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Bấm vào một dòng để xem chi tiết từng clip. Lượt xem Facebook chỉ hiện số làm tròn (ví dụ 1,8K), nên tổng lượt xem là số gần đúng.
            Follower mới cần dữ liệu của ngày trước để so sánh.
          </Text>
        </div>
      </Card>

      <KpiSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
