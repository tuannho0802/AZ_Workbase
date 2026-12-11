'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Badge, Button, Modal, Popconfirm, Select, Space, Table, Tooltip, Typography } from 'antd';
import { ClusterOutlined, DeleteOutlined, PartitionOutlined } from '@ant-design/icons';
import { fanpageKpiApi, type BotAgent, type BotFleet } from '@/lib/api/fanpage-kpi.api';
import { getApiErrorMessage, hasGlobalErrorToast } from '@/lib/utils/error-message.util';
import { vnClock } from './kpi-format';

const { Text } = Typography;

/** Tên hiển thị của 1 máy: tên tự đặt, không có thì tên máy Windows. */
export const agentLabel = (a: Pick<BotAgent, 'name' | 'host' | 'id' | 'legacy'>) =>
  a.name || a.host || (a.legacy ? 'Bot cũ' : a.id.slice(0, 6));

const STATUS: Record<BotAgent['status'], { badge: 'success' | 'processing' | 'default' | 'error' | 'warning'; text: string }> = {
  idle: { badge: 'success', text: 'Online · rảnh' },
  running: { badge: 'processing', text: 'Đang quét' },
  offline: { badge: 'error', text: 'Mất liên lạc' },
  stopped: { badge: 'default', text: 'Đã tắt' },
};

/** v1.2.1: phiên Facebook hỏng -> máy không được chia Page (web dồn sang máy khác). */
const FB_DEAD = new Set(['logged_out', 'checkpoint', 'missing']);
const FB_DEAD_TEXT: Record<string, string> = { logged_out: 'bị đăng xuất', checkpoint: 'bị bắt xác minh', missing: 'chưa đăng nhập' };

/**
 * v1.1.9 - CÁC MÁY (VPS) CHẠY BOT: tên (sửa được), trạng thái, số Page từng máy phụ trách + nút chia Page.
 * 1 máy: chỉ hiện để đặt tên; từ 2 máy: web tự chia Page (hoặc chia tay).
 */
