import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FANPAGE_HEATMAP_MAX_WEEKS, FANPAGE_STATS_MAX_COMPARE, METRIC_MAX_VALUE } from '../helpers/fanpage-metrics.helper';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = 'Ngày phải có dạng YYYY-MM-DD';

/** `?pageIds=1,2,3` hoặc `?pageIds=1&pageIds=2` -> [1,2,3]. Chuỗi rỗng -> []. */
const toIdArray = ({ value }: { value: unknown }): unknown => {
    if (value === undefined || value === null) return undefined;
    const parts = (Array.isArray(value) ? value : String(value).split(',')).map((s) => String(s).trim()).filter((s) => s !== '');
    return parts.map(Number);
};

export class SnapshotListQueryDto {
    @ApiPropertyOptional({ example: '2026-08-01' })
    @IsOptional()
    @Matches(DATE_RE, { message: DATE_MSG })
    from?: string;

    @ApiPropertyOptional({ example: '2026-11-12' })
    @IsOptional()
    @Matches(DATE_RE, { message: DATE_MSG })
    to?: string;
}

export class SetTargetDto {
    @ApiProperty({ nullable: true, description: 'Follower muốn TĂNG THÊM trong tháng. null = bỏ mục tiêu tháng này.' })
    @ValidateIf((_o, v) => v !== null)
    @IsInt({ message: 'Mục tiêu phải là số nguyên' })
    @Min(0, { message: 'Mục tiêu không được âm' })
    @Max(METRIC_MAX_VALUE, { message: 'Mục tiêu quá lớn' })
    targetFollowerGain: number | null;
}

export class HeatmapQueryDto {
    @ApiPropertyOptional({ example: 12, description: `Số tuần (1-${FANPAGE_HEATMAP_MAX_WEEKS}), mặc định 12` })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(FANPAGE_HEATMAP_MAX_WEEKS)
    weeks?: number;
}

export class StatsRangeQueryDto {
    @ApiPropertyOptional({ example: '2026-10-14', description: 'Từ ngày (YYYY-MM-DD, giờ VN). Mặc định: 30 ngày gần nhất.' })
    @IsOptional()
    @Matches(DATE_RE, { message: DATE_MSG })
    from?: string;

    @ApiPropertyOptional({ example: '2026-11-12', description: 'Đến ngày (không ở tương lai). Mặc định: hôm nay.' })
    @IsOptional()
    @Matches(DATE_RE, { message: DATE_MSG })
    to?: string;

    // ── Bộ lọc Page (cùng nghĩa với danh sách Page). Áp cho tăng trưởng / số bài / top bài / team / tổng hợp. ──

    @ApiPropertyOptional({ description: 'Lọc theo nền tảng' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    platformId?: number;

    @ApiPropertyOptional({ description: 'Lọc theo người phụ trách' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    ownerId?: number;

    @ApiPropertyOptional({ description: 'Lọc theo Tình trạng Page' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    healthStatusId?: number;

    @ApiPropertyOptional({ description: 'Lọc theo Team của người phụ trách chính (0 = Page chưa có team)' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(0)
    teamId?: number;

    @ApiPropertyOptional({ description: 'Chỉ Page đang gắn UTM này' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    utmId?: number;

    @ApiPropertyOptional({ description: 'Tìm theo tên hoặc link Page' })
    @IsOptional()
    @IsString()
    @Length(0, 100)
    search?: string;
}

export class GrowthQueryDto extends StatsRangeQueryDto {
    @ApiPropertyOptional({ enum: ['week', 'month'], description: 'Gom theo tuần/tháng. Mặc định: >92 ngày -> tháng, ngược lại -> tuần.' })
    @IsOptional()
    @Matches(/^(week|month)$/, { message: 'groupBy phải là week hoặc month' })
    groupBy?: 'week' | 'month';

    @ApiPropertyOptional({ example: '1,2,3', description: `Page muốn vẽ riêng để so sánh (tối đa ${FANPAGE_STATS_MAX_COMPARE}). Page ngoài phạm vi bị bỏ qua.` })
    @IsOptional()
    @Transform(toIdArray)
    @IsArray()
    @ArrayMaxSize(FANPAGE_STATS_MAX_COMPARE, { message: `Chỉ so sánh tối đa ${FANPAGE_STATS_MAX_COMPARE} Page` })
    @IsInt({ each: true })
    @Min(1, { each: true })
    pageIds?: number[];
}

export class TopPostsQueryDto extends StatsRangeQueryDto {
    @ApiPropertyOptional({ example: 10, description: 'Số bài tối đa (1-50), mặc định 10' })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(50)
    limit?: number;
}