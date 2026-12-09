import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zkDeviceApi } from '../api/zk-device.api';
import { attendanceExportApi } from '../api/attendance-export.api';
import { probeBridge, pullFromBridge } from '../api/zk-local-bridge';
import { AttendanceLogQuery, AttendanceSummaryQuery } from '../types/zk-device.types';
import { bumpDomainNonce } from '../api/ref-cache-version';

// [AGENT] NEW: chấm công không cần realtime (đồng bộ máy + tổng hợp nặng) -> 1 giờ. Mutation sync/map/clear vẫn invalidate sẵn;
// F5 dùng HTTP cache `?v=` (domain `attendance`: log mới/đổi tên NV/đổi quyền xem là khoá đổi, không thì trúng cache).
export const ATTENDANCE_STALE_MS = 60 * 60 * 1000;

/** Bọc `refetch` để nút "Làm mới" thủ công đổi khoá cache trước (không dính bản trong HTTP cache). */
function withFreshRefetch<T extends { refetch: (...a: any[]) => any }>(q: T): T {
  return { ...q, refetch: (...args: Parameters<T['refetch']>) => { bumpDomainNonce('attendance'); return q.refetch(...args); } };
}

export const useDeviceStatus = () => {
  return useQuery({
    queryKey: ['zk-device-status'],
    queryFn: zkDeviceApi.getStatus,
    retry: false, // máy có thể offline - không cần Antd/react-query retry liên tục
    staleTime: 2 * 60 * 1000, // [AGENT] OLD: 30s - request tới máy chấm công nặng
  });
};

export const useDeviceUsers = () => {
  return useQuery({
    queryKey: ['zk-device-users'],
    queryFn: zkDeviceApi.getDeviceUsers,
    retry: false,
    // [AGENT] OLD: mặc định 30s -> 5 phút. Mutation sync/map/clear đã invalidate sẵn nên cache 1 giờ an toàn.
    staleTime: ATTENDANCE_STALE_MS,
  });
};

/** ID nhân viên ĐÃ map máy chấm công - Bảng chấm công tháng dùng để ẩn dấu vắng (KL) của người chưa map. */
export const useMappedUserIds = () => {
  return useQuery({
    queryKey: ['zk-mapped-user-ids'],
    queryFn: zkDeviceApi.getMappedUserIds,
    staleTime: 5 * 60 * 1000,
  });
};

export const useMapDeviceUser = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, deviceUserId }: { userId: number; deviceUserId: string }) =>
      zkDeviceApi.mapUser(userId, deviceUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zk-device-users'] });
      queryClient.invalidateQueries({ queryKey: ['zk-mapped-user-ids'] });
    },
  });
};

export const useUnmapDeviceUser = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) => zkDeviceApi.unmapUser(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zk-device-users'] });
      queryClient.invalidateQueries({ queryKey: ['zk-mapped-user-ids'] });
    },
  });
};

export const useSyncDeviceNow = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: zkDeviceApi.syncNow,
    onSuccess: () => {
      // Sync xong -> log chấm công, trạng thái map, VÀ bảng tổng hợp/bảng
      // chấm công đều có thể đổi. Trước đây thiếu invalidate
      // 'zk-attendance-summary' - đây chính là 1 phần nguyên nhân "lệch pha"
      // dữ liệu hiển thị: sync xong nhưng tab Tổng hợp/Bảng chấm công vẫn
      // hiện dữ liệu cache cũ cho tới khi người dùng tự đổi filter/F5.
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-logs'] });
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-summary'] });
      queryClient.invalidateQueries({ queryKey: ['zk-device-users'] });
      queryClient.invalidateQueries({ queryKey: ['zk-mapped-user-ids'] });
    },
  });
};

/**
 * Phát hiện máy đang CHUNG MẠNG với máy chấm công: trên máy này có Local Bridge chạy VÀ bridge với tới được máy chấm công.
 * `available` = true mới hiện nút "Đồng bộ Local". Tự kiểm tra lại mỗi 60s và khi quay lại tab.
 */
export const useZkLocalBridge = (enabled: boolean) => {
  const query = useQuery({
    queryKey: ['zk-local-bridge'],
    queryFn: probeBridge,
    enabled,
    retry: false,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  return { available: query.data?.deviceReachable === true, health: query.data ?? null, recheck: query.refetch };
};

/** Đồng bộ Local: Bridge (LAN) đọc máy -> trình duyệt gửi lên backend bằng JWT của người dùng. */
export const useSyncDeviceLocal = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (range?: { from?: string; to?: string }) => {
      const pulled = await pullFromBridge(range);
      const summary = await zkDeviceApi.ingestLocal(pulled.logs, pulled.users);
      return { ...summary, totalOnDevice: pulled.totalOnDevice, sent: pulled.logs.length };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-logs'] });
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-summary'] });
      queryClient.invalidateQueries({ queryKey: ['zk-device-users'] });
      queryClient.invalidateQueries({ queryKey: ['zk-mapped-user-ids'] });
      bumpDomainNonce('attendance'); // đổi khoá cache HTTP `?v=` để F5 không dính bản cũ (giống các mutation sync khác)
    },
  });
};

export const useRematchDeviceLogs = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: zkDeviceApi.rematch,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-logs'] });
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-summary'] });
    },
  });
};

export const useAttendanceLogs = (query: AttendanceLogQuery) => {
  return withFreshRefetch(
    useQuery({
      queryKey: ['zk-attendance-logs', query],
      queryFn: () => zkDeviceApi.getAttendanceLogs(query),
      staleTime: ATTENDANCE_STALE_MS,
    }),
  );
};

// [AGENT] OLD CODE (giữ để rollback): useAttendanceSummary(query) - luôn staleTime mặc định 30s.
// NEW: nhận `options.staleTime` để tab "Bảng chấm công tháng" cache lâu hơn với tháng đã qua.
export const useAttendanceSummary = (
  query: AttendanceSummaryQuery,
  options?: { staleTime?: number },
) => {
  return withFreshRefetch(
    useQuery({
      queryKey: ['zk-attendance-summary', query],
      queryFn: () => zkDeviceApi.getAttendanceSummary(query),
      staleTime: options?.staleTime ?? ATTENDANCE_STALE_MS,
    }),
  );
};

export const useCleanupAttendanceLogs = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (olderThan: string) => zkDeviceApi.cleanupAttendanceLogs(olderThan),
    onSuccess: () => {
      // Xoá xong -> danh sách log + bảng tổng hợp đều có thể đổi (log cũ bị
      // xoá sẽ không còn xuất hiện) - invalidate cả 2 để UI cập nhật ngay.
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-logs'] });
      queryClient.invalidateQueries({ queryKey: ['zk-attendance-summary'] });
    },
  });
};

// 3 hook export Excel - không cần invalidate gì (chỉ tải file xuống, không
// đổi dữ liệu) - dùng useMutation chỉ để có sẵn isPending/error nhất quán
// với các action khác trong trang, không phải vì cần cache.
export const useExportAttendanceLogs = () => {
  return useMutation({ mutationFn: attendanceExportApi.exportLogs });
};

export const useExportAttendanceSummary = () => {
  return useMutation({ mutationFn: attendanceExportApi.exportSummary });
};

export const useExportMonthlyAttendance = () => {
  return useMutation({ mutationFn: attendanceExportApi.exportMonthly });
};