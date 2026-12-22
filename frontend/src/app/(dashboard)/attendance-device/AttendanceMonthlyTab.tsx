'use client';

import { useMemo, useState } from 'react';
import { Table, DatePicker, Select, Space, Typography, Tooltip, Button, App, Avatar, Popover } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { FileExcelOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import type { ColumnsType } from 'antd/es/table';
import { ATTENDANCE_STALE_MS, useExportMonthlyAttendance, useMappedUserIds } from '@/lib/hooks/useZkDevice';
import { fetchAllAttendanceSummary } from './fetch-all-attendance-summary';
import { isAttendanceWorkday, countAttendanceWorkdays } from '@/lib/utils/attendanceWorkdays';
import { useUsersList } from '@/lib/hooks/useUsers';
import { leaveRequestsApi } from '@/lib/api/leave-requests.api';
import { useLeaveTypes } from '@/lib/hooks/useLeaveTypes';
import { REFERENCE_DATA_STALE_MS } from '@/lib/query-stale';
// ⚠️ MỚI - dropdown "Lọc theo nhân viên" trước đây chỉ hiện text trơn
// `u.name` (mirror gap y hệt ở AttendanceLogsTab.tsx) - đồng bộ Tag màu
// Vai trò/Phòng ban/Vị trí theo đúng pattern renderUserOption ở CustomerFilters.tsx.
import { useRoleColorMap, useRoleColors } from '@/lib/hooks/useRoleColorMap';
import type { ExportMonthlyRow } from '@/lib/api/attendance-export.api';
import ExportMonthModal from './ExportMonthModal';

const { Text } = Typography;

// dayjs().day(): 0 = Chủ nhật ... 6 = Thứ bảy
const WEEKDAY_VN = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

// Các ký hiệu đánh dấu trong ô lịch, cùng màu hiển thị tương ứng
type DayMark = 'X' | 'X/2' | '1/2K' | 'P' | 'KL' | '-' | 'CT';
const MARK_LABEL: Record<DayMark, string> = {
  X: 'Đi làm',
  'X/2': 'Nghỉ nửa ngày (hưởng lương)',
  '1/2K': 'Nghỉ nửa ngày (không lương)',
  P: 'Nghỉ phép (hưởng lương)',
  KL: 'Nghỉ không lương (cả ngày)',
  '-': 'Chỉ chấm công 1 lần (thiếu chấm vào/ra)',
  CT: 'Chưa tính công (hôm nay - máy chấm công đồng bộ theo đợt)',
};
const MARK_COLOR: Record<DayMark, string> = {
  X: '#1677ff',
  'X/2': '#d48806',
  '1/2K': '#d4380d',
  P: '#08979c',
  KL: '#cf1322',
  '-': '#8c8c8c',
  CT: '#722ed1',
};

const LEAVE_DURATION_LABEL: Record<string, string> = {
  full_day: 'Cả ngày',
  half_day_am: 'Nửa ngày sáng',
  half_day_pm: 'Nửa ngày chiều',
};

// Giờ vào/ra chuẩn - PHẢI khớp WORK_START_MINUTES/WORK_END_MINUTES bên
// backend (zk-device.service.ts). Chỉ dùng để tính SỐ PHÚT trễ/sớm hiển thị
// trong "Ghi chú" - việc "có tính là trễ/sớm hay không" vẫn lấy từ cờ
// isLate/isEarlyLeave do backend trả về (nguồn xác thực duy nhất).
const WORK_START_MINUTES = 9 * 60; // 09:00
const WORK_END_MINUTES = 18 * 60; // 18:00

interface LateEarlyEntry {
  dateStr: string; // DD/MM
  time: string; // HH:mm
  minutes: number; // số phút trễ (đi trễ) hoặc số phút sớm (về sớm)
}

interface EmployeeMonthRow {
  // rowKey duy nhất cho cả dòng đã map (userId thật) và chưa map
  // (deviceUserId) - dùng làm rowKey của Table, tránh trùng khi nhiều
  // deviceUserId khác nhau đều có userId=null.
  key: string;
  userId: number | null;
  deviceUserId: string | null; // chỉ có giá trị khi isMapped=false
  // Tên đăng ký TRÊN MÁY (từ cache) - có cho CẢ dòng đã map (dùng làm phụ đề
  // "(tên trên máy)" dưới tên nhân viên hệ thống) lẫn chưa map (dùng thẳng
  // làm userName - xem chỗ tạo unmappedMap bên dưới). null nếu cache chưa có
  // tên (vd log rất cũ, user đã bị xoá khỏi máy từ trước khi cache ra đời).
  deviceUserName: string | null;
  isMapped: boolean;
  // false = nhân viên hệ thống CHƯA map máy chấm công (users.zk_device_user_id rỗng) -> không bao giờ có log chấm công:
  // để TRỐNG các ô (không suy luận vắng KL), chỉ hiện dấu từ đơn nghỉ đã duyệt (P, KL, X/2, 1/2K). Dòng chưa map từ
  // máy (unmappedMap) luôn true vì chính nó có log.
  hasDeviceMapping: boolean;
  userName: string;
  departmentName: string;
  // ⚠️ MỚI - trước đây cột "Họ và tên" không hiện Tag Vai trò/Vị trí (chỉ có
  // tên + cột "Vị trí" riêng hiện departmentName dạng text). Lưu thêm 2 field
  // này khi build row (từ `u.role`/`u.position`, xem vòng lặp employeeList
  // bên dưới) để Tag hoá đồng bộ với các tab khác - undefined cho dòng CHƯA
  // map (không có user hệ thống nào để tra).
  role?: string;
  positionName?: string;
  annualLeaveBalance: number | null;
  days: Partial<Record<number, DayMark>>;
  // Lý do CỤ THỂ cho từng ô ngày (vd "Thiếu chấm công ra", "Chỉ làm 3.2h -
  // dưới 4.5h chuẩn nửa ngày", "Đơn nghỉ đã duyệt: Khám bệnh"...) - hiện khi
  // hover vào ô, để không phải đoán vì sao ra dấu 1/2K/KL/X/2 (yêu cầu từ
  // phản hồi thực tế: nhìn thấy 1/2K mà không biết lý do gì).
  dayReasons: Partial<Record<number, string>>;
  actualWorkDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  lateEntries: LateEarlyEntry[];
  earlyEntries: LateEarlyEntry[];
}

export default function AttendanceMonthlyTab() {
  const { message } = App.useApp();
  const [month, setMonth] = useState<Dayjs>(dayjs().startOf('month'));
  const [userId, setUserId] = useState<number | undefined>(undefined);
  const { users, isLoading: usersLoading } = useUsersList();
  const exportMutation = useExportMonthlyAttendance();
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const { getRoleColor } = useRoleColorMap();
  const { roleColors: allRoles } = useRoleColors();
  const roleNameMap = useMemo(() => new Map(allRoles.map((r) => [r.code, r.name])), [allRoles]);
  const getRoleName = (code?: string) => (code ? roleNameMap.get(code) || code : '');
  const userSelectOptions = useMemo(
    () => (users || []).map((u: any) => ({ value: u.id, label: u.name, user: u })),
    [users],
  );

  // Loại phép lấy động từ BE (bảng leave_types, CRUD ở /quan-ly-loai-phep)
  // thay vì so sánh cứng theo enum `unpaid` - `isPaid` quyết định đúng dấu
  // P/X-2 (hưởng lương) hay KL/1-2K (không lương) cho từng đơn nghỉ đã duyệt
  // (xem vòng lặp `leaveData` bên dưới). `name` chỉ dùng để hiển thị lý do
  // khi hover vào ô (KHÔNG phải nguồn xác thực).
  const { leaveTypes } = useLeaveTypes();
  const leaveTypeInfoMap = useMemo<Record<string, { name: string; isPaid: boolean }>>(
    () => Object.fromEntries(leaveTypes.map((t) => [t.code, { name: t.name, isPaid: t.isPaid }])),
    [leaveTypes],
  );

  const monthStart = month.startOf('month');
  const monthEnd = month.endOf('month');
  const daysInMonth = monthEnd.date();
  const fromStr = monthStart.format('YYYY-MM-DD');
  const toStr = monthEnd.format('YYYY-MM-DD');

  // Ngày công chuẩn: công ty chỉ làm Thứ 2 - Thứ 6 (T7, CN nghỉ - không tính chấm công/vắng).
  // Hiển thị 1 số chung cho cả bảng, giống hệt bảng mẫu (không tách theo từng nhân viên).
  // [AGENT] OLD: tuần làm 6 ngày (T2-T7), chỉ loại Chủ nhật.
  const standardWorkDays = useMemo(
    () => countAttendanceWorkdays(monthStart.day(), daysInMonth),
    [monthStart, daysInMonth],
  );

  // Lấy toàn bộ log chấm công đã tổng hợp theo ngày trong tháng đang xem,
  // limit đặt cao (đủ cho ~30 ngày x toàn bộ nhân viên) vì cần dựng ma
  // trận cho nhiều người cùng lúc, không phân trang như tab "Bảng chấm công".
  // [AGENT] NEW: tháng ĐÃ QUA gần như không đổi -> cache 5 phút (đổi tháng qua lại không bắn lại
  // request nặng: BE gom toàn bộ log của tháng trong RAM). Tháng hiện tại giữ staleTime mặc định 30s.
  // Sync/rematch/cleanup vẫn invalidate ['zk-attendance-summary'] nên dữ liệu mới vẫn hiện ngay.
  const isPastMonth = month.isBefore(dayjs(), 'month');
  const pastMonthStale = isPastMonth ? REFERENCE_DATA_STALE_MS : undefined;

  // [AUDIT C-ATT-FE-2] OLD (giữ để rollback): useAttendanceSummary({ page: 1, limit: 3000, userId, from, to }, ...) - chỉ 1
  // trang, BE cắt từ ngày MỚI NHẤT -> công ty đông người mất các ngày ĐẦU tháng mà không báo, ô trống thành "KL".
  // NEW: tải đủ mọi trang. Khoá vẫn bắt đầu bằng 'zk-attendance-summary' nên sync/rematch/cleanup vẫn invalidate.
  const { data: attendanceData, isLoading: attendanceLoading } = useQuery({
    queryKey: ['zk-attendance-summary', 'monthly-all', { userId, from: fromStr, to: toStr }],
    queryFn: () => fetchAllAttendanceSummary({ userId, from: fromStr, to: toStr }),
    staleTime: pastMonthStale ?? ATTENDANCE_STALE_MS,
  });

  const { data: leaveData, isLoading: leaveLoading } = useQuery({
    queryKey: ['leave-approved-range', fromStr, toStr],
    queryFn: () => leaveRequestsApi.getApprovedInRange(fromStr, toStr),
    // [AGENT] NEW: cùng lý do với trên (key này không được mutation nào invalidate -> chỉ cache tháng đã qua).
    ...(pastMonthStale !== undefined ? { staleTime: pastMonthStale } : {}),
  });

  // Nhân viên đã map máy chấm công (chỉ đọc DB). undefined khi đang tải/lỗi -> coi mọi người là đã map (hành vi cũ).
  const { data: mappedData } = useMappedUserIds();
  const mappedUserIds = useMemo(() => (mappedData ? new Set(mappedData.userIds) : undefined), [mappedData]);

  const rows: EmployeeMonthRow[] = useMemo(() => {
    const employeeList = (users || []).filter((u: any) => !userId || u.id === userId);

    const map = new Map<number, EmployeeMonthRow>();
    for (const u of employeeList) {
      map.set(u.id, {
        key: `u-${u.id}`,
        userId: u.id,
        deviceUserId: null,
        deviceUserName: null,
        isMapped: true,
        // Chưa tải xong danh sách đã map (mappedUserIds undefined) -> coi là đã map để KHÔNG nháy ô trống rồi mới hiện KL.
        hasDeviceMapping: mappedUserIds ? mappedUserIds.has(u.id) : true,
        userName: u.name,
        departmentName: u.department?.name || '—',
        role: u.role,
        positionName: u.position?.name,
        annualLeaveBalance: u.annualLeaveBalance ?? null,
        days: {},
        dayReasons: {},
        // Tính lại ở bước cuối (xem "Tính lại actualWorkDays..." bên dưới) -
        // dựa trên dữ liệu chấm công/nghỉ phép THẬT, không gán cứng theo
        // Ngày công chuẩn nữa (bug đã phát hiện: nhân viên đã map luôn ra
        // đúng 1 số cố định dù có/không đi làm thật).
        actualWorkDays: 0,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        lateEntries: [],
        earlyEntries: [],
      });
    }

    // Dòng riêng cho các deviceUserId CHƯA map với nhân viên hệ thống -
    // trước đây các log này bị lọc bỏ hoàn toàn ở backend
    // (WHERE matched_user_id IS NOT NULL), giờ backend đã trả về kèm
    // isMapped=false + userName lấy từ tên đăng ký TRÊN MÁY (cache) - hiển
    // thị riêng ra đây, có màu khác, để dễ nhận biết và biết cần map ai.
    const unmappedMap = new Map<string, EmployeeMonthRow>();

    // Đánh dấu 'X' từ dữ liệu chấm công thật (đi làm ngày nào) - dùng CẢ để
    // hiển thị trực quan LẪN để tính "Ngày công thực tế" (xem bước tính
    // WORK_CREDIT ở cuối, sau khi đã áp nghỉ phép đè lên). Đồng thời gom lại
    // từng lần đi trễ/về sớm trong tháng cho cột "Ghi chú" (theo đúng mẫu
    // bảng chấm công - liệt kê ngày/giờ + số phút trễ/sớm).
    // Máy chấm công chỉ được pull theo đợt (không sync liên tục) nên NGÀY HÔM NAY
    // chưa đủ dữ liệu để kết luận: phải sang ngày hôm sau mới xác định được công
    // của ngày trước đó -> hôm nay hiển thị 'CT' (Chưa tính, 0 công), không suy luận KL/X/1-2K.
    const today = dayjs();
    const isViewingCurrentMonth = monthStart.isSame(today, 'month');
    const todayDay = isViewingCurrentMonth ? today.date() : -1;

    for (const r of attendanceData?.data || []) {
      // Công ty chỉ làm T2-T6: log chấm công rơi vào T7/CN KHÔNG tính (không X, không trễ/sớm, không tạo dòng chưa map).
      if (!isAttendanceWorkday(dayjs(r.date).day())) continue;
      let row: EmployeeMonthRow | undefined;

      if (r.isMapped && r.userId != null) {
        row = map.get(r.userId);
        if (!row) continue; // bị lọc theo Select "Lọc theo nhân viên" ở trên
        // Ghi lại tên trên máy làm phụ đề - chỉ cần gán 1 lần (đủ dùng, dù
        // lý thuyết 1 nhân viên có thể có nhiều deviceUserId lịch sử do đổi
        // mapping - trường hợp hiếm, không đáng xử lý thêm cho tab tổng hợp).
        if (!row.deviceUserName && r.deviceUserName) row.deviceUserName = r.deviceUserName;
      } else {
        // Chưa map - lấy hoặc tạo mới dòng theo deviceUserId. Nếu người
        // dùng đang lọc theo 1 nhân viên cụ thể (userId !== undefined), ẩn
        // luôn các dòng chưa map để không gây nhiễu bảng đang lọc theo 1
        // người.
        if (userId) continue;
        const key = `d-${r.deviceUserId}`;
        row = unmappedMap.get(key);
        if (!row) {
          row = {
            key,
            userId: null,
            deviceUserId: r.deviceUserId,
            deviceUserName: r.deviceUserName,
            isMapped: false,
            hasDeviceMapping: true,
            userName: r.userName,
            departmentName: 'Chưa map với nhân viên',
            annualLeaveBalance: null,
            days: {},
            dayReasons: {},
            actualWorkDays: 0,
            paidLeaveDays: 0,
            unpaidLeaveDays: 0,
            lateEntries: [],
            earlyEntries: [],
          };
          unmappedMap.set(key, row);
        }
      }

      const day = dayjs(r.date).date();
      if (!row.days[day] && day === todayDay) {
        // Hôm nay: không suy luận từ log (log có thể chưa đủ vào/ra) -> Chưa tính.
        row.days[day] = 'CT';
        row.dayReasons[day] = r.checkIn
          ? `Hôm nay (${dayjs(r.checkIn).format('HH:mm')} đã có log) - chưa tính công, sang ngày hôm sau mới xác định.`
          : 'Hôm nay - chưa tính công, sang ngày hôm sau mới xác định.';
      } else if (!row.days[day]) {
        // Suy luận "nghỉ nửa ngày KHÔNG LƯƠNG" (1/2K) TỪ CHÍNH dữ liệu chấm
        // công thật, không cần đơn nghỉ - áp dụng khi: (a) có giờ vào nhưng
        // CHƯA có giờ ra (status='missing_checkout' - không rõ có làm đủ
        // ngày hay bỏ về giữa chừng, nên tính thận trọng là nửa ngày), hoặc
        // (b) có đủ giờ vào/ra nhưng tổng giờ làm < 4.5 tiếng (nửa ca chuẩn
        // 9 tiếng/ngày). Chỉ là giá trị MẶC ĐỊNH: nếu ngày này có đơn nghỉ
        // ĐÃ DUYỆT (vòng lặp `leaveData` bên dưới, chạy SAU vòng này) sẽ ĐÈ
        // LÊN giá trị suy luận ở đây - đơn nghỉ luôn là nguồn xác thực cao
        // hơn (kể cả khi là nghỉ HƯỞNG LƯƠNG, dù có chấm công ngắn cũng vậy).
        const checkInStr = r.checkIn ? dayjs(r.checkIn).format('HH:mm') : '?';
        const checkOutStr = r.checkOut ? dayjs(r.checkOut).format('HH:mm') : null;

        if (r.status === 'in_progress') {
          // Hôm nay, mới quẹt vào - chưa tới giờ ra => tạm tính đi làm, KHÔNG báo thiếu chấm công.
          row.days[day] = 'X';
          row.dayReasons[day] = `Vào: ${checkInStr} - đang làm việc, chưa tới giờ chấm ra.`;
        } else if (r.status === 'missing_checkout') {
          // [AGENT] OLD CODE: row.days[day] = '1/2K';
          // Chỉ có 1 lần quẹt trong ngày (thiếu vào hoặc ra) -> ký hiệu '-'
          row.days[day] = '-';
          row.dayReasons[day] =
            `Chỉ chấm công 1 lần lúc ${checkInStr} - thiếu chấm công vào/ra.`;
        } else if (r.workHours != null && r.workHours < 4.5) {
          row.days[day] = '1/2K';
          row.dayReasons[day] =
            `Chỉ làm ${r.workHours.toFixed(1)}h (${checkInStr} → ${checkOutStr}) - dưới 4.5h chuẩn nửa ngày.`;
        } else {
          row.days[day] = 'X';
          row.dayReasons[day] = checkOutStr
            ? `Vào: ${checkInStr}, Ra: ${checkOutStr}${r.workHours != null ? ` (${r.workHours.toFixed(1)}h)` : ''}`
            : `Vào: ${checkInStr}`;
        }
      }

      if (r.isLate && r.checkIn) {
        const checkIn = dayjs(r.checkIn);
        const minutesLate = checkIn.hour() * 60 + checkIn.minute() - WORK_START_MINUTES;
        if (minutesLate > 0) {
          row.lateEntries.push({
            dateStr: checkIn.format('DD/MM'),
            time: checkIn.format('HH:mm'),
            minutes: minutesLate,
          });
        }
      }
      if (r.isEarlyLeave && r.checkOut) {
        const checkOut = dayjs(r.checkOut);
        const minutesEarly = WORK_END_MINUTES - (checkOut.hour() * 60 + checkOut.minute());
        if (minutesEarly > 0) {
          row.earlyEntries.push({
            dateStr: checkOut.format('DD/MM'),
            time: checkOut.format('HH:mm'),
            minutes: minutesEarly,
          });
        }
      }
    }

    // Áp đơn nghỉ đã duyệt lên đúng các ngày giao với tháng đang xem.
    // Nghỉ phép được ưu tiên hiển thị hơn dấu 'X' chấm công (1 ngày không
    // thể vừa "đi làm" vừa "nghỉ" trên cùng 1 ô). CHỈ áp cho user ĐÃ map
    // (unmappedMap không có khái niệm nghỉ phép vì không phải nhân viên hệ
    // thống thật).
    for (const leave of leaveData || []) {
      const row = map.get(leave.requester.id);
      if (!row) continue;

      const leaveStart = dayjs(leave.startDate);
      const leaveEnd = dayjs(leave.endDate);
      const rangeStart = leaveStart.isAfter(monthStart) ? leaveStart : monthStart;
      const rangeEnd = leaveEnd.isBefore(monthEnd) ? leaveEnd : monthEnd;

      const isHalf = leave.duration !== 'full_day';
      // Fallback `leave.leaveType === 'unpaid'` chỉ dùng khi `leaveTypeInfoMap`
      // chưa load xong (leaveTypes rỗng) hoặc gặp code lạ không còn tồn tại
      // trong bảng leave_types (dữ liệu cũ) - tránh hiển thị sai lúc trang
      // vừa mở trong khi useLeaveTypes() còn đang fetch.
      const info = leaveTypeInfoMap[leave.leaveType];
      const isUnpaid = info ? !info.isPaid : leave.leaveType === 'unpaid';
      const mark: DayMark = isHalf ? (isUnpaid ? '1/2K' : 'X/2') : isUnpaid ? 'KL' : 'P';
      const fraction = isHalf ? 0.5 : 1;
      const leaveReason = [
        `Đơn nghỉ đã duyệt: ${info?.name || leave.leaveType} (${LEAVE_DURATION_LABEL[leave.duration] || leave.duration})`,
        leave.reason?.trim() ? `Lý do: ${leave.reason.trim()}` : null,
      ]
        .filter(Boolean)
        .join(' — ');

      let cursor = rangeStart;
      while (!cursor.isAfter(rangeEnd, 'day')) {
        const day = cursor.date();
        // T7/CN không phải ngày công -> đơn nghỉ trải qua cuối tuần không tính ngày nghỉ/dấu ở cột T7, CN.
        if (!isAttendanceWorkday(cursor.day())) {
          cursor = cursor.add(1, 'day');
          continue;
        }
        row.days[day] = mark;
        row.dayReasons[day] = leaveReason; // đè lên lý do suy luận từ chấm công (nếu có) - đơn nghỉ là nguồn xác thực cao hơn
        if (isUnpaid) row.unpaidLeaveDays += fraction;
        else row.paidLeaveDays += fraction;
        cursor = cursor.add(1, 'day');
      }
    }

    // Suy luận "nghỉ không lương cả ngày" (KL) khi VẮNG KHÔNG PHÉP - ngày làm
    // việc (không phải Chủ nhật) đã trôi qua (KHÔNG đánh dấu ngày tương lai -
    // nhân viên chưa có cơ hội chấm công) mà không có dấu gì (không chấm
    // công, không đơn nghỉ nào che phủ) -> mặc định là vắng không lý do,
    // tính không lương. CHỈ áp cho user ĐÃ map (unmappedMap không có khái
    // niệm "phải đi làm" vì chưa xác định là nhân viên hệ thống nào).
    // Chỉ suy luận KL cho các ngày ĐÃ QUA HẲN (trước hôm nay): tháng quá khứ = cả tháng,
    // tháng hiện tại = tới hôm qua, tháng tương lai = không ngày nào.
    const lastDayToCheck = isViewingCurrentMonth
      ? today.date() - 1
      : monthStart.isBefore(today, 'month')
        ? daysInMonth
        : 0;
    for (const row of map.values()) {
      // Chưa map máy chấm công -> không có dữ liệu chấm công để suy luận vắng: để TRỐNG (đơn nghỉ đã duyệt vẫn hiện ở trên).
      if (!row.hasDeviceMapping) continue;
      for (let d = 1; d <= lastDayToCheck; d++) {
        if (row.days[d]) continue; // đã có dấu (X, nghỉ phép, hoặc suy luận 1/2K ở trên)
        if (!isAttendanceWorkday(monthStart.date(d).day())) continue; // T7, CN không phải ngày công chuẩn - không tính vắng
        row.days[d] = 'KL';
        row.dayReasons[d] = 'Không có dữ liệu chấm công và không có đơn nghỉ nào được duyệt - vắng không phép.';
        row.unpaidLeaveDays += 1;
      }
      // Hôm nay chưa có dấu nào (không log, không đơn nghỉ) -> 'Chưa tính', KHÔNG phải KL.
      if (
        todayDay > 0 &&
        !row.days[todayDay] &&
        isAttendanceWorkday(monthStart.date(todayDay).day())
      ) {
        row.days[todayDay] = 'CT';
        row.dayReasons[todayDay] = 'Hôm nay - chưa tính công, sang ngày hôm sau mới xác định.';
      }
    }

    // Log chấm công không đảm bảo đến theo thứ tự ngày (đến từ query đã sort
    // theo recordTime ASC rồi gom nhóm) - sắp lại theo ngày cho dễ đọc.
    const allRows = [...map.values(), ...unmappedMap.values()];

    // Tính lại "Ngày công thực tế" từ đúng dấu NGÀY CUỐI CÙNG của từng ô
    // (row.days) - SAU khi cả 2 vòng lặp trên đã chạy xong, để không đếm
    // nhầm ngày vừa có chấm công (X) vừa trùng đơn nghỉ đã duyệt (nghỉ phép
    // ghi đè X ở bước trên, nên chỉ cần đếm theo dấu CUỐI CÙNG là chính xác,
    // không cần cộng/trừ rải rác qua nhiều bước như bản cũ - đúng nguyên
    // nhân bug "nhân viên đã map luôn ra cố định = Ngày công chuẩn" trước
    // đây: bản cũ gán actualWorkDays = standardWorkDays rồi chỉ trừ ngày
    // nghỉ, KHÔNG hề dựa vào dấu X thật - nhân viên có đi làm hay không vẫn
    // ra cùng 1 số).
    // Quy tắc tính công: X (đi làm thật) = 1 công; X/2 (nghỉ nửa ngày HƯỞNG
    // LƯƠNG) = 0.5 công; P (nghỉ phép hưởng lương cả ngày) = 1 công; 1/2K và
    // KL (nghỉ KHÔNG LƯƠNG) = 0 công (đúng bản chất "không lương" - không
    // tính là ngày công); không có dấu gì = 0 công (vắng không phép).
    const WORK_CREDIT: Record<DayMark, number> = {
      X: 1,
      'X/2': 0.5,
      P: 1,
      '1/2K': 0,
      KL: 0,
      '-': 0,
      CT: 0,
    };
    for (const row of allRows) {
      row.actualWorkDays = Object.values(row.days).reduce(
        (sum, mark) => sum + (mark ? WORK_CREDIT[mark] : 0),
        0,
      );
    }

    for (const row of allRows) {
      row.lateEntries.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
      row.earlyEntries.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    }

    // Nhân viên đã map hiện trước (sắp theo tên), user chưa map dồn xuống
    // cuối bảng (sắp theo tên/UID trên máy) - để không xáo trộn danh sách
    // nhân viên quen thuộc, đồng thời vẫn thấy rõ ai cần được map.
    return [
      ...Array.from(map.values()).sort((a, b) => a.userName.localeCompare(b.userName)),
      ...Array.from(unmappedMap.values()).sort((a, b) => a.userName.localeCompare(b.userName)),
    ];
  }, [users, userId, attendanceData, leaveData, standardWorkDays, monthStart, monthEnd, leaveTypeInfoMap, mappedUserIds]);

  // Chuyển `rows` (state UI - `days`/`dayReasons` là 2 map riêng, tiện cho
  // việc render từng ô) sang đúng shape DTO backend cần (`days` là 1 mảng
  // gộp {day, mark, reason}) - CHỈ transform format, không tính toán lại gì
  // (đảm bảo Excel xuất ra "y chang" đang hiển thị, đúng yêu cầu kiến trúc
  // đã ghi trong attendance-export.service.ts).
  const buildExportRows = (): ExportMonthlyRow[] =>
    rows.map((r) => ({
      userName: r.userName,
      departmentName: r.departmentName,
      days: Object.entries(r.days)
        .filter(([, mark]) => !!mark)
        .map(([day, mark]) => ({
          day: Number(day),
          mark: mark as ExportMonthlyRow['days'][number]['mark'],
          reason: r.dayReasons[Number(day)],
        })),
      actualWorkDays: r.actualWorkDays,
      paidLeaveDays: r.paidLeaveDays,
      unpaidLeaveDays: r.unpaidLeaveDays,
      annualLeaveBalance: r.annualLeaveBalance,
      lateEntries: r.lateEntries,
      earlyEntries: r.earlyEntries,
    }));

  const dayColumns: ColumnsType<EmployeeMonthRow> = useMemo(() => {
    const cols: ColumnsType<EmployeeMonthRow> = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = monthStart.date(d).day();
      const isSunday = dow === 0;
      const isOffDay = !isAttendanceWorkday(dow); // T7 + CN: ngày nghỉ, không tính chấm công
      cols.push({
        title: (
          <div style={{ lineHeight: 1.3 }}>
            <div>{d}</div>
            <div style={{ fontSize: 11, fontWeight: 400, color: isSunday ? '#cf1322' : isOffDay ? '#bfbfbf' : '#8c8c8c' }}>
              {WEEKDAY_VN[dow]}
            </div>
          </div>
        ),
        key: `day-${d}`,
        width: 42,
        align: 'center',
        className: isSunday ? 'attendance-sunday-col' : undefined,
        render: (_: unknown, record: EmployeeMonthRow) => {
          const mark = record.days[d];
          if (!mark) return null;
          const reason = record.dayReasons[d];
          return (
            <Tooltip
              title={
                <div>
                  <div style={{ fontWeight: 600 }}>{MARK_LABEL[mark]}</div>
                  {reason && <div style={{ marginTop: 2 }}>{reason}</div>}
                </div>
              }
            >
              <span
                style={
                  mark === '-'
                    ? {
                        // Dấu '-' nhỏ khó hover -> phóng to chữ + mở rộng vùng hover
                        color: MARK_COLOR[mark],
                        fontWeight: 700,
                        fontSize: 20,
                        lineHeight: '24px',
                        display: 'inline-block',
                        minWidth: 32,
                        padding: '4px 0',
                        textAlign: 'center',
                        cursor: 'help',
                      }
                    : { color: MARK_COLOR[mark], fontWeight: 600, cursor: 'default' }
                }
              >
                {mark}
              </span>
            </Tooltip>
          );
        },
      });
    }
    return cols;
  }, [daysInMonth, monthStart]);

  const columns: ColumnsType<EmployeeMonthRow> = [
    {
      title: 'STT',
      key: 'stt',
      width: 50,
      fixed: 'left',
      align: 'center',
      render: (_: unknown, __: EmployeeMonthRow, index: number) => index + 1,
    },
    {
      title: 'Họ và tên',
      key: 'userName',
      width: 190,
      fixed: 'left',
      ellipsis: true,
      render: (_: unknown, record: EmployeeMonthRow) => {
        // ⚠️ MỚI - thêm Tag Vai trò/Vị trí nhỏ dưới tên (chỉ dòng ĐÃ map -
        // dòng chưa map không có user hệ thống để tra `role`/`positionName`),
        // đồng bộ với cột "Nhân viên" ở Logs/Bảng chấm công. Giữ nguyên
        // nhánh hiển thị cũ (tên trên máy phụ đề / "chưa map"), chỉ chèn
        // thêm 1 dòng Tag nếu có dữ liệu.
        const roleTags = record.isMapped && (record.role || record.positionName) ? (
          <div style={{ marginTop: 2 }}>
            {record.role && (
              <Tag color={getRoleColor(record.role)} style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: '0 4px 0 0' }}>
                {getRoleName(record.role)}
              </Tag>
            )}
            {record.positionName && (
              <Tag color="default" style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0 }}>
                {record.positionName}
              </Tag>
            )}
          </div>
        ) : null;

        // Nhân viên hệ thống CHƯA map máy chấm công: các ô để trống (không có dữ liệu chấm công) - Tag này giải thích vì sao.
        const noMapTag =
          record.isMapped && !record.hasDeviceMapping ? (
            <div style={{ marginTop: 2 }}>
              <Popover
                trigger="click"
                title="Chưa map máy chấm công"
                content={
                  <div style={{ maxWidth: 280 }}>
                    Nhân viên này chưa được map với user trên máy chấm công nên <b>không có dữ liệu chấm công</b>. Các ô ngày
                    được để trống (không tính là vắng). Ngày nghỉ phép/nghỉ không lương đã được duyệt vẫn hiển thị bình thường.
                    <div style={{ marginTop: 6, color: '#8c8c8c' }}>
                      Map tại trang Máy chấm công, tab &quot;Mapping nhân viên&quot; (cần quyền quản lý chấm công) để bắt đầu tính công.
                    </div>
                  </div>
                }
              >
                <Tag
                  color="orange"
                  style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0, cursor: 'pointer' }}
                >
                  Chưa map chấm công
                </Tag>
              </Popover>
            </div>
          ) : null;
        const extraTags = (
          <>
            {roleTags}
            {noMapTag}
          </>
        );

        if (!record.isMapped) {
          return (
            <span title={`Chưa map - mã máy: ${record.deviceUserId}`}>
              <span style={{ color: '#d46b08' }}>{record.userName}</span>{' '}
              <Tag color="orange" style={{ marginLeft: 2 }}>
                chưa map
              </Tag>
            </span>
          );
        }
        if (record.deviceUserName) {
      // Đã map + biết tên trên máy - hiện tên hệ thống, kèm phụ đề tên
      // trên máy bên dưới (vd "Admin" / "(TuanIT)") để admin dễ đối
      // chiếu đang map đúng người trên máy hay không.
          return (
            <span title={`Đã map với "${record.deviceUserName}" trên máy`}>
              <div>{record.userName}</div>
              <div style={{ fontSize: 12, color: '#bfbfbf', fontWeight: 400 }}>
                ({record.deviceUserName})
              </div>
              {extraTags}
            </span>
          );
        }
        return (
          <span>
            <div>{record.userName}</div>
            {extraTags}
          </span>
        );
      },
    },
    {
      title: 'Vị trí',
      dataIndex: 'departmentName',
      key: 'departmentName',
      width: 110,
      fixed: 'left',
      ellipsis: true,
      render: (v: string, record: EmployeeMonthRow) =>
        record.isMapped ? v : <span style={{ color: '#d46b08' }}>{v}</span>,
    },
    {
      title: 'Ngày trong tháng',
      children: dayColumns,
    },
    {
      title: 'Ngày công thực tế',
      dataIndex: 'actualWorkDays',
      key: 'actualWorkDays',
      width: 120,
      fixed: 'right',
      align: 'center',
      render: (v: number) => <Text strong>{v.toFixed(1)}</Text>,
    },
    {
      title: 'Ngày nghỉ',
      children: [
        {
          title: 'Hưởng lương',
          dataIndex: 'paidLeaveDays',
          key: 'paidLeaveDays',
          width: 100,
          align: 'center',
          render: (v: number) => v.toFixed(1),
        },
        {
          title: 'Không lương',
          dataIndex: 'unpaidLeaveDays',
          key: 'unpaidLeaveDays',
          width: 100,
          align: 'center',
          render: (v: number) => v.toFixed(1),
        },
      ],
    },
    {
      title: 'Số ngày nghỉ phép còn lại',
      dataIndex: 'annualLeaveBalance',
      key: 'annualLeaveBalance',
      width: 130,
      fixed: 'right',
      align: 'center',
      render: (v: number | null) => (v != null ? v : '—'),
    },
    {
      title: 'Ghi chú',
      key: 'notes',
      width: 260,
      fixed: 'right',
      // Cột này thường dài hơn hẳn các cột số khác (nhiều dòng đi trễ/về
      // sớm) - nếu để mặc định, 1 dòng nhiều ghi chú sẽ kéo cả hàng cao vọt
      // lên, đồng thời 1 cột KHÔNG fixed đứng sau 2 cột fixed:'right' khác
      // (actualWorkDays, annualLeaveBalance) khiến antd render lệch/che
      // (đúng lỗi trong ảnh bạn gửi). Fix: (1) fixed:'right' luôn cho cột
      // này để nhất quán với 2 cột fixed phía trước, (2) giới hạn chiều cao
      // + cuộn dọc riêng bên trong ô để không đội chiều cao cả hàng.
      onCell: () => ({ style: { verticalAlign: 'top', padding: '8px 12px' } }),
      render: (_: unknown, record: EmployeeMonthRow) => {
        if (!record.lateEntries.length && !record.earlyEntries.length) return null;
        const totalLate = record.lateEntries.reduce((sum, e) => sum + e.minutes, 0);
        const totalEarly = record.earlyEntries.reduce((sum, e) => sum + e.minutes, 0);
        return (
          <div
            style={{
              fontSize: 12,
              lineHeight: 1.7,
              textAlign: 'left',
              maxHeight: 120,
              overflowY: 'auto',
            }}
          >
            {record.lateEntries.length > 0 && (
              <div>
                <Text style={{ color: MARK_COLOR['X/2'] }} strong>
                  Đi trễ:
                </Text>
                {record.lateEntries.map((e, i) => (
                  <div key={i}>
                    {e.dateStr} {e.time} (+{e.minutes} phút)
                  </div>
                ))}
                <div>Tổng trễ: {totalLate} phút</div>
              </div>
            )}
            {record.earlyEntries.length > 0 && (
              <div style={{ marginTop: record.lateEntries.length ? 4 : 0 }}>
                <Text style={{ color: MARK_COLOR['1/2K'] }} strong>
                  Về sớm:
                </Text>
                {record.earlyEntries.map((e, i) => (
                  <div key={i}>
                    {e.dateStr} {e.time} (-{e.minutes} phút)
                  </div>
                ))}
                <div>Tổng sớm: {totalEarly} phút</div>
              </div>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <Space wrap style={{ marginBottom: 12, justifyContent: 'space-between', width: '100%' }} align="start">
        <Space wrap>
          <DatePicker
            picker="month"
            value={month}
            allowClear={false}
            format="MM/YYYY"
            onChange={(v) => v && setMonth(v.startOf('month'))}
          />
          <Select
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            placeholder="Lọc theo nhân viên"
            style={{ width: 240 }}
            popupMatchSelectWidth={false}
            value={userId}
            onChange={setUserId}
            options={userSelectOptions}
            optionRender={(option) => {
              const u = (option.data as { user: any }).user;
              const tagStyle = { fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0 };
              return (
                <Space size={4} align="center">
                  <Avatar size={20} style={{ backgroundColor: getRoleColor(u?.role), fontSize: 11, flexShrink: 0 }}>
                    {u?.name?.[0]?.toUpperCase()}
                  </Avatar>
                  <span style={{ fontSize: 13 }}>{u?.name}</span>
                  {u?.role && <Tag style={tagStyle} color={getRoleColor(u.role)}>{getRoleName(u.role)}</Tag>}
                  {u?.department?.name && <Tag style={tagStyle} color="default">{u.department.name}</Tag>}
                  {u?.position?.name && <Tag style={tagStyle} color="default">{u.position.name}</Tag>}
                </Space>
              );
            }}
          />
          <Text>
            Ngày công chuẩn tháng {month.format('MM/YYYY')}: <Text strong>{standardWorkDays}</Text>
          </Text>
          <Button
            icon={<FileExcelOutlined />}
            loading={exportMutation.isPending}
            onClick={() => setExportModalOpen(true)}
          >
            Xuất Excel
          </Button>
        </Space>

        <Space size={4} wrap>
          {(Object.keys(MARK_LABEL) as DayMark[]).map((mark) => (
            // Chú thích dài (vd "CT: Chưa tính công ...") xuống dòng trong Tag thay vì bị cắt mép phải trên mobile.
            <Tag key={mark} color={MARK_COLOR[mark]} style={{ marginRight: 0, whiteSpace: 'normal', maxWidth: '100%' }}>
              {mark}: {MARK_LABEL[mark]}
            </Tag>
          ))}
        </Space>
      </Space>

      <ExportMonthModal
        open={exportModalOpen}
        loading={exportMutation.isPending}
        month={month}
        employeeCount={rows.length}
        onCancel={() => setExportModalOpen(false)}
        onConfirm={() => {
          // Tên file theo đúng format yêu cầu: "TongHopChamCong DD-MM-YY -
          // DD-MM-YY.xlsx" (xem buildExportFilename() ở
          // attendance-export.api.ts, tự dựng lại từ `month` theo đúng
          // công thức backend dùng - không cần đọc header response).
          exportMutation.mutate(
            { month: month.format('YYYY-MM'), rows: buildExportRows() },
            {
              onSuccess: () => setExportModalOpen(false),
              onError: (err: any) =>
                message.error(err?.response?.data?.message || 'Xuất Excel thất bại'),
            },
          );
        }}
      />

      <Table<EmployeeMonthRow>
        rowKey="key"
        loading={attendanceLoading || leaveLoading || usersLoading}
        columns={columns}
        dataSource={rows}
        bordered
        size="small"
        pagination={false}
        scroll={{ x: 'max-content', y: 560 }}
      />
    </div>
  );
}