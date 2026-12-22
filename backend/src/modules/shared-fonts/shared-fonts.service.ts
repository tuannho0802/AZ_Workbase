import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import { SharedFont } from '../../database/entities/shared-font.entity';
import { UserPreference } from '../../database/entities/user-preference.entity';
import { AuditService } from '../audit/audit.service';
import { detectFontFormat } from '../user-preferences/user-preferences.service';
import { checkVietnameseCoverage } from '../user-preferences/font-coverage';
import { CUSTOM_FONT_MAX_BYTES, SHARED_FONT_MAX } from '../user-preferences/user-preferences.constants';

export interface SharedFontView {
  id: number;
  name: string;
  fileName: string;
  format: string;
  sizeBytes: number;
  viCoverage: number | null;
  viMissing: string | null;
  createdAt: Date;
}

type UploadedFontFile = { originalname: string; size: number; buffer: Buffer } | undefined;

const toView = (f: SharedFont): SharedFontView => ({
  id: f.id,
  name: f.name,
  fileName: f.fileName,
  format: f.format,
  sizeBytes: f.sizeBytes,
  viCoverage: f.viCoverage,
  viMissing: f.viMissing,
  createdAt: f.createdAt,
});

/**
 * [BUG-FIX S5] multer/busboy mặc định giải mã tên file trong multipart theo latin1, trong khi trình duyệt gửi byte
 * UTF-8 thô -> "Phông chữ.ttf" thành "PhÃ´ng chá»¯.ttf" (lưu vào `file_name` và thành TÊN HIỂN THỊ mặc định cho cả
 * công ty). Chỉ đổi khi chuỗi đúng là UTF-8 bị đọc nhầm latin1 (giải mã lại không sinh ký tự lỗi).
 */
export function decodeMultipartFileName(name: string): string {
  // Toàn ASCII, hoặc đã có ký tự ngoài latin1 (đã giải mã đúng) -> giữ nguyên.
  if (!/[\u0080-\uffff]/.test(name) || /[\u0100-\uffff]/.test(name))
    return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? name : decoded;
}

const isDuplicateEntry = (err: unknown): boolean => {
  const e = err as { code?: string; driverError?: { code?: string } } | null;
  return e?.code === 'ER_DUP_ENTRY' || e?.driverError?.code === 'ER_DUP_ENTRY';
};

/** Khoá font của font dùng chung trong `user_preferences.font_family`. */
export const sharedFontKey = (id: number) => `shared:${id}`;

/**
 * Font dùng chung của công ty (PLAN_USER_SETTINGS_V2 GĐ E - #10). Xem/tải file: mọi người đăng nhập; upload / đổi tên /
 * xoá: quyền `shared_fonts.manage` (kiểm ở controller). Ghi Audit cho mọi thay đổi.
 */
