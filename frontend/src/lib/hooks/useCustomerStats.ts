import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { CustomerStatsPeriod } from '../types/customer.types';
import { customersApi } from '../api/customers.api';

export const useCustomerStatsBase = () => {
  return useQuery({
    queryKey: ['customer-stats'],
    queryFn: () => customersApi.getStats(),
  });
};

/** `window` = kỳ của khối "Thống kê theo giai đoạn" -> danh sách khớp đúng số trên thẻ "Khách mới". */
export const useCustomersToday = (enabled: boolean = false, window?: { from: string; to: string }) => {
  return useQuery({
    queryKey: ['customers-today', window?.from ?? null, window?.to ?? null],
    queryFn: () => customersApi.getStatsToday(window),
    enabled,
  });
};

/** `window` = kỳ đang xem -> "Đã chốt" theo Ngày chốt trong kỳ, khớp thẻ "Chốt thành công". */
export const useCustomersByStatus = (enabled: boolean = false, window?: { from: string; to: string }) => {
  return useQuery({
    queryKey: ['customers-by-status', window?.from ?? null, window?.to ?? null],
    queryFn: () => customersApi.getStatsByStatus(window),
    enabled,
  });
};

export const useAllDepositsStats = (enabled: boolean = false, params?: { 
  startDate?: string; 
  endDate?: string;
  sortBy?: string;
  sortOrder?: 'ASC' | 'DESC';
}) => {
  return useQuery({
    queryKey: ['all-deposits-stats', params?.startDate, params?.endDate, params?.sortBy, params?.sortOrder],
    queryFn: () => customersApi.getAllDepositsStats(params),
    enabled,
  });
};

export const useAllWithdrawalsStats = (enabled: boolean, params?: { startDate?: string; endDate?: string }) => {
  return useQuery({
    queryKey: ['all-withdrawals-stats', params?.startDate, params?.endDate],
    queryFn: () => customersApi.getAllWithdrawalsStats(params),
    enabled,
  });
};

/** Thống kê khách theo giai đoạn Ngày/Tuần/Tháng/Năm (khối "Thống kê khách hàng" ở /customers). */
export const useCustomerPeriodStats = (period: CustomerStatsPeriod, anchor: string) => {
  return useQuery({
    queryKey: ['customer-stats', 'period', period, anchor],
    queryFn: () => customersApi.getPeriodStats({ period, anchor }),
    staleTime: 60 * 1000,
    // Đổi kỳ: giữ số cũ (mờ đi) thay vì nháy skeleton.
    placeholderData: keepPreviousData,
  });
};