export default function BotAgentsSection({ fleet, pagesTotal, canManage }: { fleet: BotFleet; pagesTotal?: number; canManage: boolean }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [assignOpen, setAssignOpen] = useState(false);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot'] });
    void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi', 'bot-agents'] });
  };
  const onError = (e: unknown, fallback: string) => {
    if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, fallback));
  };
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => fanpageKpiApi.renameBotAgent(id, name.trim() || null),
    onSuccess: () => {
      message.success('Đã đổi tên máy. Bot nhận tên mới ở lần liên lạc kế tiếp.');
      refresh();
    },
    onError: (e) => onError(e, 'Không đổi được tên máy'),
  });
  const forget = useMutation({
    mutationFn: (id: string) => fanpageKpiApi.forgetBotAgent(id),
    onSuccess: () => {
      message.success('Đã bỏ máy khỏi danh sách');
      refresh();
    },
    onError: (e) => onError(e, 'Không bỏ được máy'),
  });
  const rebalance = useMutation({
    mutationFn: (mode: 'even' | 'auto') => fanpageKpiApi.rebalanceBotPages(mode),
    onSuccess: (_d, mode) => {
      message.success(mode === 'auto' ? 'Đã chuyển về chia tự động' : 'Đã chia đều Page cho các máy đang chạy');
      refresh();
    },
    onError: (e) => onError(e, 'Không chia lại được'),
  });

  const agents = fleet.agents;
  const working = agents.filter((a) => a.active && !a.legacy);
  const legacyActive = agents.some((a) => a.active && a.legacy);
  const manualTotal = Object.keys(fleet.manual).length;
  const summary = !fleet.split
    ? working.length === 1
      ? `1 máy đang chạy - máy này quét tất cả ${pagesTotal ?? ''} Page. Bật thêm VPS (Tool v1.1.9) là web tự chia Page.`
      : 'Chưa có máy nào đang chạy.'
    : fleet.mode === 'auto'
      ? `${working.length} máy đang quét được - web TỰ CHIA đều Page; máy nào tắt (nút nguồn: ngay; mất liên lạc: sau 5 phút) hoặc hỏng phiên Facebook thì Page của máy đó tự dồn sang máy còn lại, máy đang quét hỏi lại web và quét nốt.`
      : `${working.length} máy đang chạy - ${manualTotal} Page gán tay, Page còn lại chia tự động. Máy được gán tắt / mất liên lạc quá 5 phút thì Page tạm dồn sang máy còn lại.`;

  const columns = [
    {
      title: 'Tên máy',
      key: 'name',
      render: (_: unknown, a: BotAgent) =>
        canManage && !a.legacy ? (
          <Text
            editable={{
              tooltip: 'Đổi tên máy (vd A4)',
              maxLength: 40,
              text: a.name ?? '',
              onChange: (v) => {
                if (v.trim() !== (a.name ?? '')) rename.mutate({ id: a.id, name: v });
              },
            }}
            strong
          >
            {agentLabel(a)}
          </Text>
        ) : (
          <Text strong>{agentLabel(a)}</Text>
        ),
    },
    {
      title: 'Máy · bản',
      key: 'host',
      render: (_: unknown, a: BotAgent) => (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {a.host ?? '—'} · v{a.version ?? '?'}
          {a.tabs ? ` · ${a.tabs} tab${a.ignoreRam ? ' (bỏ giới hạn RAM)' : ''}` : ''}
          {a.legacy ? ' · bot cũ (chưa chia Page được, cập nhật lên v1.1.9)' : ''}
        </Text>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      render: (_: unknown, a: BotAgent) => (
        <Tooltip title={`Liên lạc lần cuối ${vnClock(a.lastSeenAt, true)}${a.message ? ` · ${a.message}` : ''}`}>
          <Badge
            status={STATUS[a.status].badge}
            text={
              <Text style={{ fontSize: 12 }}>
                {STATUS[a.status].text}
                {a.status === 'running' && a.progress?.total ? ` ${Math.min(a.progress.done, a.progress.total)}/${a.progress.total} Page` : ''}
              </Text>
            }
          />
          {a.fbStatus && FB_DEAD.has(a.fbStatus) && a.status !== 'stopped' ? (
            <div>
              <Text type="danger" style={{ fontSize: 12 }}>
                Phiên Facebook {FB_DEAD_TEXT[a.fbStatus]} - Page đã dồn sang máy khác
              </Text>
            </div>
          ) : null}
        </Tooltip>
      ),
    },
    {
      title: 'Page phụ trách',
      key: 'pages',
      render: (_: unknown, a: BotAgent) =>
        a.legacy ? (
          <Text style={{ fontSize: 12 }}>Tất cả</Text>
        ) : (
          <Text style={{ fontSize: 12 }}>
            {a.pageCount}
            {pagesTotal != null ? `/${pagesTotal}` : ''}
            {a.manualCount ? ` (${a.manualCount} gán tay)` : ''}
            {!a.active && a.manualCount ? ' · đang tạm chuyển cho máy khác' : ''}
          </Text>
        ),
    },
    ...(canManage
      ? [
          {
            title: '',
            key: 'actions',
            width: 48,
            render: (_: unknown, a: BotAgent) =>
              a.online ? null : (
                <Popconfirm
                  title={`Bỏ máy ${agentLabel(a)} khỏi danh sách?`}
                  description="Dùng khi VPS này thôi chạy bot. Page gán tay cho máy này trở về chia tự động. Bot trên máy đó liên lạc lại thì sẽ hiện lại."
                  okText="Bỏ máy"
                  cancelText="Không"
                  onConfirm={() => forget.mutate(a.id)}
                >
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`Bỏ máy ${agentLabel(a)}`} />
                </Popconfirm>
              ),
          },
        ]
      : []),
  ];

  return (
    <div style={{ marginBottom: 12, padding: '8px 12px', border: '1px solid var(--ant-color-border-secondary, #f0f0f0)', borderRadius: 8 }}>
      <Space wrap style={{ width: '100%', justifyContent: 'space-between', marginBottom: 6 }}>
        <Space size={6}>
          <ClusterOutlined />
          <Text strong>Máy quét (VPS) · {agents.length} máy</Text>
        </Space>
        {canManage && (
          <Space wrap size={6}>
            <Popconfirm
              title="Chia đều lại Page cho các máy đang chạy?"
              description={`Gán cố định lần lượt từng Page cho ${working.length} máy (mỗi máy ~${working.length ? Math.ceil((pagesTotal ?? 0) / working.length) : 0} Page). Có hiệu lực từ lượt quét kế tiếp.`}
              okText="Chia đều"
              cancelText="Không"
              disabled={working.length < 2}
              onConfirm={() => rebalance.mutate('even')}
            >
              <Tooltip title={working.length < 2 ? 'Cần ít nhất 2 máy đang chạy Tool v1.1.9' : undefined}>
                <Button size="small" icon={<PartitionOutlined />} disabled={working.length < 2} loading={rebalance.isPending && rebalance.variables === 'even'}>
                  Chia đều lại
                </Button>
              </Tooltip>
            </Popconfirm>
            {fleet.mode === 'manual' && (
              <Popconfirm
                title="Bỏ hết gán tay, để các máy tự chia?"
                okText="Chia tự động"
                cancelText="Không"
                onConfirm={() => rebalance.mutate('auto')}
              >
                <Button size="small" loading={rebalance.isPending && rebalance.variables === 'auto'}>
                  Chia tự động
                </Button>
              </Popconfirm>
            )}
            <Button size="small" onClick={() => setAssignOpen(true)} disabled={working.length < 2 && !manualTotal}>
              Gán Page cho máy
            </Button>
          </Space>
        )}
      </Space>
      <div style={{ marginBottom: 6 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {summary}
          {legacyActive && working.length > 0 ? ' Có máy chạy bot cũ (< v1.1.9) vẫn quét TẤT CẢ Page - cập nhật máy đó để chia.' : ''}
        </Text>
      </div>
      <Table<BotAgent> size="small" rowKey="id" pagination={false} columns={columns} dataSource={agents} scroll={{ x: 'max-content' }} />
      {assignOpen && <AssignModal onClose={() => setAssignOpen(false)} onSaved={refresh} />}
    </div>
  );
}

/** Hộp gán từng Page cho 1 máy ("Tự động" = để web chia). */
function AssignModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const query = useQuery({ queryKey: ['fanpage-kpi', 'bot-agents'], queryFn: fanpageKpiApi.getBotAgents });
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const data = query.data;
  const save = useMutation({
    mutationFn: () =>
      fanpageKpiApi.assignBotPages(Object.entries(draft).map(([id, agentId]) => ({ fanpageId: Number(id), agentId }))),
    onSuccess: () => {
      message.success('Đã lưu cách chia Page. Có hiệu lực từ lượt quét kế tiếp.');
      onSaved();
      onClose();
    },
    onError: (e) => {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Không lưu được'));
    },
  });
  const options = useMemo(
    () => [
      { value: '', label: 'Tự động' },
      ...(data?.agents ?? []).filter((a) => !a.legacy).map((a) => ({ value: a.id, label: `${agentLabel(a)}${a.active ? '' : ' (đang tắt)'}` })),
    ],
    [data],
  );
  const nameOf = (id?: string) => {
    const a = data?.agents.find((x) => x.id === id);
    return a ? agentLabel(a) : '—';
  };
  return (
    <Modal
      open
      title="Gán Page cho máy (VPS)"
      onCancel={onClose}
      onOk={() => save.mutate()}
      okText={`Lưu${Object.keys(draft).length ? ` (${Object.keys(draft).length} thay đổi)` : ''}`}
      okButtonProps={{ disabled: !Object.keys(draft).length, loading: save.isPending }}
      cancelText="Đóng"
      width={640}
    >
      <Text type="secondary" style={{ fontSize: 12 }}>
        &quot;Tự động&quot; = web chia đều cho các máy đang chạy. Page gán cho 1 máy chỉ máy đó quét; máy đó tắt / mất liên lạc quá 5 phút thì Page tạm dồn sang máy còn lại.
      </Text>
      <Table<{ id: number; name: string }>
        style={{ marginTop: 8 }}
        size="small"
        rowKey="id"
        loading={query.isLoading}
        pagination={false}
        scroll={{ y: 420 }}
        dataSource={data?.pages ?? []}
        columns={[
          { title: 'Page', dataIndex: 'name', key: 'name' },
          {
            title: 'Đang quét bởi',
            key: 'now',
            width: 120,
            render: (_, p) => <Text type="secondary" style={{ fontSize: 12 }}>{nameOf(data?.assignments[String(p.id)])}</Text>,
          },
          {
            title: 'Gán cho',
            key: 'agent',
            width: 170,
            render: (_, p) => {
              const key = String(p.id);
              const value = key in draft ? (draft[key] ?? '') : (data?.manual[key] ?? '');
              return (
                <Select
                  size="small"
                  style={{ width: 160 }}
                  value={value}
                  options={options}
                  aria-label={`Gán ${p.name} cho máy`}
                  onChange={(v: string) =>
                    setDraft((d) => {
                      const next = { ...d };
                      if ((data?.manual[key] ?? '') === v) delete next[key];
                      else next[key] = v || null;
                      return next;
                    })
                  }
                />
              );
            },
          },
        ]}
      />
    </Modal>
  );
}
