'use client';

import { useQuery } from '@tanstack/react-query';
import { fanpageKpiApi } from '@/lib/api/fanpage-kpi.api';

/** Link Facebook của mọi Page (id -> url), dùng chung 1 query cho cả trang Báo cáo KPI. */
export function useKpiPageLinks() {
  const { data } = useQuery({ queryKey: ['fanpage-kpi', 'page-links'], queryFn: fanpageKpiApi.getPageLinks, staleTime: 10 * 60 * 1000 });
  return new Map((data?.pages ?? []).map((p) => [p.id, p.url]));
}

/**
 * Tên Page bấm được: mở đúng Page Facebook ở tab mới (để kiểm tra / xác thực Page). Chưa biết link -> chỉ hiện tên.
 * Không làm bung / chọn dòng bảng khi bấm.
 */
export function KpiPageLink({ id, name, url }: { id: number; name: string; url?: string | null }) {
  const links = useKpiPageLinks();
  const href = url || links.get(id);
  if (!href) return <>{name}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={`Mở Page trên Facebook: ${href}`}>
      {name}
    </a>
  );
}
