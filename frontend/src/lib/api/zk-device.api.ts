import axiosInstance from './axios-instance';
import {
  DeviceStatus,
  DeviceUser,
  SyncSummary,
  LocalSyncSummary,
  AttendanceLogQuery,
  PaginatedAttendanceLogs,
  AttendanceSummaryQuery,
  PaginatedAttendanceSummary,
} from '../types/zk-device.types';

export const zkDeviceApi = {
  getStatus: async (): Promise<DeviceStatus> => {
    const response = await axiosInstance.get('/zk-device/status');
    return response.data;
  },

  getDeviceUsers: async (): Promise<DeviceUser[]> => {
    const response = await axiosInstance.get('/zk-device/device-users');
    return response.data;
  },

  /** ID nhân viên đã map máy chấm công (chỉ đọc DB, không chạm máy). */
  getMappedUserIds: async (): Promise<{ userIds: number[] }> => {
    const response = await axiosInstance.get('/zk-device/mapped-user-ids');
    return response.data;
  },

  mapUser: async (userId: number, deviceUserId: string) => {
    const response = await axiosInstance.post('/zk-device/map-user', {
      userId,
      deviceUserId,
    });
    return response.data;
  },

  unmapUser: async (userId: number) => {
    const response = await axiosInstance.delete(`/zk-device/map-user/${userId}`);
    return response.data;
  },

  /** payload rỗng/undefined = đồng bộ toàn bộ (như cũ). Truyền from/to (YYYY-MM-DD) để chỉ đồng bộ 1 khoảng ngày - nhẹ hơn, nhanh hơn. */
  syncNow: async (payload?: { from?: string; to?: string }): Promise<SyncSummary> => {
    const response = await axiosInstance.post('/zk-device/sync', payload || {});
    return response.data;
  },

  /** Gửi log do Local Bridge đọc được lên backend, chia lô 500 dòng (body JSON mặc định chỉ 100kb). Gọi lặp an toàn (INSERT IGNORE). */
  ingestLocal: async (
    logs: Array<{ deviceUserId: string; userSn: number | null; recordTime: string }>,
    users: Array<{ userId: string; name: string }>,
  ): Promise<LocalSyncSummary> => {
    const CHUNK = 500;
    const total: LocalSyncSummary = {
      received: 0, accepted: 0, insertedNew: 0, alreadyExisted: 0, matchedToUser: 0, invalidCount: 0, unmatchedDeviceUserIds: [],
    };
    const unmatched = new Set<string>();
    for (let i = 0; i === 0 || i < logs.length; i += CHUNK) {
      const payload: { logs: unknown[]; users?: typeof users } = {
        logs: logs.slice(i, i + CHUNK).map((l) => ({ ...l, userSn: l.userSn ?? undefined })),
      };
      if (i === 0) payload.users = users.slice(0, 1000); // danh sách user chỉ cần gửi 1 lần
      const { data } = await axiosInstance.post('/zk-device/ingest-local', payload);
      total.received += data.received;
      total.accepted += data.accepted;
      total.insertedNew += data.insertedNew;
      total.alreadyExisted += data.alreadyExisted;
      total.matchedToUser += data.matchedToUser;
      total.invalidCount += data.invalidCount;
      (data.unmatchedDeviceUserIds as string[]).forEach((u) => unmatched.add(u));
    }
    total.unmatchedDeviceUserIds = Array.from(unmatched);
    return total;
  },

  rematch: async (): Promise<{ updated: number }> => {
    const response = await axiosInstance.post('/zk-device/rematch');
    return response.data;
  },

  getAttendanceLogs: async (
    params?: AttendanceLogQuery,
  ): Promise<PaginatedAttendanceLogs> => {
    const response = await axiosInstance.get('/zk-device/attendance-logs', { params });
    return response.data;
  },

  getAttendanceSummary: async (
    params?: AttendanceSummaryQuery,
  ): Promise<PaginatedAttendanceSummary> => {
    const response = await axiosInstance.get('/zk-device/attendance-summary', { params });
    return response.data;
  },

  // Xoá vĩnh viễn log chấm công cũ hơn `olderThan` (YYYY-MM-DD) - KHÔNG THỂ
  // HOÀN TÁC, dùng để dọn dẹp bảng attendance_logs khi đã tích luỹ quá lâu.
  cleanupAttendanceLogs: async (
    olderThan: string,
  ): Promise<{ deleted: number; olderThan: string }> => {
    const response = await axiosInstance.delete('/zk-device/attendance-logs/cleanup', {
      params: { olderThan },
    });
    return response.data;
  },
};