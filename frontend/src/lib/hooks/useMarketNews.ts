import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { marketNewsApi } from '../api/market-news.api';

const ROOT = ['market-news'] as const;

export const useMarketNews = (params: { page: number; limit: number; category?: string; search?: string }, enabled = true) =>
  useQuery({
    queryKey: [...ROOT, 'list', params],
    queryFn: () => marketNewsApi.list(params),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });

export const useEconomicCalendar = (params: { from: string; to: string; impacts?: string; currencies?: string }, enabled = true) =>
  useQuery({
    queryKey: [...ROOT, 'calendar', params],
    queryFn: () => marketNewsApi.calendar(params),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
  });

export const useMarketSyncStatus = (enabled = true) =>
  useQuery({ queryKey: [...ROOT, 'status'], queryFn: marketNewsApi.status, enabled, staleTime: 60_000 });

export const useMarketSync = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: marketNewsApi.sync,
    onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }),
  });
};
