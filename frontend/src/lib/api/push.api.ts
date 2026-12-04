import axiosInstance from './axios-instance';

/** Thông báo đẩy cá nhân - BE: PushController (`/me/push/*`, chỉ dữ liệu của chính mình). */
export interface PushDevice {
  id: number;
  deviceLabel: string;
  platform: 'ios' | 'android' | 'windows' | 'mac' | 'linux' | 'other' | string;
  isActive: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  lastSuccessAt: string | null;
}

export interface PushConfig {
  available: boolean;
  vapidPublicKey: string | null;
  settings: { enabled: boolean };
  devices: PushDevice[];
}

export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export const PUSH_CONFIG_QUERY_KEY = ['me', 'push-config'] as const;
export const MAX_PUSH_DEVICES = 10;

export const pushApi = {
  getConfig: () => axiosInstance.get<PushConfig>('/me/push/config').then((r) => r.data),
  register: (sub: PushSubscriptionJson, deviceLabel?: string) =>
    axiosInstance.post<PushDevice>('/me/push/subscriptions', { endpoint: sub.endpoint, keys: sub.keys, ...(deviceLabel ? { deviceLabel } : {}) }).then((r) => r.data),
  unsubscribe: (endpoint: string) => axiosInstance.post<{ success: true; removed: boolean }>('/me/push/subscriptions/unsubscribe', { endpoint }).then((r) => r.data),
  update: (id: number, dto: { deviceLabel?: string; isActive?: boolean }) =>
    axiosInstance.patch<PushDevice>(`/me/push/subscriptions/${id}`, dto).then((r) => r.data),
  remove: (id: number) => axiosInstance.delete(`/me/push/subscriptions/${id}`).then((r) => r.data),
  updateSettings: (dto: { enabled?: boolean }) => axiosInstance.put<{ enabled: boolean }>('/me/push/settings', dto).then((r) => r.data),
  test: (subscriptionId?: number) =>
    axiosInstance.post<{ sent: number; failed: number }>('/me/push/test', subscriptionId ? { subscriptionId } : {}).then((r) => r.data),
};
