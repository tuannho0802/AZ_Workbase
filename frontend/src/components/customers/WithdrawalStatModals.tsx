'use client';

import { useMemo } from 'react';
import { Alert, DatePicker, Modal, Space, Statistic, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import { MinusCircleOutlined, WalletOutlined } from '@ant-design/icons';
import { Tag } from '@/components/common/ThemedTag';
import type { Deposit, Withdrawal } from '@/lib/types/customer.types';
import { rangePresets } from './StatModals';
import { CustomerNameLink } from './CustomerNameLink';

const { RangePicker } = DatePicker;

/** BE chỉ trả tối đa chừng này dòng mỗi danh sách - đủ số này thì tổng trong Modal có thể thiếu. */
const ROW_CAP = 1000;

const fmtUsd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);

interface LedgerRow {
  key: string;
  kind: 'deposit' | 'withdrawal';
  date: string;
  amount: number;
  customerId?: number;
  customerName: string;
  salesName: string;
  broker?: string | null;
  note?: string | null;
  actor: string;
}

const toRow = (kind: LedgerRow['kind'], date: string, r: Deposit | Withdrawal): LedgerRow => {
  const customer = r.customer;
  return {
    key: `${kind}-${r.id}`,
    kind,
    date,
    amount: Number(r.amount),
    customerId: customer?.id,
    customerName: customer?.name || 'N/A',
    salesName: customer?.salesUser?.name?.trim() || customer?.salesUser?.email || 'N/A',
    broker: r.broker,
    note: r.note,
    actor: r.createdBy?.name?.trim() || r.createdBy?.email || '—',
  };
};

export interface WithdrawalStatModalsProps {
  /** 'withdrawal' = chỉ phiếu rút; 'net' = sổ gộp nạp + rút; null = đóng. */
  type: 'withdrawal' | 'net' | null;
  onClose: () => void;
  deposits?: Deposit[];
  withdrawals?: Withdrawal[];
  loading: boolean;
  dateRange: [Dayjs | null, Dayjs | null] | null;
  onDateRangeChange: (dates: [Dayjs | null, Dayjs | null] | null) => void;
  /** CLICK-DRAWER-01: bấm tên khách -> mở Drawer Chi tiết khách hàng. */
  onOpenCustomer?: (customerId: number) => void;
}

export const WithdrawalStatModals = ({
  type,
  onClose,
  deposits,
  withdrawals,
  loading,
  dateRange,
  onDateRangeChange,
  onOpenCustomer,
}: WithdrawalStatModalsProps) => {
  const isNet = type === 'net';

  const rows = useMemo(() => {
    const out = (withdrawals ?? []).map((w) => toRow('withdrawal', w.withdrawalDate, w));
    if (isNet) out.push(...(deposits ?? []).map((d) => toRow('deposit', d.depositDate, d)));
    return out.sort((a, b) => dayjs(b.date).valueOf() - dayjs(a.date).valueOf());
  }, [deposits, withdrawals, isNet]);

  const sum = (kind: LedgerRow['kind']) =>
    rows.filter((r) => r.kind === kind).reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
  const totalDeposit = sum('deposit');
  const totalWithdrawal = sum('withdrawal');
  const net = Math.round((totalDeposit - totalWithdrawal) * 100) / 100;
  const capped = (withdrawals?.length ?? 0) >= ROW_CAP || (isNet && (deposits?.length ?? 0) >= ROW_CAP);

  const columns: ColumnsType<LedgerRow> = [
    ...(isNet
      ? [
          {
            title: 'Loại',
            dataIndex: 'kind',
            filters: [
              { text: 'Nạp', value: 'deposit' },
              { text: 'Rút', value: 'withdrawal' },
            ],
            onFilter: (value: unknown, r: LedgerRow) => r.kind === value,
            render: (kind: LedgerRow['kind']) =>
              kind === 'deposit' ? <Tag color="green">Nạp</Tag> : <Tag color="orange">Rút</Tag>,
          },
        ]
      : []),
    {
      title: 'Khách hàng',
      dataIndex: 'customerName',
      render: (name: string, r) => <CustomerNameLink id={r.customerId} name={name} onOpen={onOpenCustomer} plain />,
    },
    {
      title: 'Số tiền',
      dataIndex: 'amount',
      sorter: (a, b) => a.amount - b.amount,
      render: (amount: number, r) => (
        <strong style={{ color: r.kind === 'deposit' ? '#389e0d' : '#d46b08' }}>
          {r.kind === 'withdrawal' ? '-' : ''}
          {fmtUsd(amount)}
        </strong>
      ),
    },
    {
      title: isNet ? 'Ngày' : 'Ngày rút',
      dataIndex: 'date',
      sorter: (a, b) => dayjs(a.date).valueOf() - dayjs(b.date).valueOf(),
      render: (d: string) => dayjs(d).format('DD/MM/YYYY'),
    },
    { title: 'Sales', dataIndex: 'salesName' },
    { title: 'Sàn', dataIndex: 'broker', ellipsis: true, width: 100, render: (v?: string) => v || '—' },
    { title: 'Ghi chú', dataIndex: 'note', ellipsis: true, width: 150, render: (v?: string) => v || '—' },
    { title: 'Người thực hiện', dataIndex: 'actor' },
  ];

  return (
    <Modal
      title={
        <span>
          {isNet ? (
            <WalletOutlined style={{ color: '#389e0d', marginRight: 8 }} />
          ) : (
            <MinusCircleOutlined style={{ color: '#d46b08', marginRight: 8 }} />
          )}
          {isNet ? 'Nạp thực: lịch sử nạp và rút' : 'Lịch sử rút tiền hệ thống'}
        </span>
      }
      open={type !== null}
      onCancel={onClose}
      footer={null}
      width={1100}
      destroyOnHidden
    >
      <Space wrap size="large" style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }}>
        <RangePicker
          presets={rangePresets}
          value={dateRange as [Dayjs, Dayjs] | null}
          onChange={(dates) => onDateRangeChange(dates as [Dayjs | null, Dayjs | null] | null)}
          placeholder={['Từ ngày', 'Đến ngày']}
          allowClear
        />
        <Space size="large" wrap>
          <Statistic title="Số giao dịch" value={rows.length} />
          {isNet && <Statistic title="Tổng nạp" value={fmtUsd(totalDeposit)} />}
          <Statistic title="Đã rút" value={fmtUsd(totalWithdrawal)} styles={{ content: { color: '#d46b08' } }} />
          {isNet && (
            <Statistic title="Nạp thực" value={fmtUsd(net)} styles={{ content: { color: net < 0 ? '#cf1322' : '#389e0d' } }} />
          )}
        </Space>
      </Space>

      {capped && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Chỉ hiển thị 1.000 giao dịch gần nhất nên tổng ở đây có thể thiếu. Hãy thu hẹp khoảng ngày."
        />
      )}

      <Table<LedgerRow>
        dataSource={rows}
        columns={columns}
        loading={loading}
        rowKey="key"
        size="middle"
        scroll={{ x: 800 }}
        pagination={{ pageSize: 15, showTotal: (t) => `Tổng ${t} giao dịch` }}
        locale={{ emptyText: 'Không có giao dịch nào trong khoảng thời gian này' }}
      />
    </Modal>
  );
};
