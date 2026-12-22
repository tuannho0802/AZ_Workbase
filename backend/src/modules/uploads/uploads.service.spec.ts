import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import { AuditService } from '../audit/audit.service';

// ----------------------------------------------------------------------
// Mock AWS SDK - chỉ cần PutObjectCommand đi qua getSignedUrl() (presign),
// HeadObjectCommand/DeleteObjectCommand đi qua .send() thật.
// ----------------------------------------------------------------------
const mockSend = jest.fn();

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn().mockImplementation(() => ({ send: mockSend })),
  PutObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'PutObjectCommand', input })),
  GetObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'GetObjectCommand', input })),
  DeleteObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'DeleteObjectCommand', input })),
  HeadObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'HeadObjectCommand', input })),
}));

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(),
}));

import { UploadsService } from './uploads.service';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { LeaveType } from '../../database/entities/leave-request.entity';

const mockGetSignedUrl = getSignedUrl as jest.Mock;

describe('UploadsService', () => {
  let service: UploadsService;

  const mockSettingRepo = {
    find: jest.fn().mockResolvedValue([]),
    save: jest.fn((s: any) => Promise.resolve(s)),
  };

  const mockUserRepo = {
    findOne: jest.fn(),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
  };

  const validConfig: Record<string, string> = {
    B2_REGION: 'us-west-004',
    B2_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
    B2_ACCESS_KEY_ID: 'test-key-id',
    B2_SECRET_ACCESS_KEY: 'test-secret',
    B2_BUCKET_AVATARS: 'az-imgs-avatars-workbase',
    B2_BUCKET_LEAVE_ATTACHMENTS: 'az-imgs-leave-request-workbase',
  };

  const buildService = async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UploadsService,
        { provide: getRepositoryToken(Setting), useValue: mockSettingRepo },
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
        { provide: AuditService, useValue: mockAuditService },
        { provide: ConfigService, useValue: { get: jest.fn((key: string) => validConfig[key]) } },
      ],
    }).compile();
    return module.get<UploadsService>(UploadsService);
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockSettingRepo.find.mockResolvedValue([]);
    mockGetSignedUrl.mockImplementation((_client: any, command: any) =>
      Promise.resolve(`https://signed.example.com/${command?.input?.Key ?? 'unknown'}`),
    );
    service = await buildService();
  });

  describe('presignAvatarUpload - đặt tên file dễ đọc (thay UUID ngẫu nhiên)', () => {
    it('build key dạng "avatars/{userId}/{TenNhanVien}_{PhongBan}_{Role}.{ext}" khi user có đủ tên/phòng ban/role', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 12,
        name: 'Nguyễn Văn A',
        role: 'admin',
        department: { name: 'Phòng Hỗ trợ Kỹ thuật' },
      });

      const result = await service.presignAvatarUpload(12, 'image/png');

      expect(result.key).toMatch(
        /^avatars\/12\/NguyenVanA_PhongHoTroKyThuat_Admin_[0-9a-f]{8}\.png$/,
      );
      expect(result.uploadUrl).toBe(`https://signed.example.com/${result.key}`);
    });

    it('bỏ qua phần thiếu (không để dấu "_" thừa) khi user chưa có phòng ban', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 20,
        name: 'Tran Thi B',
        role: 'employee',
        department: null,
      });

      const result = await service.presignAvatarUpload(20, 'image/webp');

      expect(result.key).toMatch(
        /^avatars\/20\/TranThiB_Employee_[0-9a-f]{8}\.webp$/,
      );
    });

    it('vẫn đặt tên KEY THEO NAMESPACE userId - 2 người trùng tên/phòng ban/role tuyệt đối không đụng key nhau', async () => {
      mockUserRepo.findOne
        .mockResolvedValueOnce({ id: 1, name: 'Vo Van C', role: 'employee', department: { name: 'Sales' } })
        .mockResolvedValueOnce({ id: 2, name: 'Vo Van C', role: 'employee', department: { name: 'Sales' } });

      const result1 = await service.presignAvatarUpload(1, 'image/png');
      const result2 = await service.presignAvatarUpload(2, 'image/png');

      expect(result1.key).toMatch(
        /^avatars\/1\/VoVanC_Sales_Employee_[0-9a-f]{8}\.png$/,
      );
      expect(result2.key).toMatch(
        /^avatars\/2\/VoVanC_Sales_Employee_[0-9a-f]{8}\.png$/,
      );
      expect(result1.key).not.toBe(result2.key);
    });

    it('KHÔNG throw nếu không tìm thấy user (dữ liệu hỏng hiếm gặp) - fallback về "File.{ext}", không chặn luồng upload', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce(null);

      const result = await service.presignAvatarUpload(999, 'image/jpeg');

      expect(result.key).toMatch(/^avatars\/999\/File_[0-9a-f]{8}\.jpeg$/);
    });

    it('vẫn ném BadRequestException nếu contentType không hợp lệ, KHÔNG gọi tới userRepository', async () => {
      await expect(service.presignAvatarUpload(1, 'application/pdf')).rejects.toThrow(BadRequestException);
      expect(mockUserRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('presignAttachmentUpload - đặt tên dễ đọc cùng quy tắc avatar (thêm N + ngày)', () => {
    it('build key dạng "leave-attachments/{userId}/{TenNV}_{Role}_{LoaiNghiPhep}_{N}_{Ngay}.{ext}"', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 8, 8)); // 8/9/2026
      mockUserRepo.findOne.mockResolvedValueOnce({ id: 7, name: 'Nguyễn Văn A', role: 'employee' });

      const result = await service.presignAttachmentUpload(7, 'image/png', LeaveType.SICK, 1);

      expect(result.key).toMatch(
        /^leave-attachments\/7\/NguyenVanA_Employee_NghiOm_1_8-9-26_[0-9a-f]{8}\.png$/,
      );
      jest.useRealTimers();
    });

    it('N (index) tăng dần theo từng ảnh trong CÙNG đơn - khác key dù cùng user/loại phép/ngày', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 8, 8));
      mockUserRepo.findOne
        .mockResolvedValueOnce({ id: 7, name: 'Nguyễn Văn A', role: 'employee' })
        .mockResolvedValueOnce({ id: 7, name: 'Nguyễn Văn A', role: 'employee' });

      const result1 = await service.presignAttachmentUpload(7, 'image/png', LeaveType.SICK, 1);
      const result2 = await service.presignAttachmentUpload(7, 'image/png', LeaveType.SICK, 2);

      expect(result1.key).not.toBe(result2.key);
      expect(result2.key).toMatch(
        /^leave-attachments\/7\/NguyenVanA_Employee_NghiOm_2_8-9-26_[0-9a-f]{8}\.png$/,
      );
      jest.useRealTimers();
    });

    it('KHÔNG throw nếu không tìm thấy user - fallback chỉ mất phần tên/role (leaveType label vẫn còn vì không phụ thuộc DB)', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 0, 1));
      mockUserRepo.findOne.mockResolvedValueOnce(null);

      const result = await service.presignAttachmentUpload(999, 'image/jpeg', LeaveType.ANNUAL, 3);

      expect(result.key).toMatch(
        /^leave-attachments\/999\/PhepNam_3_1-1-26_[0-9a-f]{8}\.jpeg$/,
      );
      jest.useRealTimers();
    });
  });

  describe('[BUG-FIX S1/S2] key không được trùng giữa 2 lần presign (ghi đè file khác)', () => {
    it('S1: 2 đơn nghỉ phép CÙNG người/CÙNG loại/CÙNG ngày, ảnh N=1 -> 2 key KHÁC nhau (đơn sau không ghi đè ảnh đơn trước)', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 8, 8));
      mockUserRepo.findOne.mockResolvedValue({
        id: 7,
        name: 'Nguyễn Văn A',
        role: 'employee',
      });

      const firstRequest = await service.presignAttachmentUpload(
        7,
        'image/png',
        LeaveType.SICK,
        1,
      );
      const secondRequest = await service.presignAttachmentUpload(
        7,
        'image/png',
        LeaveType.SICK,
        1,
      );

      expect(firstRequest.key).not.toBe(secondRequest.key);
      jest.useRealTimers();
    });

    it('S2: upload avatar lần 2 (chưa đổi tên/phòng/role) -> key MỚI, không ghi đè avatar đang dùng trước khi xác nhận', async () => {
      const user = {
        id: 12,
        name: 'Nguyễn Văn A',
        role: 'admin',
        department: { name: 'Sales' },
      };
      mockUserRepo.findOne.mockResolvedValue(user);

      const current = await service.presignAvatarUpload(12, 'image/png');
      const next = await service.presignAvatarUpload(12, 'image/png');

      expect(next.key).not.toBe(current.key);
      expect(next.key.startsWith('avatars/12/')).toBe(true);
    });
  });

  describe('signAvatarGetUrl - cache URL đã ký (giảm CPU ký SigV4)', () => {
    beforeEach(() => mockGetSignedUrl.mockReset());

    it('cùng key gọi nhiều lần -> chỉ ký 1 lần, trả cùng URL', async () => {
      mockGetSignedUrl.mockResolvedValue('https://signed.example/a.webp?sig=1');
      const a = await service.signAvatarGetUrl('avatars/1.webp');
      const b = await service.signAvatarGetUrl('avatars/1.webp');
      expect(a).toBe(b);
      expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
    });

    it('key khác nhau -> ký riêng từng key', async () => {
      mockGetSignedUrl.mockResolvedValue('https://signed.example/x');
      await service.signAvatarGetUrl('avatars/1.webp');
      await service.signAvatarGetUrl('avatars/2.webp');
      expect(mockGetSignedUrl).toHaveBeenCalledTimes(2);
    });

    it('invalidateAvatarUrl -> lần sau ký URL mới', async () => {
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.example/old').mockResolvedValueOnce('https://signed.example/new');
      expect(await service.signAvatarGetUrl('avatars/1.webp')).toContain('old');
      service.invalidateAvatarUrl('avatars/1.webp');
      expect(await service.signAvatarGetUrl('avatars/1.webp')).toContain('new');
    });

    it('quá 30 phút -> ký lại', async () => {
      const spy = jest.spyOn(Date, 'now');
      spy.mockReturnValue(1_000_000);
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.example/1').mockResolvedValueOnce('https://signed.example/2');
      await service.signAvatarGetUrl('avatars/1.webp');
      spy.mockReturnValue(1_000_000 + 31 * 60 * 1000);
      expect(await service.signAvatarGetUrl('avatars/1.webp')).toContain('/2');
      spy.mockRestore();
    });
  });

  describe('assertUploadedSizeWithinLimit', () => {
    it('không throw nếu dung lượng object trong giới hạn', async () => {
      mockSend.mockResolvedValueOnce({ ContentLength: 500 * 1024 });

      await expect(
        service.assertUploadedSizeWithinLimit('az-imgs-avatars-workbase', 'avatars/1/A.png', 1024),
      ).resolves.toBeUndefined();
    });

    it('throw BadRequestException + tự xoá object nếu vượt giới hạn', async () => {
      mockSend
        .mockResolvedValueOnce({ ContentLength: 5000 * 1024 }) // HeadObjectCommand
        .mockResolvedValueOnce({}); // DeleteObjectCommand (dọn object quá khổ)

      await expect(
        service.assertUploadedSizeWithinLimit('az-imgs-avatars-workbase', 'avatars/1/A.png', 1024),
      ).rejects.toThrow(BadRequestException);

      expect(mockSend).toHaveBeenCalledTimes(2);
      const deleteCommand = mockSend.mock.calls[1][0];
      expect(deleteCommand.commandName).toBe('DeleteObjectCommand');
    });
  });

  describe('[BUG-FIX S3] assertUploadedSizeWithinLimit kiểm Content-Type thật đã lưu trên B2', () => {
    it('object được PUT với Content-Type text/html (presign không ký content-type) -> xoá + BadRequest', async () => {
      mockSend
        .mockResolvedValueOnce({
          ContentLength: 10 * 1024,
          ContentType: 'text/html',
        }) // HeadObjectCommand
        .mockResolvedValueOnce({}); // DeleteObjectCommand

      await expect(
        service.assertUploadedSizeWithinLimit(
          'az-imgs-avatars-workbase',
          'avatars/1/A_1a2b3c4d.png',
          1024,
        ),
      ).rejects.toThrow(BadRequestException);
      const deleteCommand = mockSend.mock.calls[1][0];
      expect(deleteCommand.commandName).toBe('DeleteObjectCommand');
    });

    it('image/svg+xml cũng bị từ chối (SVG có thể chứa script)', async () => {
      mockSend
        .mockResolvedValueOnce({
          ContentLength: 1024,
          ContentType: 'image/svg+xml',
        })
        .mockResolvedValueOnce({});
      await expect(
        service.assertUploadedSizeWithinLimit(
          'az-imgs-avatars-workbase',
          'avatars/1/A_1a2b3c4d.png',
          1024,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('ảnh hợp lệ (kể cả có tham số charset/viết hoa) -> cho qua, không xoá', async () => {
      mockSend.mockResolvedValueOnce({
        ContentLength: 1024,
        ContentType: 'IMAGE/PNG; charset=binary',
      });
      await expect(
        service.assertUploadedSizeWithinLimit(
          'az-imgs-avatars-workbase',
          'avatars/1/A_1a2b3c4d.png',
          1024,
        ),
      ).resolves.toBeUndefined();
      expect(mockSend).toHaveBeenCalledTimes(1);
    });
  });

  // ----------------------------------------------------------------------
  // AUDIT LOG - PATCH /uploads/limits đổi cấu hình hệ thống.
  // (presign avatar/attachment KHÔNG audit: không ghi DB.)
  // ----------------------------------------------------------------------
  describe('updateLimits - audit log', () => {
    const dto = { avatarMaxSizeKb: 2048, leaveAttachmentMaxSizeKb: 3000, leaveAttachmentMaxCount: 8 };

    it('ghi UPDATE_UPLOAD_LIMITS với old = giới hạn CŨ (đọc trước khi ghi) và new = giới hạn mới', async () => {
      const rowsOld = [
        { key: 'upload_avatar_max_size_kb', value: '1024' },
        { key: 'upload_leave_attachment_max_size_kb', value: '1536' },
        { key: 'upload_leave_attachment_max_count', value: '5' },
      ];
      const rowsNew = [
        { key: 'upload_avatar_max_size_kb', value: '2048' },
        { key: 'upload_leave_attachment_max_size_kb', value: '3000' },
        { key: 'upload_leave_attachment_max_count', value: '8' },
      ];
      mockSettingRepo.find.mockResolvedValueOnce(rowsOld).mockResolvedValueOnce(rowsNew);

      const result = await service.updateLimits(dto, 7);

      expect(mockSettingRepo.find.mock.invocationCallOrder[0]).toBeLessThan(mockSettingRepo.save.mock.invocationCallOrder[0]);
      expect(result).toEqual(dto);
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        7, 'UPDATE_UPLOAD_LIMITS', 'setting', 0,
        { avatarMaxSizeKb: 1024, leaveAttachmentMaxSizeKb: 1536, leaveAttachmentMaxCount: 5 },
        dto,
      );
    });

    it('không truyền callerId -> không ghi log', async () => {
      await service.updateLimits(dto);
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });
  });
});
