/** Màu chủ đạo mặc định của hệ thống (giữ nguyên như trước khi có trang Cài đặt). */
export const DEFAULT_PRIMARY_COLOR = '#1890ff';

export const PRESET_PRIMARY_COLORS: { color: string; label: string }[] = [
  { color: '#1890ff', label: 'Xanh dương (mặc định)' },
  { color: '#2f54eb', label: 'Xanh chàm' },
  { color: '#13c2c2', label: 'Xanh ngọc' },
  { color: '#52c41a', label: 'Xanh lá' },
  { color: '#389e0d', label: 'Xanh rừng' },
  { color: '#722ed1', label: 'Tím' },
  { color: '#eb2f96', label: 'Hồng' },
  { color: '#f5222d', label: 'Đỏ' },
  { color: '#fa541c', label: 'Cam đỏ' },
  { color: '#fa8c16', label: 'Cam' },
  { color: '#d48806', label: 'Vàng đồng' },
  { color: '#434343', label: 'Xám than' },
];

export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
