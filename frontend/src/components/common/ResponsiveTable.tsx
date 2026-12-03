'use client';

import { Pagination, Space, Table, type TableProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Key, ReactNode } from 'react';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { MobileRecordList } from './MobileRecordList';

/**
 * Thay thế trực tiếp cho `<Table>` của antd: desktop vẫn là bảng y nguyên, MOBILE tự chuyển sang danh sách thẻ
 * (`MobileRecordList`) dựng từ cùng `columns` - không còn bảng nhiều cột phải cuộn ngang/bị bóp chữ.
 * Hỗ trợ sẵn: cột nhóm (children), `expandable.expandedRowRender` (nút "Xem chi tiết" trong thẻ),
 * `pagination.pageSize`, `onRow().onClick` (bấm thẻ), `locale.emptyText`.
 * Tuỳ chỉnh thẻ qua các prop `mobile*`.
 */
export type ResponsiveTableProps<T> = TableProps<T> & {
    mobileHeaderKey?: string;
    mobileSubKey?: string;
    mobileHideKeys?: string[];
    mobileActionKey?: string;
    mobileRenderActions?: (record: T) => ReactNode;
    mobileRenderExtra?: (record: T) => ReactNode;
    /** `true` = luôn dùng bảng kể cả mobile (vd bảng ma trận ngày). */
    forceTable?: boolean;
};

export function ResponsiveTable<T extends object>(props: ResponsiveTableProps<T>) {
    const {
        mobileHeaderKey,
        mobileSubKey,
        mobileHideKeys,
        mobileActionKey,
        mobileRenderActions,
        mobileRenderExtra,
        forceTable,
        ...tableProps
    } = props;
    const isMobile = useIsMobile();
    if (!isMobile || forceTable) return <Table<T> {...tableProps} />;

    const { rowKey = 'key', columns, dataSource, loading, pagination, onRow, expandable, locale, onChange } = tableProps;
    const keyFn = (r: T): Key =>
        typeof rowKey === 'function' ? (rowKey(r) as Key) : ((r as Record<string, unknown>)[rowKey as string] as Key);
    const pg = pagination && typeof pagination === 'object' ? pagination : undefined;
    // Phân trang phía SERVER (dataSource chỉ là 1 trang, `total` lớn hơn): không cắt client, hiện Pagination gọi lại
    // đúng `pagination.onChange` + `onChange` của bảng như khi bấm trang trên desktop.
    const serverPaged = !!pg && typeof pg.total === 'number' && pg.total > (dataSource?.length ?? 0);
    const pageSize = serverPaged ? undefined : pg?.pageSize;
    const emptyText = locale?.emptyText;
    const onCardClick = onRow
        ? (r: T) => {
              const handlers = onRow(r, (dataSource ?? []).indexOf(r));
              handlers?.onClick?.({ stopPropagation() {}, preventDefault() {} } as never);
          }
        : undefined;
    const first = (dataSource ?? [])[0];
    const hasClick = !!onCardClick && first !== undefined && !!onRow?.(first, 0)?.onClick;

    const list = (
        <MobileRecordList<T>
            columns={(columns ?? []) as ColumnsType<T>}
            dataSource={[...(dataSource ?? [])]}
            rowKey={keyFn}
            loading={typeof loading === 'object' ? !!loading.spinning : !!loading}
            headerKey={mobileHeaderKey}
            subKey={mobileSubKey}
            hideKeys={mobileHideKeys}
            actionKey={mobileActionKey}
            renderActions={mobileRenderActions}
            renderExtra={mobileRenderExtra}
            emptyText={typeof emptyText === 'function' ? undefined : (emptyText as ReactNode) ?? undefined}
            pageSize={pageSize}
            onCardClick={hasClick ? onCardClick : undefined}
            renderExpanded={expandable?.expandedRowRender ? (r, i) => expandable.expandedRowRender!(r, i, 0, true) : undefined}
            rowExpandable={expandable?.rowExpandable}
        />
    );
    if (!serverPaged || !pg) return list;
    return (
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            {list}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
                <Pagination
                    simple
                    current={pg.current}
                    pageSize={pg.pageSize}
                    total={pg.total}
                    onChange={(current, size) => {
                        pg.onChange?.(current, size);
                        onChange?.({ ...pg, current, pageSize: size }, {}, [], { action: 'paginate', currentDataSource: [...(dataSource ?? [])] });
                    }}
                />
            </div>
        </Space>
    );
}
