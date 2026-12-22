import { Test, TestingModule } from '@nestjs/testing';
import * as ExcelJS from 'exceljs';
import { AttendanceExportService } from './attendance-export.service';
import { ZkDeviceService } from '../zk-device/zk-device.service';

describe('AttendanceExportService', () => {
  let service: AttendanceExportService;

  // ⚠️ Chỉ mock 2 method thật sự được gọi (getAttendanceLogs/
  // getAttendanceSummary) - service này CỐ TÌNH không tự truy vấn/tính toán
  // gì, chỉ định dạng lại dữ liệu do ZkDeviceService trả về (xem comment
  // kiến trúc ở đầu attendance-export.service.ts), nên test ở đây tập trung
  // vào ĐÚNG NỘI DUNG FILE XLSX SINH RA, không lặp lại test logic nghiệp vụ
  // (đã có ở zk-device.service.spec.ts).
  const mockZkDeviceService = {
    getAttendanceLogs: jest.fn(),
    getAttendanceSummary: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttendanceExportService,
        { provide: ZkDeviceService, useValue: mockZkDeviceService },
      ],
    }).compile();

    service = module.get<AttendanceExportService>(AttendanceExportService);
  });

  // Đọc lại buffer xlsx vừa sinh ra bằng chính exceljs - cách đáng tin cậy
  // duy nhất để xác nhận file THẬT SỰ đúng nội dung, không chỉ mock suông
  // rồi tin là đúng.
  async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    return wb;
  }

  describe('exportAttendanceLogs', () => {
    it('gọi getAttendanceLogs với page=1, limit=EXPORT_MAX_ROWS, kèm đúng viewerId/viewerRole', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({ data: [] });

      await service.exportAttendanceLogs({ from: '2026-08-01', to: '2026-08-31' } as any, 5, 'manager');

      expect(mockZkDeviceService.getAttendanceLogs).toHaveBeenCalledWith(
        expect.objectContaining({ from: '2026-08-01', to: '2026-08-31', page: 1, limit: 20000 }),
        5,
        'manager',
        undefined,
      );
    });

    // [AUDIT C-ATT-1] Trước đây export KHÔNG truyền scope -> getAttendanceLogs() bỏ qua lọc phòng ban,
    // Manager (scope 'department') xuất được log chấm công của toàn công ty.
    it('[C-ATT-1] chuyển nguyên scope phân quyền xuống getAttendanceLogs (Manager chỉ xuất phòng ban mình)', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({ data: [] });

      await service.exportAttendanceLogs({ from: '2026-08-01', to: '2026-08-31' } as any, 5, 'manager', 'department');

      expect(mockZkDeviceService.getAttendanceLogs).toHaveBeenCalledWith(
        expect.anything(),
        5,
        'manager',
        'department',
      );
    });

    it('[C-ATT-3] bỏ tham số phân trang theo tuần - export luôn là 1 trang phẳng, không bị cắt còn 1 cửa sổ tuần', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({ data: [] });

      await service.exportAttendanceLogs(
        { from: '2026-08-01', to: '2026-08-31', weeksPerPage: 2, weekStart: '2026-08-03', weekPage: 2, weekLimit: 10 } as any,
        1,
        'admin',
        'all',
      );

      const passed = mockZkDeviceService.getAttendanceLogs.mock.calls[0][0];
      expect(passed).toEqual(expect.objectContaining({ from: '2026-08-01', to: '2026-08-31', page: 1, limit: 20000 }));
      expect(passed).not.toHaveProperty('weeksPerPage');
      expect(passed).not.toHaveProperty('weekStart');
      expect(passed).not.toHaveProperty('weekPage');
      expect(passed).not.toHaveProperty('weekLimit');
    });

    it('sinh file xlsx đúng header và đúng dữ liệu - CHỈ 2 cột, luôn dùng tên trên máy bất kể đã khớp hệ thống hay chưa', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({
        data: [
          {
            recordTime: '2026-08-25T09:14:34',
            matchedUser: { id: 1, name: 'Admin' },
            deviceUserId: '44',
            deviceUserName: 'Tuanit',
            source: 'device_pull',
            deviceSerialNumber: 'ABC123',
          },
          {
            recordTime: '2026-08-25T09:20:00',
            matchedUser: null,
            deviceUserId: '99',
            deviceUserName: 'Thuyvy',
            source: 'device_push',
            deviceSerialNumber: 'ABC123',
          },
        ],
      });

      const { buffer, filename } = await service.exportAttendanceLogs(
        { from: '2026-08-01', to: '2026-08-31' } as any,
        1,
        'admin',
      );

      expect(filename).toBe('LogsChamCong 01-08-26 - 31-08-26.xlsx');

      const wb = await loadWorkbook(buffer);
      const sheet = wb.getWorksheet('Logs chấm công');
      expect(sheet).toBeDefined();

      // ⚠️ CHỈ đúng 2 cột - đã bỏ "Trạng thái khớp"/"Nguồn"/"Mã máy" theo
      // yêu cầu nghiệp vụ (export phải là dữ liệu THUẦN từ máy, không lẫn
      // suy luận khớp/map ở tầng ứng dụng).
      expect(sheet!.getRow(1).getCell(1).value).toBe('Thời gian');
      expect(sheet!.getRow(1).getCell(2).value).toBe('Nhân viên (tên trên máy)');
      expect(sheet!.getRow(1).getCell(3).value).toBeNull();

      // Dòng 1: log ĐÃ khớp hệ thống -> VẪN hiện tên trên máy (Tuanit),
      // KHÔNG hiện tên hệ thống (Admin) - đúng yêu cầu "không hiện tên user
      // của hệ thống".
      expect(sheet!.getRow(2).getCell(1).value).toBe('25/08/2026 09:14:34');
      expect(sheet!.getRow(2).getCell(2).value).toBe('Tuanit');

      // Dòng 2: log CHƯA khớp -> cũng chỉ hiện tên trên máy, KHÔNG còn tiền
      // tố "Chưa khớp:" như bản cũ (không còn phân biệt khớp/chưa khớp).
      expect(sheet!.getRow(3).getCell(2).value).toBe('Thuyvy');
    });

    it('đặt tên file "ToanBo" khi không có filter from/to', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({ data: [] });

      const { filename } = await service.exportAttendanceLogs({} as any, 1, 'admin');

      expect(filename).toBe('LogsChamCong ToanBo.xlsx');
    });

    it('hiện "UID <mã>" khi log chưa có tên trên máy (deviceUserName null)', async () => {
      mockZkDeviceService.getAttendanceLogs.mockResolvedValue({
        data: [
          {
            recordTime: '2026-08-25T09:14:34',
            matchedUser: null,
            deviceUserId: '77',
            deviceUserName: null,
            source: 'device_pull',
            deviceSerialNumber: 'ABC123',
          },
        ],
      });

      const { buffer } = await service.exportAttendanceLogs({} as any, 1, 'admin');
      const wb = await loadWorkbook(buffer);
      const sheet = wb.getWorksheet('Logs chấm công');

      expect(sheet!.getRow(2).getCell(2).value).toBe('UID 77');
    });
  });

  describe('exportAttendanceSummary', () => {
    it('gọi getAttendanceSummary với page=1, limit=EXPORT_MAX_ROWS, kèm đúng viewerId/viewerRole', async () => {
      mockZkDeviceService.getAttendanceSummary.mockResolvedValue({ data: [] });

      await service.exportAttendanceSummary({ userId: 3 } as any, 5, 'assistant');

      expect(mockZkDeviceService.getAttendanceSummary).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 3, page: 1, limit: 20000 }),
        5,
        'assistant',
        undefined,
      );
    });

    it('[C-ATT-1] chuyển scope xuống getAttendanceSummary và bỏ weeksPerPage', async () => {
      mockZkDeviceService.getAttendanceSummary.mockResolvedValue({ data: [] });

      await service.exportAttendanceSummary(
        { from: '2026-08-01', to: '2026-08-31', weeksPerPage: 4 } as any,
        5,
        'manager',
        'department',
      );

      const [passed, viewerId, role, scope] = mockZkDeviceService.getAttendanceSummary.mock.calls[0];
      expect(passed).not.toHaveProperty('weeksPerPage');
      expect(passed).toEqual(expect.objectContaining({ page: 1, limit: 20000 }));
      expect([viewerId, role, scope]).toEqual([5, 'manager', 'department']);
    });

    it('sinh file xlsx đúng dữ liệu (đã map lẫn chưa map) - cột Nhân viên CHỈ hiện userName thuần, KHÔNG còn hậu tố "(chưa map)"', async () => {
      mockZkDeviceService.getAttendanceSummary.mockResolvedValue({
        data: [
          {
            date: '2026-08-25',
            userName: 'Admin',
            isMapped: true,
            checkIn: '2026-08-25T09:14:00',
            checkOut: '2026-08-25T18:00:00',
            workHours: 8.5,
            status: 'late',
            isLate: true,
            isEarlyLeave: false,
          },
          {
            date: '2026-08-25',
            userName: 'Thuyvy',
            isMapped: false,
            checkIn: '2026-08-25T09:00:00',
            checkOut: null,
            workHours: null,
            status: 'missing_checkout',
            isLate: false,
            isEarlyLeave: false,
          },
        ],
      });

      const { buffer, filename } = await service.exportAttendanceSummary(
        { from: '2026-08-01', to: '2026-08-31' } as any,
        1,
        'admin',
      );

      expect(filename).toBe('BangChamCong 01-08-26 - 31-08-26.xlsx');

      const wb = await loadWorkbook(buffer);
      const sheet = wb.getWorksheet('Bảng chấm công');

      // Ngày 25/08/2026 là Thứ Ba
      expect(sheet!.getRow(2).getCell(1).value).toBe('Thứ Ba, 25/08/2026');
      expect(sheet!.getRow(2).getCell(2).value).toBe('Admin');
      expect(sheet!.getRow(2).getCell(3).value).toBe('09:14');
      expect(sheet!.getRow(2).getCell(4).value).toBe('18:00');
      expect(sheet!.getRow(2).getCell(5).value).toBe('8.5h');
      expect(sheet!.getRow(2).getCell(6).value).toBe('Đi muộn');

      // Dòng chưa map: chỉ hiện tên thuần (không còn hậu tố "(chưa map)"
      // như bản cũ), chưa checkout -> '—'
      expect(sheet!.getRow(3).getCell(2).value).toBe('Thuyvy');
      expect(sheet!.getRow(3).getCell(4).value).toBe('—');
      expect(sheet!.getRow(3).getCell(5).value).toBe('—');
    });
  });

  describe('exportMonthlyAttendance', () => {
    it('tính đúng số ngày trong tháng và dựng đủ cột theo tháng 8/2026 (31 ngày)', async () => {
      const { buffer, filename } = await service.exportMonthlyAttendance({
        month: '2026-08',
        rows: [
          {
            userName: 'Admin',
            departmentName: 'Kinh doanh',
            days: [
              { day: 1, mark: 'X' },
              { day: 2, mark: 'P', reason: 'Đơn nghỉ đã duyệt: Khám bệnh' },
            ],
            actualWorkDays: 25,
            paidLeaveDays: 1,
            unpaidLeaveDays: 0,
            annualLeaveBalance: 8,
            lateEntries: [{ dateStr: '01/08', time: '09:14', minutes: 14 }],
            earlyEntries: [],
          },
        ],
      } as any);

      expect(filename).toBe('TongHopChamCong 01-08-26 - 31-08-26.xlsx');

      const wb = await loadWorkbook(buffer);
      const sheet = wb.getWorksheet('Tổng hợp chấm công');
      expect(sheet).toBeDefined();

      // Header cố định bên trái
      expect(sheet!.getRow(1).getCell(1).value).toBe('STT');
      expect(sheet!.getRow(1).getCell(2).value).toBe('Họ và tên');
      expect(sheet!.getRow(1).getCell(3).value).toBe('Vị trí');

      // Cột "Ngày trong tháng" bắt đầu từ cột 4, 31 ngày -> cột cuối = 34
      expect(sheet!.getRow(1).getCell(4).value).toBe('Ngày trong tháng');
      // Cột 35 = "Ngày công thực tế" (4 cột trái + 31 ngày + 1)
      expect(sheet!.getRow(1).getCell(35).value).toBe('Ngày công thực tế');

      // Dữ liệu dòng 1 (rowIndex = 3, vì header chiếm 2 dòng)
      const dataRow = sheet!.getRow(3);
      expect(dataRow.getCell(1).value).toBe(1); // STT
      expect(dataRow.getCell(2).value).toBe('Admin');
      expect(dataRow.getCell(3).value).toBe('Kinh doanh');
      expect(dataRow.getCell(4).value).toBe('X'); // ngày 1, cột 4 = ngày 1
      expect(dataRow.getCell(5).value).toBe('P'); // ngày 2
      expect(dataRow.getCell(35).value).toBe(25); // Ngày công thực tế
    });

    it('tính đúng cho tháng có 28 ngày (không nhuận) - cột lệch đúng theo daysInMonth', async () => {
      const { buffer } = await service.exportMonthlyAttendance({
        month: '2026-02',
        rows: [],
      } as any);

      const wb = await loadWorkbook(buffer);
      const sheet = wb.getWorksheet('Tổng hợp chấm công');

      // 4 cột trái + 28 ngày -> cột "Ngày công thực tế" = cột 32
      expect(sheet!.getRow(1).getCell(32).value).toBe('Ngày công thực tế');
    });

    it('không gọi ZkDeviceService (nhận thẳng dữ liệu FE đã tính, không tự truy vấn lại)', async () => {
      await service.exportMonthlyAttendance({ month: '2026-08', rows: [] } as any);

      expect(mockZkDeviceService.getAttendanceLogs).not.toHaveBeenCalled();
      expect(mockZkDeviceService.getAttendanceSummary).not.toHaveBeenCalled();
    });

    it('đặt tên file "ToanBo" khi rows rỗng nhưng vẫn có month (from/to luôn suy ra được từ month)', async () => {
      const { filename } = await service.exportMonthlyAttendance({
        month: '2026-01',
        rows: [],
      } as any);

      // month luôn suy ra được monthStart/monthEnd -> KHÔNG rơi vào nhánh "ToanBo"
      expect(filename).toBe('TongHopChamCong 01-01-26 - 31-01-26.xlsx');
    });
  });
});