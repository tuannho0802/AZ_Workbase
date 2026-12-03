'use client';

import { Typography } from 'antd';
import type { ReactNode } from 'react';
import { useIsMobile } from '@/lib/hooks/useIsMobile';

const { Title, Paragraph } = Typography;

/**
 * Header trang quản lý dùng chung: Tiêu đề + mô tả + nút (extra).
 * - Desktop: tiêu đề/mô tả bên trái, nút bên phải (như cũ).
 * - Mobile: xếp dọc; mô tả dài thu gọn 2 dòng kèm "Xem thêm"; nút giãn full chiều ngang
 *   (trước đây nút chen cạnh đoạn mô tả, làm mô tả bị bóp thành cột hẹp dài cả màn hình).
 */
export function PageHeader({ title, description, extra, level = 4 }: { title: ReactNode; description?: ReactNode; extra?: ReactNode; level?: 1 | 2 | 3 | 4 | 5 }) {
    const isMobile = useIsMobile();
    return (
        <div
            style={{
                display: 'flex',
                flexDirection: isMobile ? 'column' : 'row',
                justifyContent: 'space-between',
                alignItems: isMobile ? 'stretch' : 'center',
                gap: 12,
                marginBottom: 16,
            }}
        >
            <div style={{ minWidth: 0, flex: 1 }}>
                <Title level={level} style={{ margin: 0 }}>
                    {title}
                </Title>
                {description && (
                    <Paragraph
                        type="secondary"
                        style={{ margin: 0 }}
                        ellipsis={isMobile ? { rows: 2, expandable: 'collapsible', symbol: (open: boolean) => (open ? 'Thu gọn' : 'Xem thêm') } : false}
                    >
                        {description}
                    </Paragraph>
                )}
            </div>
            {extra && (
                <div
                    className={isMobile ? 'page-header-extra--mobile' : undefined}
                    // Mobile: lưới cột đều nhau -> 1 nút giãn đủ hàng, nhiều nút chia đều.
                    style={isMobile ? { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0, 1fr)', gap: 8 } : { display: 'flex', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}
                >
                    {extra}
                </div>
            )}
        </div>
    );
}
