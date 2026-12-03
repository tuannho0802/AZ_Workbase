'use client';

import { Card, Empty, Pagination, Space, Typography, theme } from 'antd';
import type { ColumnsType, ColumnType } from 'antd/es/table';
import { useState, type Key, type ReactNode } from 'react';

const { Text } = Typography;

/**
 * Bản MOBILE dùng chung cho các bảng antd: tự dựng mỗi dòng thành 1 thẻ từ CHÍNH `columns` của bảng desktop
 * (cùng `title` + `render`), nên không phải viết lại cách hiển thị từng cột.
 *
 * - Cột `headerKey` (mặc định cột đầu tiên) làm tiêu đề thẻ; `subKey` (tuỳ chọn) đặt cạnh tiêu đề bên phải.
 * - Các cột còn lại thành từng dòng "Nhãn ........ Giá trị". Cột trong `hideKeys` bị bỏ qua.
 * - Cột thao tác (`actionKey`, mặc định 'action') hiển thị thành hàng nút cuối thẻ (lưới 2 cột `.m-card-actions`);
 *   có thể truyền `renderActions` để tự dựng nút to rõ hơn thay vì dùng render của bảng.
 */
export interface MobileRecordListProps<T> {
    columns: ColumnsType<T>;
    dataSource: T[];
    rowKey: keyof T | ((r: T) => Key);
    loading?: boolean;
    headerKey?: string;
    subKey?: string;
    hideKeys?: string[];
    actionKey?: string;
    renderActions?: (record: T) => ReactNode;
    /** Thêm nội dung riêng dưới tiêu đề (vd mô tả). */
    renderExtra?: (record: T) => ReactNode;
    emptyText?: ReactNode;
    /** Số thẻ mỗi trang - không truyền = hiện hết. */
    pageSize?: number;
    /** Bấm vào thẻ (vd mở chi tiết) - nút trong hàng thao tác nên tự `stopPropagation`. */
    onCardClick?: (record: T) => void;
}

const colKey = <T,>(c: ColumnType<T>, i: number): string =>
    String(c.key ?? (Array.isArray(c.dataIndex) ? c.dataIndex.join('.') : c.dataIndex) ?? i);

function cellValue<T>(c: ColumnType<T>, record: T, index: number): ReactNode {
    const di = c.dataIndex;
    let raw: unknown = undefined;
    if (Array.isArray(di)) raw = di.reduce<unknown>((o, k) => (o == null ? o : (o as Record<string, unknown>)[k as string]), record as unknown);
    else if (di != null) raw = (record as unknown as Record<string, unknown>)[di as string];
    if (c.render) {
        const out = c.render(raw, record, index);
        // render có thể trả `{ children, props }` (rowSpan) - lấy phần children.
        if (out && typeof out === 'object' && 'children' in (out as object) && 'props' in (out as object)) return (out as { children: ReactNode }).children;
        return out as ReactNode;
    }
    return raw == null || raw === '' ? <Text type="secondary">-</Text> : (raw as ReactNode);
}

export function MobileRecordList<T>({
    columns,
    dataSource,
    rowKey,
    loading,
    headerKey,
    subKey,
    hideKeys = [],
    actionKey = 'action',
    renderActions,
    renderExtra,
    emptyText = 'Không có dữ liệu',
    pageSize,
    onCardClick,
}: MobileRecordListProps<T>) {
    const { token } = theme.useToken();
    const [page, setPage] = useState(1);
    const cols = (columns as ColumnType<T>[]).map((c, i) => ({ c, k: colKey(c, i) }));
    const head = cols.find((x) => x.k === (headerKey ?? cols[0]?.k));
    const sub = subKey ? cols.find((x) => x.k === subKey) : undefined;
    const action = cols.find((x) => x.k === actionKey);
    const body = cols.filter((x) => x !== head && x !== sub && x !== action && !hideKeys.includes(x.k));
    const keyOf = (r: T): Key => (typeof rowKey === 'function' ? rowKey(r) : (r[rowKey] as unknown as Key));

    if (loading && dataSource.length === 0) return <Card loading size="small" />;
    if (dataSource.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />;

    const shown = pageSize ? dataSource.slice((page - 1) * pageSize, page * pageSize) : dataSource;
    return (
        <Space orientation="vertical" size={10} style={{ width: '100%' }}>
            {shown.map((record, idx) => {
                const actions = renderActions ? renderActions(record) : action ? cellValue(action.c, record, idx) : null;
                return (
                    <Card
                        key={keyOf(record)}
                        size="small"
                        styles={{ body: { padding: '10px 12px' } }}
                        hoverable={!!onCardClick}
                        onClick={onCardClick ? () => onCardClick(record) : undefined}
                    >
                        {(head || sub) && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                                <div style={{ minWidth: 0, fontWeight: 600 }}>{head ? cellValue(head.c, record, idx) : null}</div>
                                {sub && <div style={{ flexShrink: 0 }}>{cellValue(sub.c, record, idx)}</div>}
                            </div>
                        )}
                        {renderExtra?.(record)}
                        {body.map(({ c, k }) => (
                            <div
                                key={k}
                                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '4px 0', borderTop: `1px dashed ${token.colorBorderSecondary}` }}
                            >
                                <Text type="secondary" style={{ fontSize: 12, flexShrink: 0, maxWidth: '45%' }}>
                                    {c.title as ReactNode}
                                </Text>
                                <div style={{ flex: '1 1 auto', textAlign: 'right', minWidth: 0, wordBreak: 'break-word' }}>{cellValue(c, record, idx)}</div>
                            </div>
                        ))}
                        {actions ? (
                            <div className="m-card-actions m-card-actions--fill" style={{ marginTop: 8 }}>
                                {actions}
                            </div>
                        ) : null}
                    </Card>
                );
            })}
            {pageSize && dataSource.length > pageSize ? (
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Pagination simple current={page} pageSize={pageSize} total={dataSource.length} onChange={setPage} />
                </div>
            ) : null}
        </Space>
    );
}
