import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { UserPreferencesService, detectFontFormat, sanitizeSidebarConfig } from './user-preferences.service';

// Font mẫu nhỏ tự dựng (fontTools): đủ 134 ký tự tiếng Việt có dấu / chỉ Latin cơ bản.
const VI_FULL = fs.readFileSync(path.join(__dirname, '__fixtures__/vi-full.ttf'));
const LATIN = fs.readFileSync(path.join(__dirname, '__fixtures__/latin-only.ttf'));

describe('detectFontFormat', () => {
  it('nhận diện woff2 / woff / otf / ttf theo magic bytes', () => {
    expect(detectFontFormat(Buffer.from('wOF2xxxx'))).toBe('woff2');
    expect(detectFontFormat(Buffer.from('wOFFxxxx'))).toBe('woff');
    expect(detectFontFormat(Buffer.from('OTTOxxxx'))).toBe('otf');
    expect(detectFontFormat(Buffer.from([0, 1, 0, 0, 9, 9]))).toBe('ttf');
    expect(detectFontFormat(Buffer.from('truexxxx'))).toBe('ttf');
  });
  it('từ chối file không phải font (vd PNG, file rỗng)', () => {
    expect(detectFontFormat(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(detectFontFormat(Buffer.alloc(0))).toBeNull();
  });
});

describe('sanitizeSidebarConfig', () => {
  it('null -> null (về mặc định)', () => {
    expect(sanitizeSidebarConfig(null)).toBeNull();
  });
  it('bỏ key sai định dạng/trùng, mỗi mục chỉ ở 1 nhóm, cắt tên nhóm, groupsEnabled chỉ true khi đúng true', () => {
    const out = sanitizeSidebarConfig({
      order: ['customers', 'customers', 'BAD KEY', 'users', 5],
      groupsEnabled: 'yes',
      groups: [
        { id: 'g1', name: '  Khách hàng  ', keys: ['customers', 'chia-data'] },
        { id: 'g1', name: 'trùng id', keys: ['users'] },
        { id: 'g2', name: 'x'.repeat(80), keys: ['customers', 'users'] },
        { id: 'bad id!', name: 'sai id', keys: ['reports'] },
      ],
    });
    expect(out).toEqual({
      v: 2,
      hidden: [],
      favorites: [],
      order: ['customers', 'users'],
      groupsEnabled: false,
      groups: [
        { id: 'g1', name: 'Khách hàng', keys: ['customers', 'chia-data'] },
        { id: 'g2', name: 'x'.repeat(40), keys: ['users'] },
      ],
    });
  });
  it('v2: ghim ≤ 8 giữ thứ tự, ghim thắng ẩn, không ẩn được cai-dat, bỏ key rác', () => {
    const fav = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a1'];
    const out = sanitizeSidebarConfig({ order: [], groupsEnabled: true, groups: null, favorites: fav, hidden: ['a2', 'cai-dat', 'storage-img', 'BAD', 'storage-img'] });
    expect(out!.favorites).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']);
    expect(out!.hidden).toEqual(['storage-img']);
    expect(out!.v).toBe(2);
  });
  it('cấu hình v1 (không có hidden/favorites) vẫn nhận -> mảng rỗng', () => {
    const out = sanitizeSidebarConfig({ order: ['users'], groupsEnabled: false, groups: null });
    expect(out).toEqual({ v: 2, order: ['users'], groupsEnabled: false, groups: null, hidden: [], favorites: [] });
  });
  it('groups không phải mảng/null -> 400', () => {
    expect(() => sanitizeSidebarConfig({ order: [], groups: 'x' })).toThrow(BadRequestException);
  });
});

describe('UserPreferencesService', () => {
  const prefRepo = {
    findOne: jest.fn(),
    create: jest.fn((d) => ({ ...d })),
    save: jest.fn(async (d) => d),
    delete: jest.fn(),
    update: jest.fn(),
  };
  const qb = { addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn() };
  const fontRepo = {
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn((d) => ({ ...d })),
    save: jest.fn(async (d) => ({ id: 7, createdAt: new Date('2026-12-03'), ...d })),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(() => qb),
  };
  (fontRepo as Record<string, unknown>).update = jest.fn();
  const sharedFonts = { exists: jest.fn(async (id: number) => id === 3) };
  let service: UserPreferencesService;

  beforeEach(() => {
    jest.clearAllMocks();
    fontRepo.find.mockResolvedValue([]);
    fontRepo.count.mockResolvedValue(0);
    service = new UserPreferencesService(prefRepo as never, fontRepo as never, sharedFonts as never);
  });

  it('chưa có cài đặt -> trả mặc định (sáng, font default, sidebar null)', async () => {
    prefRepo.findOne.mockResolvedValue(null);
    await expect(service.getMine(1)).resolves.toEqual({
      themeMode: 'light',
      primaryColor: null,
      fontFamily: 'default',
      fontSize: null,
      density: 'comfortable',
      sidebarTheme: 'dark',
      sidebarConfig: null,
      customFonts: [],
    });
  });

  it('GĐ C: lưu cỡ chữ + mật độ + kiểu sidebar; fontSize null = về mặc định; giá trị lạ trong DB -> mặc định', async () => {
    prefRepo.findOne.mockResolvedValueOnce(null);
    const out = await service.updateMine(5, { fontSize: 16, density: 'compact', sidebarTheme: 'light' });
    expect(out).toMatchObject({ fontSize: 16, density: 'compact', sidebarTheme: 'light' });
    prefRepo.findOne.mockResolvedValueOnce({ userId: 5, themeMode: 'light', primaryColor: null, fontFamily: 'default', fontSize: 16, density: 'compact', sidebarTheme: 'light', sidebarConfig: null });
    await expect(service.updateMine(5, { fontSize: null })).resolves.toMatchObject({ fontSize: null, density: 'compact' });
    prefRepo.findOne.mockResolvedValueOnce({ userId: 5, themeMode: 'light', primaryColor: null, fontFamily: 'default', fontSize: 99, density: 'x', sidebarTheme: 'neon', sidebarConfig: null });
    await expect(service.getMine(5)).resolves.toMatchObject({ fontSize: null, density: 'comfortable', sidebarTheme: 'dark' });
  });

  it('cập nhật 1 phần: tạo dòng mới khi chưa có, màu về chữ thường, field không gửi giữ mặc định', async () => {
    prefRepo.findOne.mockResolvedValue(null);
    const out = await service.updateMine(3, { themeMode: 'dark', primaryColor: '#722ED1' });
    expect(prefRepo.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 3, themeMode: 'dark', primaryColor: '#722ed1', fontFamily: 'default' }));
    expect(out.themeMode).toBe('dark');
  });

  it('[A3] 2 lần lưu ĐẦU TIÊN đồng thời: lần thua vướng UNIQUE(user_id) -> đọc lại dòng vừa tạo và cập nhật, KHÔNG 500, KHÔNG ghi đè field kia', async () => {
    const dup = Object.assign(
      new Error("Duplicate entry '8' for key 'UQ_user_preferences_user'"),
      { code: 'ER_DUP_ENTRY', errno: 1062 },
    );
    const winnerRow = {
      id: 1,
      userId: 8,
      themeMode: 'dark',
      primaryColor: null,
      fontFamily: 'default',
      fontSize: null,
      density: 'comfortable',
      sidebarTheme: 'dark',
      sidebarConfig: null,
    };
    prefRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winnerRow);
    prefRepo.save.mockRejectedValueOnce(dup);
    const out = await service.updateMine(8, { density: 'compact' });
    expect(out).toMatchObject({ themeMode: 'dark', density: 'compact' });
    expect(prefRepo.save).toHaveBeenCalledTimes(2);
    expect(prefRepo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 1, themeMode: 'dark', density: 'compact' }),
    );
  });

  it('[A3] lỗi DB khác khi tạo dòng mới -> vẫn ném ra (không nuốt lỗi)', async () => {
    prefRepo.findOne.mockResolvedValueOnce(null);
    prefRepo.save.mockRejectedValueOnce(new Error('db down'));
    await expect(service.updateMine(8, { density: 'compact' })).rejects.toThrow(
      'db down',
    );
    expect(prefRepo.save).toHaveBeenCalledTimes(1);
  });

  it("chế độ 'Theo hệ thống' (system) được lưu và trả lại đúng; giá trị lạ trong DB -> 'light'", async () => {
    prefRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.updateMine(4, { themeMode: 'system' })).resolves.toMatchObject({ themeMode: 'system' });
    prefRepo.findOne.mockResolvedValueOnce({ userId: 4, themeMode: 'neon', primaryColor: null, fontFamily: 'default', sidebarConfig: null });
    await expect(service.getMine(4)).resolves.toMatchObject({ themeMode: 'light' });
  });

  it('font không có trong danh sách / font tự upload của người khác -> 400', async () => {
    await expect(service.updateMine(1, { fontFamily: 'comic-sans' })).rejects.toThrow(BadRequestException);
    await expect(service.updateMine(1, { fontFamily: 'custom:99' })).rejects.toThrow(BadRequestException);
  });

  it('chọn font tự upload của chính mình -> hợp lệ', async () => {
    fontRepo.find.mockResolvedValue([{ id: 5, name: 'A', fileName: 'a.woff2', format: 'woff2', sizeBytes: 10, createdAt: new Date() }]);
    prefRepo.findOne.mockResolvedValue({ userId: 1, themeMode: 'light', primaryColor: null, fontFamily: 'default', sidebarConfig: null });
    await expect(service.updateMine(1, { fontFamily: 'custom:5' })).resolves.toMatchObject({ fontFamily: 'custom:5' });
  });

  it('upload font: từ chối file không phải font, quá số lượng; nhận font hợp lệ + đo độ phủ tiếng Việt (GĐ E)', async () => {
    await expect(service.uploadFont(1, { originalname: 'a.png', size: 4, buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })).rejects.toThrow(BadRequestException);
    fontRepo.count.mockResolvedValueOnce(5);
    await expect(service.uploadFont(1, { originalname: 'a.ttf', size: VI_FULL.length, buffer: VI_FULL })).rejects.toThrow(/Tối đa 5/);
    const ok = await service.uploadFont(1, { originalname: 'Be Vietnam.ttf', size: VI_FULL.length, buffer: VI_FULL });
    expect(ok).toMatchObject({ id: 7, name: 'Be Vietnam', format: 'ttf', sizeBytes: VI_FULL.length, viCoverage: 100, viMissing: '' });
    const latin = await service.uploadFont(1, { originalname: 'latin.ttf', size: LATIN.length, buffer: LATIN });
    expect(latin.viCoverage).toBeLessThan(100);
    expect(latin.viMissing).toContain('ặ');
  });

  it('file đúng magic bytes nhưng hỏng -> 400 (không lưu)', async () => {
    await expect(service.uploadFont(1, { originalname: 'x.woff2', size: 8, buffer: Buffer.from('wOF2data') })).rejects.toThrow(/hỏng/);
    expect(fontRepo.save).not.toHaveBeenCalled();
  });

  it('GĐ E: "Kiểm tra lại" font cũ -> tính & lưu độ phủ; font người khác -> 404', async () => {
    qb.getOne.mockResolvedValueOnce({ id: 5, name: 'A', fileName: 'a.ttf', format: 'ttf', sizeBytes: 1, data: LATIN, viCoverage: null, viMissing: null, createdAt: new Date() });
    const r = await service.checkFont(1, 5);
    expect(r.viCoverage).toBeLessThan(100);
    expect((fontRepo as unknown as { update: jest.Mock }).update).toHaveBeenCalledWith({ id: 5, userId: 1 }, expect.objectContaining({ viCoverage: r.viCoverage }));
    qb.getOne.mockResolvedValueOnce(null);
    await expect(service.checkFont(2, 5)).rejects.toThrow(NotFoundException);
  });

  it('GĐ E: chọn font dùng chung còn tồn tại -> hợp lệ; đã xoá -> 400', async () => {
    prefRepo.findOne.mockResolvedValue({ userId: 1, themeMode: 'light', primaryColor: null, fontFamily: 'default', sidebarConfig: null });
    await expect(service.updateMine(1, { fontFamily: 'shared:3' })).resolves.toMatchObject({ fontFamily: 'shared:3' });
    await expect(service.updateMine(1, { fontFamily: 'shared:4' })).rejects.toThrow(BadRequestException);
  });

  it('upload font quá 2MB -> 400', async () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    big.write('wOF2');
    await expect(service.uploadFont(1, { originalname: 'big.woff2', size: big.length, buffer: big })).rejects.toThrow(/tối đa 2MB/);
  });

  it('xoá font đang dùng -> tự về font mặc định; font không thuộc mình -> 404', async () => {
    fontRepo.delete.mockResolvedValueOnce({ affected: 1 });
    await service.deleteFont(1, 5);
    expect(fontRepo.delete).toHaveBeenCalledWith({ id: 5, userId: 1 });
    expect(prefRepo.update).toHaveBeenCalledWith({ userId: 1, fontFamily: 'custom:5' }, { fontFamily: 'default' });
    fontRepo.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(service.deleteFont(1, 6)).rejects.toThrow(NotFoundException);
  });

  it('tải file font chỉ theo đúng user (query lọc user_id) - không có -> 404', async () => {
    qb.getOne.mockResolvedValueOnce(null);
    await expect(service.getFontFile(2, 5)).rejects.toThrow(NotFoundException);
    expect(qb.where).toHaveBeenCalledWith('f.id = :id AND f.user_id = :userId', { id: 5, userId: 2 });
  });
});
