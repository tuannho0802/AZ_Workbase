import { Tag } from '@/components/common/ThemedTag';
import { TeamOutlined } from '@ant-design/icons';
import type { FanpageTeamChip } from '@/lib/api/fanpages.api';

/**
 * Tag Team Fanpage theo màu cấu hình của team (cùng kiểu `PlatformTag` / `HealthTag`). `team = null` -> "Chưa có team" (xám).
 * Dùng chung ở danh sách Page, bộ lọc, modal Team và khối So sánh Team để màu luôn khớp nhau.
 */
export function TeamTag({ team, style }: { team: Pick<FanpageTeamChip, 'name' | 'color'> | null; style?: React.CSSProperties }) {
    if (!team) return <Tag style={style}>Chưa có team</Tag>;
    return (
        <Tag color={team.color} icon={<TeamOutlined />} style={style}>
            {team.name}
        </Tag>
    );
}
