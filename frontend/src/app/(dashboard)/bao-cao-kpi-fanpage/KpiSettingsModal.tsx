'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Checkbox, Col, Form, Input, InputNumber, Modal, Row, Segmented, Skeleton, Table, Typography } from 'antd';
import { WEEKDAY_LABEL } from './kpi-format';
import { SearchOutlined } from '@ant-design/icons';
import { fanpageKpiApi, type FanpageKpiSettings, type KpiMode, type KpiThreshold } from '@/lib/api/fanpage-kpi.api';

const { Text } = Typography;

type PageDraft = { fanpageId: number; name: string; ownerName: string | null; minClips: number | null; minViews: number | null };
type Draft = { mode: KpiMode; all: KpiThreshold; pages: PageDraft[]; workDays: number[] };

function toDraft(data: FanpageKpiSettings): Draft {
  return {
    mode: data.config.mode,
    all: data.config.all,
    workDays: data.config.workDays?.length ? data.config.workDays : [1, 2, 3, 4, 5],
    pages: data.pages.map((p) => {
      // Chưa có mức riêng nhưng đang kế thừa cấu hình cũ theo người -> điền sẵn để lưu lại không bị mất.
      const own = p.custom ?? (p.effective.custom ? p.effective : {});
      return { fanpageId: p.id, name: p.name, ownerName: p.ownerName, minClips: own.minClips ?? null, minViews: own.minViews ?? null };
    }),
  };
}

/** Cài đặt KPI: chung cho mọi Page, hoặc riêng TỪNG PAGE (ô trống = dùng mức chung). */
export default function KpiSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['fanpage-kpi', 'settings'],
    queryFn: fanpageKpiApi.getSettings,
    enabled: open,
  });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState('');
  const current = draft ?? (data ? toDraft(data) : null);
  const mode = current?.mode ?? 'all';
  const all = current?.all ?? { minClips: 3, minViews: 1000 };
  const pages = useMemo(() => current?.pages ?? [], [current]);
  const update = (patch: Partial<Draft>) => current && setDraft({ ...current, ...patch });
  const setAll = (fn: (a: KpiThreshold) => KpiThreshold) => update({ all: fn(all) });
  const setPage = (fanpageId: number, key: 'minClips' | 'minViews', value: number | null) =>
    update({ pages: pages.map((p) => (p.fanpageId === fanpageId ? { ...p, [key]: value } : p)) });

  const visiblePages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? pages.filter((p) => p.name.toLowerCase().includes(q) || (p.ownerName ?? '').toLowerCase().includes(q)) : pages;
  }, [pages, search]);

  const close = () => {
    setDraft(null);
    setSearch('');
    onClose();
  };

  const save = useMutation({
    mutationFn: () =>
      fanpageKpiApi.updateSettings({
        mode,
        all,
        workDays: current?.workDays ?? [1, 2, 3, 4, 5],
        perPage: pages
          .filter((p) => p.minClips != null || p.minViews != null)
          .map((p) => ({ fanpageId: p.fanpageId, minClips: p.minClips ?? undefined, minViews: p.minViews ?? undefined })),
      }),
    onSuccess: () => {
      message.success('Đã lưu Cài đặt KPI');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
      close();
    },
    onError: () => message.error('Lưu Cài đặt KPI thất bại'),
  });

  return (
    <Modal
      title="Cài đặt KPI"
      open={open}
      onCancel={close}
      onOk={() => save.mutate()}
      okText="Lưu"
      cancelText="Hủy"
      confirmLoading={save.isPending}
      width={720}
      destroyOnHidden
    >
      {isLoading || !data ? (
        <Skeleton active />
      ) : (
        <Form layout="vertical">
          <Form.Item
            label="Ngày áp KPI"
            extra="Ngày không chọn = Ngày nghỉ: vẫn ghi số liệu nhưng không chấm Đạt / Chưa đạt, không tính vào tỷ lệ đạt."
          >
            <Checkbox.Group
              value={current?.workDays ?? [1, 2, 3, 4, 5]}
              onChange={(v) => v.length && update({ workDays: (v as number[]).slice().sort() })}
              options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: WEEKDAY_LABEL[d] }))}
            />
          </Form.Item>
          <Form.Item label="Cách áp dụng KPI">
            <Segmented<KpiMode>
              block
              value={mode}
              onChange={(m) => update({ mode: m })}
              options={[
                { label: 'KPI chung cho mọi Page', value: 'all' },
                { label: 'KPI riêng từng Page', value: 'page' },
              ]}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label={mode === 'page' ? 'Mức chung: số clip tối thiểu mỗi ngày' : 'Số clip tối thiểu mỗi ngày'}>
                <InputNumber min={0} precision={0} style={{ width: '100%' }} value={all.minClips}
                  onChange={(v) => setAll((a) => ({ ...a, minClips: v ?? 0 }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label={mode === 'page' ? 'Mức chung: view tối thiểu mỗi clip' : 'View tối thiểu mỗi clip'}>
                <InputNumber min={0} precision={0} step={100} style={{ width: '100%' }} value={all.minViews}
                  onChange={(v) => setAll((a) => ({ ...a, minViews: v ?? 0 }))} />
              </Form.Item>
            </Col>
          </Row>
          {mode === 'page' && (
            <>
              {pages.length > 8 && (
                <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm Page hoặc người phụ trách" value={search}
                  onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 8 }} />
              )}
              <Table<PageDraft>
                size="small"
                rowKey="fanpageId"
                pagination={false}
                scroll={{ y: 320 }}
                dataSource={visiblePages}
                locale={{ emptyText: 'Chưa có Page Facebook nào trong module Fanpage' }}
                columns={[
                  {
                    title: 'Page',
                    render: (_, p) => (
                      <div>
                        <div>{p.name}</div>
                        {p.ownerName && <Text type="secondary" style={{ fontSize: 12 }}>Phụ trách: {p.ownerName}</Text>}
                      </div>
                    ),
                  },
                  {
                    title: 'Số clip tối thiểu',
                    width: 150,
                    render: (_, p) => (
                      <InputNumber min={0} precision={0} placeholder={`chung (${all.minClips})`} style={{ width: '100%' }}
                        value={p.minClips} onChange={(v) => setPage(p.fanpageId, 'minClips', v)} />
                    ),
                  },
                  {
                    title: 'View/clip tối thiểu',
                    width: 170,
                    render: (_, p) => (
                      <InputNumber min={0} precision={0} step={100} placeholder={`chung (${all.minViews})`} style={{ width: '100%' }}
                        value={p.minViews} onChange={(v) => setPage(p.fanpageId, 'minViews', v)} />
                    ),
                  },
                ]}
              />
              <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                Ô để trống sẽ dùng mức KPI chung. KPI tính riêng cho từng Page, không phụ thuộc người phụ trách.
              </Text>
            </>
          )}
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            Page Đạt khi trong ngày KPI có đủ số clip tối thiểu, và mỗi clip được tính phải đạt mức view tối thiểu.
          </Text>
        </Form>
      )}
    </Modal>
  );
}
