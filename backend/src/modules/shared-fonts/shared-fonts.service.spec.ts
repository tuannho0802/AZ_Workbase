import * as fs from 'fs';
import * as path from 'path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import {
  SharedFontsService,
  decodeMultipartFileName,
} from './shared-fonts.service';

const VI_FULL = fs.readFileSync(path.join(__dirname, '../user-preferences/__fixtures__/vi-full.ttf'));
const file = (buf = VI_FULL, name = 'Công Ty.ttf') => ({ originalname: name, size: buf.length, buffer: buf });

describe('SharedFontsService (font dùng chung - GĐ E #10)', () => {
  const repo = {
    find: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    create: jest.fn((d) => ({ ...d })),
    save: jest.fn(async (d) => ({ id: 9, createdAt: new Date('2026-12-04'), ...d })),
    createQueryBuilder: jest.fn(),
  };
  const prefRepo = { count: jest.fn() };
  const tx = { findOne: jest.fn(), update: jest.fn(), delete: jest.fn() };
  const dataSource = {
    getRepository: jest.fn(() => prefRepo),
    transaction: jest.fn(async (cb: (m: typeof tx) => unknown) => cb(tx)),
  };
  const audit = { logActionAsync: jest.fn() };
  let s: SharedFontsService;

  beforeEach(() => {
    jest.clearAllMocks();
    repo.count.mockResolvedValue(0);
    repo.findOne.mockResolvedValue(null);
    s = new SharedFontsService(repo as never, dataSource as never, audit as never);
  });

  it('upload: kiểm tiếng Việt, lưu người tạo, ghi Audit CREATE_SHARED_FONT', async () => {
    const r = await s.upload(file(), '  Font   Công ty ', 1);
    expect(r).toMatchObject({ id: 9, name: 'Font Công ty', format: 'ttf', viCoverage: 100, viMissing: '' });
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 1 }));
    expect(audit.logActionAsync).toHaveBeenCalledWith(1, 'CREATE_SHARED_FONT', 'shared_font', 9, null, expect.objectContaining({ name: 'Font Công ty' }));
  });

  it('upload: tên trùng -> 409; quá 10 font -> 400; không phải font -> 400', async () => {
    repo.findOne.mockResolvedValueOnce({ id: 2, name: 'A' });
    await expect(s.upload(file(), 'A', 1)).rejects.toThrow(ConflictException);
    repo.count.mockResolvedValueOnce(10);
    await expect(s.upload(file(), 'B', 1)).rejects.toThrow(/Tối đa 10/);
    await expect(s.upload(file(Buffer.from('not a font')), 'C', 1)).rejects.toThrow(BadRequestException);
  });

  it('đổi tên: ghi Audit RENAME_SHARED_FONT; trùng tên font khác -> 409; không có -> 404', async () => {
    repo.findOne.mockResolvedValueOnce({ id: 3, name: 'Cũ' }).mockResolvedValueOnce(null);
    await expect(s.rename(3, 'Mới', 1)).resolves.toMatchObject({ name: 'Mới' });
    expect(audit.logActionAsync).toHaveBeenCalledWith(1, 'RENAME_SHARED_FONT', 'shared_font', 3, { name: 'Cũ' }, { name: 'Mới' });
    repo.findOne.mockResolvedValueOnce({ id: 3, name: 'Cũ' }).mockResolvedValueOnce({ id: 4, name: 'Mới' });
    await expect(s.rename(3, 'Mới', 1)).rejects.toThrow(ConflictException);
    repo.findOne.mockResolvedValueOnce(null);
    await expect(s.rename(99, 'X', 1)).rejects.toThrow(NotFoundException);
  });

  it('xoá: người đang dùng về font mặc định trong cùng transaction, trả số người ảnh hưởng, ghi Audit', async () => {
    tx.findOne.mockResolvedValueOnce({ id: 3, name: 'A', fileName: 'a.ttf' });
    tx.update.mockResolvedValueOnce({ affected: 4 });
    await expect(s.remove(3, 1)).resolves.toEqual({ success: true, affectedUsers: 4 });
    expect(tx.update).toHaveBeenCalledWith(expect.anything(), { fontFamily: 'shared:3' }, { fontFamily: 'default' });
    expect(tx.delete).toHaveBeenCalled();
    expect(audit.logActionAsync).toHaveBeenCalledWith(1, 'DELETE_SHARED_FONT', 'shared_font', 3, expect.anything(), { affectedUsers: 4 });
    tx.findOne.mockResolvedValueOnce(null);
    await expect(s.remove(5, 1)).rejects.toThrow(NotFoundException);
  });

  it('usage: đếm người đang dùng font', async () => {
    repo.count.mockResolvedValueOnce(1);
    prefRepo.count.mockResolvedValueOnce(2);
    await expect(s.usage(3)).resolves.toEqual({ users: 2 });
    expect(prefRepo.count).toHaveBeenCalledWith({ where: { fontFamily: 'shared:3' } });
  });

  it('getFile: ETag ổn định theo nội dung', async () => {
    const qb = { addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn() };
    repo.createQueryBuilder.mockReturnValue(qb);
    qb.getOne.mockResolvedValue({ id: 3, format: 'ttf', data: VI_FULL });
    const a = await s.getFile(3);
    const b = await s.getFile(3);
    expect(a.etag).toMatch(/^"[0-9a-f]{20}"$/);
    expect(a.etag).toBe(b.etag);
  });
  it('[BUG-FIX S6] upload/đổi tên song song cùng tên: DB báo ER_DUP_ENTRY (UNIQUE name) -> 409, không phải 500', async () => {
    const dup = Object.assign(new Error('Duplicate entry'), {
      code: 'ER_DUP_ENTRY',
    });
    repo.save.mockRejectedValueOnce(dup);
    await expect(s.upload(file(), 'Trùng', 1)).rejects.toThrow(
      ConflictException,
    );
    expect(audit.logActionAsync).not.toHaveBeenCalled();

    repo.findOne
      .mockResolvedValueOnce({ id: 3, name: 'Cũ' })
      .mockResolvedValueOnce(null);
    repo.save.mockRejectedValueOnce({ driverError: { code: 'ER_DUP_ENTRY' } });
    await expect(s.rename(3, 'Trùng', 1)).rejects.toThrow(ConflictException);
  });

  it('[BUG-FIX S5] tên file tiếng Việt bị multer đọc nhầm latin1 -> giải mã lại UTF-8 (file_name + tên hiển thị mặc định)', async () => {
    const mangled = Buffer.from('Phông chữ.ttf', 'utf8').toString('latin1');
    const r = await s.upload(file(VI_FULL, mangled), undefined, 1);
    expect(r.fileName).toBe('Phông chữ.ttf');
    expect(r.name).toBe('Phông chữ');
    // Không đụng tên đã đúng / ASCII / chuỗi latin1 thật không phải UTF-8.
    expect(decodeMultipartFileName('Công Ty.ttf')).toBe('Công Ty.ttf');
    expect(decodeMultipartFileName('Roboto.woff2')).toBe('Roboto.woff2');
    expect(decodeMultipartFileName('Phông chữ.ttf')).toBe('Phông chữ.ttf');
  });
});