@Injectable()
export class SharedFontsService {
  constructor(
    @InjectRepository(SharedFont) private readonly repo: Repository<SharedFont>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<SharedFontView[]> {
    const rows = await this.repo.find({ order: { createdAt: 'ASC' } });
    return rows.map(toView);
  }

  async exists(id: number): Promise<boolean> {
    return (await this.repo.count({ where: { id } })) > 0;
  }

  async upload(file: UploadedFontFile, name: string | undefined, userId: number): Promise<SharedFontView> {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn file font');
    if (file.size > CUSTOM_FONT_MAX_BYTES || file.buffer.length > CUSTOM_FONT_MAX_BYTES) {
      throw new BadRequestException(`File font tối đa ${CUSTOM_FONT_MAX_BYTES / 1024 / 1024}MB`);
    }
    const format = detectFontFormat(file.buffer);
    if (!format) throw new BadRequestException('File không phải font hợp lệ (chỉ nhận .woff2, .woff, .ttf, .otf)');
    if ((await this.repo.count()) >= SHARED_FONT_MAX) {
      throw new BadRequestException(`Tối đa ${SHARED_FONT_MAX} font dùng chung - xoá bớt font cũ trước`);
    }
    const coverage = checkVietnameseCoverage(file.buffer);
    const fileName = (
      decodeMultipartFileName(file.originalname || '') || 'font'
    ).slice(0, 255);
    const displayName = this.cleanName(name) || fileName.replace(/\.(woff2?|ttf|otf)$/i, '').slice(0, 100) || 'Font công ty';
    await this.assertNameFree(displayName);
    const saved = await this.saveOrConflict(
      this.repo.create({ name: displayName, fileName, format, sizeBytes: file.buffer.length, data: file.buffer, createdBy: userId, ...coverage }),
      displayName,
    );
    this.audit.logActionAsync(userId, 'CREATE_SHARED_FONT', 'shared_font', saved.id, null, {
      name: saved.name,
      fileName,
      format,
      sizeBytes: saved.sizeBytes,
      viCoverage: coverage.viCoverage,
    });
    return toView(saved);
  }

  async rename(id: number, name: string, userId: number): Promise<SharedFontView> {
    const font = await this.repo.findOne({ where: { id } });
    if (!font) throw new NotFoundException('Không tìm thấy font');
    const clean = this.cleanName(name);
    if (!clean) throw new BadRequestException('Tên font không được để trống');
    if (clean === font.name) return toView(font);
    await this.assertNameFree(clean, id);
    const old = font.name;
    font.name = clean;
    const saved = await this.saveOrConflict(font, clean);
    this.audit.logActionAsync(userId, 'RENAME_SHARED_FONT', 'shared_font', id, { name: old }, { name: clean });
    return toView(saved);
  }

  /** Số người đang dùng font này - để FE hỏi xác nhận trước khi xoá. */
  async usage(id: number): Promise<{ users: number }> {
    if (!(await this.exists(id))) throw new NotFoundException('Không tìm thấy font');
    const users = await this.dataSource.getRepository(UserPreference).count({ where: { fontFamily: sharedFontKey(id) } });
    return { users };
  }

  /** Xoá font + đưa người đang dùng về font mặc định (cùng 1 transaction). */
  async remove(id: number, userId: number): Promise<{ success: true; affectedUsers: number }> {
    const result = await this.dataSource.transaction(async (m) => {
      const font = await m.findOne(SharedFont, { where: { id } });
      if (!font) throw new NotFoundException('Không tìm thấy font');
      const upd = await m.update(UserPreference, { fontFamily: sharedFontKey(id) }, { fontFamily: 'default' });
      await m.delete(SharedFont, { id });
      return { font, affected: upd.affected ?? 0 };
    });
    this.audit.logActionAsync(userId, 'DELETE_SHARED_FONT', 'shared_font', id, { name: result.font.name, fileName: result.font.fileName }, {
      affectedUsers: result.affected,
    });
    return { success: true, affectedUsers: result.affected };
  }

  async getFile(id: number): Promise<{ data: Buffer; format: string; etag: string }> {
    const font = await this.repo.createQueryBuilder('f').addSelect('f.data').where('f.id = :id', { id }).getOne();
    if (!font) throw new NotFoundException('Không tìm thấy font');
    const etag = `"${createHash('sha1').update(font.data).digest('hex').slice(0, 20)}"`;
    return { data: font.data, format: font.format, etag };
  }

  private cleanName(name: string | undefined): string {
    return (name ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
  }

  /**
   * [BUG-FIX S6] `assertNameFree` rồi mới `save` là check-then-insert: 2 request cùng tên chạy song song (bấm Upload/Lưu
   * 2 lần, 2 Admin cùng lúc) đều qua bước kiểm, request sau đụng UNIQUE(name) của DB -> 500. Đổi thành 409 như kiểm tay.
   */
  private async saveOrConflict(
    entity: SharedFont,
    name: string,
  ): Promise<SharedFont> {
    try {
      return await this.repo.save(entity);
    } catch (err) {
      if (isDuplicateEntry(err))
        throw new ConflictException(`Đã có font dùng chung tên "${name}"`);
      throw err;
    }
  }

  private async assertNameFree(name: string, exceptId?: number) {
    const found = await this.repo.findOne({ where: { name } });
    if (found && found.id !== exceptId) throw new ConflictException(`Đã có font dùng chung tên "${name}"`);
  }
}
