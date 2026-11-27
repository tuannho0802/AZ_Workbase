'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Col, Form, InputNumber, Modal, Row, Segmented, Skeleton, Table, Typography } from 'antd';
import { fanpageKpiApi, type FanpageKpiSettings, type KpiMode, type KpiThreshold } from '@/lib/api/fanpage-kpi.api';

const { Text } = Typography;

type PersonDraft = { userId: number; name: string; minClips: number | null; minViews: number | null };
type Draft = { mode: KpiMode; all: KpiThreshold; persons: PersonDraft[] };

function toDraft(data: FanpageKpiSettings): Draft {
  return {
    mode: data.config.mode,
    all: data.config.all,
    persons: data.owners.map((o) => {
      const own = data.config.perUser[String(o.id)] ?? {};
      return { userId: o.id, name: o.name, minClips: own.minClips ?? null, minViews: own.minViews ?? null };
    }),
  };
}

export default function KpiSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['fanpage-kpi', 'settings'],
    queryFn: fanpageKpiApi.getSettings,
    enabled: open,
  });

  // Bản nháp khởi tạo từ dữ liệu server; `destroyOnHidden` + `key` bên dưới làm mới bản nháp mỗi lần mở.
  const [draft, setDraft] = useState<Draft | null>(null);
  const current = draft ?? (data ? toDraft(data) : null);
  const mode = current?.mode ?? 'all';
  const all = current?.all ?? { minClips: 3, minViews: 1000 };
  const persons = current?.persons ?? [];
  const update = (patch: Partial<Draft>) => current && setDraft({ ...current, ...patch });
  const setMode = (m: KpiMode) => update({ mode: m });
  const setAll = (fn: (a: KpiThreshold) => KpiThreshold) => update({ all: fn(all) });

  const save = useMutation({
    mutationFn: () =>
      fanpageKpiApi.updateSettings({
        mode,
        all,
        perUser: persons
          .filter((p) => p.minClips != null || p.minViews != null)
          .map((p) => ({ userId: p.userId, minClips: p.minClips ?? undefined, minViews: p.minViews ?? undefined })),
      }),
    onSuccess: () => {
      message.success('Đã lưu Cài đặt KPI');
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
      close();
    },
    onError: () => message.error('Lưu Cài đặt KPI thất bại'),
  });

  const setPerson = (userId: number, key: 'minClips' | 'minViews', value: number | null) =>
    update({ persons: persons.map((p) => (p.userId === userId ? { ...p, [key]: value } : p)) });

  const close = () => {
    setDraft(null);
    onClose();
  };

  return (
    <Modal
      title="Cài đặt KPI"
      open={open}
      onCancel={close}
      onOk={() => save.mutate()}
      okText="Lưu"
      cancelText="Hủy"
      confirmLoading={save.isPending}
      width={640}
      destroyOnHidden
    >
      {isLoading || !data ? (
        <Skeleton active />
      ) : (
        <Form layout="vertical">
          <Form.Item label="Cách áp dụng KPI">
            <Segmented<KpiMode>
              block
              value={mode}
              onChange={setMode}
              options={[
                { label: 'KPI chung cho tất cả', value: 'all' },
                { label: 'KPI riêng từng người', value: 'person' },
              ]}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label={mode === 'person' ? 'Mức chung: số clip tối thiểu' : 'Số clip tối thiểu mỗi ngày'}>
                <InputNumber min={0} precision={0} style={{ width: '100%' }} value={all.minClips}
                  onChange={(v) => setAll((a) => ({ ...a, minClips: v ?? 0 }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label={mode === 'person' ? 'Mức chung: view tối thiểu mỗi clip' : 'View tối thiểu mỗi clip'}>
                <InputNumber min={0} precision={0} step={100} style={{ width: '100%' }} value={all.minViews}
                  onChange={(v) => setAll((a) => ({ ...a, minViews: v ?? 0 }))} />
              </Form.Item>
            </Col>
          </Row>
          {mode === 'person' && (
            <>
              <Table<PersonDraft>
                size="small"
                rowKey="userId"
                pagination={false}
                dataSource={persons}
                locale={{ emptyText: 'Chưa có người phụ trách Page Facebook nào' }}
                columns={[
                  { title: 'Người phụ trách', dataIndex: 'name' },
                  {
                    title: 'Số clip tối thiểu',
                    width: 150,
                    render: (_, p) => (
                      <InputNumber min={0} precision={0} placeholder={`chung (${all.minClips})`} style={{ width: '100%' }}
                        value={p.minClips} onChange={(v) => setPerson(p.userId, 'minClips', v)} />
                    ),
                  },
                  {
                    title: 'View/clip tối thiểu',
                    width: 170,
                    render: (_, p) => (
                      <InputNumber min={0} precision={0} step={100} placeholder={`chung (${all.minViews})`} style={{ width: '100%' }}
                        value={p.minViews} onChange={(v) => setPerson(p.userId, 'minViews', v)} />
                    ),
                  },
                ]}
              />
              <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                Ô để trống sẽ dùng mức KPI chung. Người phụ trách tính theo người phụ trách chính của Page.
              </Text>
            </>
          )}
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            Page Đạt khi có đủ số clip tối thiểu, và mỗi clip được tính phải đạt mức view tối thiểu.
          </Text>
        </Form>
      )}
    </Modal>
  );
}
