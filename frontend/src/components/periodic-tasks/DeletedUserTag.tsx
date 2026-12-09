import { Tooltip } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { CSSProperties } from 'react';

/**
 * Tag "Đã xoá" cạnh tên người phụ trách: Task này còn sót lại của User đã bị xoá (xoá mềm hoặc xoá cứng).
 * BE gắn cờ `primaryAssigneeDeleted` (xem `markDeletedAssignees`). Nền tô đậm (`solid`) để đọc được cả trên ô TÊN màu.
 */
export function DeletedUserTag({ style }: { style?: CSSProperties }) {
    return (
        <Tooltip title="Tài khoản người phụ trách đã bị xoá. Công việc này còn lại từ trước, có thể giao lại cho người khác.">
            <Tag color="error" variant="solid" style={{ margin: 0, fontSize: 10, lineHeight: '16px', padding: '0 4px', ...style }}>
                Đã xoá
            </Tag>
        </Tooltip>
    );
}
