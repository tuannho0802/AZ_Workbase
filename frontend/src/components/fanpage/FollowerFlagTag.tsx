import { Tooltip } from 'antd';
import { FlagOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { Tag } from '@/components/common/ThemedTag';
import type { FanpageFollowerWatch } from '@/lib/api/fanpage-kpi.api';
import { fmtNum } from '@/lib/utils/fanpageMetrics';

/** "Page 4 ngày tuổi (tạo 04/12/2026)". Chưa biết ngày tạo -> "Chưa rõ tuổi Page". */
export const pageAgeText = (w: Pick<FanpageFollowerWatch, 'ageDays' | 'pageCreatedDate'>): string =>
    w.pageCreatedDate ? `Page ${w.ageDays ?? 0} ngày tuổi (tạo ${dayjs(w.pageCreatedDate).format('DD/MM/YYYY')})` : 'Chưa rõ tuổi Page';

/** Cờ "Nghi ngờ" (follower đột biến / Page quá mới mà follower cao). Không có cờ -> không hiện gì. */
export function FollowerFlagTag({ watch }: { watch?: FanpageFollowerWatch }) {
    if (!watch?.flag) return null;
    const what = watch.flag === 'spike' ? `Follower đột biến: ${fmtNum(watch.from)} → ${fmtNum(watch.to)}.` : `Page còn mới mà đã có ${fmtNum(watch.to)} follower.`;
    const state = watch.flag !== 'spike' ? '' : watch.confirmedAt ? 'Bot đã kiểm tra lại, số vẫn như vậy.' : 'Bot sẽ tự kiểm tra lại khi rảnh.';
    return (
        <Tooltip title={[what, `${pageAgeText(watch)}.`, state, 'Menu ⋮ > “Xác minh & quét đè”: bot đọc lại, sửa số liệu và gỡ cờ.'].filter(Boolean).join(' ')}>
            <Tag color="error" icon={<FlagOutlined />} style={{ marginInlineEnd: 0 }}>
                Nghi ngờ
            </Tag>
        </Tooltip>
    );
}
