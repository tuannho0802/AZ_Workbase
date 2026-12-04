import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Density, SidebarConfig, SidebarTheme, ThemeMode, UserPreference } from '../../database/entities/user-preference.entity';
import { UserCustomFont } from '../../database/entities/user-custom-font.entity';
import { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import {
  BUILTIN_FONT_KEYS,
  CUSTOM_FONT_MAX_BYTES,
  CUSTOM_FONT_MAX_PER_USER,
  GROUP_ID_PATTERN,
  NAV_KEY_PATTERN,
  SIDEBAR_GROUP_NAME_MAX,
  SIDEBAR_MAX_GROUPS,
  SIDEBAR_MAX_KEYS,
  THEME_MODES,
  FONT_SIZES,
  SIDEBAR_THEMES,
} from './user-preferences.constants';

export interface UserPreferencesView {
  themeMode: ThemeMode;
  primaryColor: string | null;
  fontFamily: string;
  fontSize: number | null;
  density: Density;
  sidebarTheme: SidebarTheme;
  sidebarConfig: SidebarConfig | null;
  customFonts: CustomFontView[];
}

export interface CustomFontView {
  id: number;
  name: string;
  fileName: string;
  format: string;
  sizeBytes: number;
  createdAt: Date;
}

const DEFAULTS = {
  themeMode: 'light' as const,
  primaryColor: null,
  fontFamily: 'default',
  fontSize: null,
  density: 'comfortable' as const,
  sidebarTheme: 'dark' as const,
  sidebarConfig: null,
};

/** Nhận diện định dạng font qua "magic bytes" (KHÔNG tin đuôi file / mimetype trình duyệt gửi). */
export function detectFontFormat(buf: Buffer): 'woff2' | 'woff' | 'ttf' | 'otf' | null {
  if (!buf || buf.length < 4) return null;
  const sig = buf.subarray(0, 4).toString('latin1');
  if (sig === 'wOF2') return 'woff2';
  if (sig === 'wOFF') return 'woff';
  if (sig === 'OTTO') return 'otf';
  if (sig === 'true' || buf.readUInt32BE(0) === 0x00010000) return 'ttf';
  return null;
}

/**
 * Làm sạch cấu hình Sidebar do client gửi: chỉ giữ nav key hợp lệ (chữ thường/số/gạch), bỏ trùng, giới hạn số lượng,
 * tên nhóm cắt ≤ 40 ký tự; một mục chỉ thuộc 1 nhóm (lần xuất hiện đầu thắng). Không kiểm tra key có tồn tại trong
 * menu thật hay không (menu nằm ở FE) - FE tự bỏ qua key lạ và tự thêm mục mới vào cuối.
 */
export function sanitizeSidebarConfig(raw: unknown): SidebarConfig | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('sidebarConfig không hợp lệ');
  const r = raw as Record<string, unknown>;
  const cleanKeys = (v: unknown, seen: Set<string>): string[] => {
    if (!Array.isArray(v)) return [];
    const out: string[] = [];
    for (const k of v) {
      if (typeof k !== 'string' || !NAV_KEY_PATTERN.test(k) || seen.has(k)) continue;
      seen.add(k);
      out.push(k);
      if (seen.size >= SIDEBAR_MAX_KEYS) break;
    }
    return out;
  };
  const order = cleanKeys(r.order, new Set());
  let groups: SidebarConfig['groups'] = null;
  if (Array.isArray(r.groups)) {
    const seenKeys = new Set<string>();
    const seenIds = new Set<string>();
    groups = [];
    for (const g of r.groups.slice(0, SIDEBAR_MAX_GROUPS)) {
      if (!g || typeof g !== 'object') continue;
      const gg = g as Record<string, unknown>;
      const id = typeof gg.id === 'string' && GROUP_ID_PATTERN.test(gg.id) ? gg.id : null;
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      const name = (typeof gg.name === 'string' ? gg.name : '').trim().slice(0, SIDEBAR_GROUP_NAME_MAX) || 'Nhóm';
      groups.push({ id, name, keys: cleanKeys(gg.keys, seenKeys) });
    }
  } else if (r.groups !== null && r.groups !== undefined) {
    throw new BadRequestException('sidebarConfig.groups phải là mảng hoặc null');
  }
  return { order, groupsEnabled: r.groupsEnabled === true, groups };
}

/**
 * Cài đặt hiển thị cá nhân (màu, font, sáng/tối, sidebar) + font tự upload. Mọi thao tác chỉ trên dữ liệu CỦA CHÍNH
 * người gọi (userId lấy từ JWT) - không có API đọc/sửa cài đặt người khác.
 */
@Injectable()
export class UserPreferencesService {
  constructor(
    @InjectRepository(UserPreference) private readonly prefRepo: Repository<UserPreference>,
    @InjectRepository(UserCustomFont) private readonly fontRepo: Repository<UserCustomFont>,
  ) {}

  async getMine(userId: number): Promise<UserPreferencesView> {
    const [pref, fonts] = await Promise.all([this.prefRepo.findOne({ where: { userId } }), this.listFonts(userId)]);
    return this.toView(pref, fonts);
  }

  async updateMine(userId: number, dto: UpdateUserPreferencesDto): Promise<UserPreferencesView> {
    const fonts = await this.listFonts(userId);
    if (dto.fontFamily !== undefined) this.assertFontKey(dto.fontFamily, fonts);
    let pref = await this.prefRepo.findOne({ where: { userId } });
    if (!pref) pref = this.prefRepo.create({ userId, ...DEFAULTS });
    if (dto.themeMode !== undefined) pref.themeMode = dto.themeMode;
    if (dto.primaryColor !== undefined) pref.primaryColor = dto.primaryColor ? dto.primaryColor.toLowerCase() : null;
    if (dto.fontFamily !== undefined) pref.fontFamily = dto.fontFamily;
    if (dto.fontSize !== undefined) pref.fontSize = dto.fontSize;
    if (dto.density !== undefined) pref.density = dto.density;
    if (dto.sidebarTheme !== undefined) pref.sidebarTheme = dto.sidebarTheme;
    if (dto.sidebarConfig !== undefined) pref.sidebarConfig = sanitizeSidebarConfig(dto.sidebarConfig);
    const saved = await this.prefRepo.save(pref);
    return this.toView(saved, fonts);
  }

  /** Về toàn bộ mặc định (giữ lại font đã upload). */
  async resetMine(userId: number): Promise<UserPreferencesView> {
    await this.prefRepo.delete({ userId });
    return this.toView(null, await this.listFonts(userId));
  }

  async listFonts(userId: number): Promise<CustomFontView[]> {
    const rows = await this.fontRepo.find({
      where: { userId },
      order: { createdAt: 'ASC' },
      select: ['id', 'name', 'fileName', 'format', 'sizeBytes', 'createdAt'],
    });
    return rows.map((f) => ({ id: f.id, name: f.name, fileName: f.fileName, format: f.format, sizeBytes: f.sizeBytes, createdAt: f.createdAt }));
  }

  async uploadFont(userId: number, file: { originalname: string; size: number; buffer: Buffer } | undefined, name?: string): Promise<CustomFontView> {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa chọn file font');
    if (file.size > CUSTOM_FONT_MAX_BYTES || file.buffer.length > CUSTOM_FONT_MAX_BYTES) {
      throw new BadRequestException(`File font tối đa ${CUSTOM_FONT_MAX_BYTES / 1024 / 1024}MB`);
    }
    const format = detectFontFormat(file.buffer);
    if (!format) throw new BadRequestException('File không phải font hợp lệ (chỉ nhận .woff2, .woff, .ttf, .otf)');
    const count = await this.fontRepo.count({ where: { userId } });
    if (count >= CUSTOM_FONT_MAX_PER_USER) {
      throw new BadRequestException(`Tối đa ${CUSTOM_FONT_MAX_PER_USER} font tự upload - xoá bớt font cũ trước`);
    }
    const fileName = (file.originalname || 'font').slice(0, 255);
    const displayName = ((name ?? '').trim() || fileName.replace(/\.(woff2?|ttf|otf)$/i, '')).slice(0, 100) || 'Font tuỳ chỉnh';
    const saved = await this.fontRepo.save(
      this.fontRepo.create({ userId, name: displayName, fileName, format, sizeBytes: file.buffer.length, data: file.buffer }),
    );
    return { id: saved.id, name: saved.name, fileName: saved.fileName, format: saved.format, sizeBytes: saved.sizeBytes, createdAt: saved.createdAt };
  }

  /** Lấy dữ liệu file font - CHỈ của chính user (font người khác = 404, không lộ là có tồn tại). */
  async getFontFile(userId: number, id: number): Promise<{ data: Buffer; format: string; fileName: string }> {
    const font = await this.fontRepo
      .createQueryBuilder('f')
      .addSelect('f.data')
      .where('f.id = :id AND f.user_id = :userId', { id, userId })
      .getOne();
    if (!font) throw new NotFoundException('Không tìm thấy font');
    return { data: font.data, format: font.format, fileName: font.fileName };
  }

  /** Xoá font; nếu đang dùng font này thì tự về font mặc định. */
  async deleteFont(userId: number, id: number): Promise<{ success: true }> {
    const res = await this.fontRepo.delete({ id, userId });
    if (!res.affected) throw new NotFoundException('Không tìm thấy font');
    await this.prefRepo.update({ userId, fontFamily: `custom:${id}` }, { fontFamily: 'default' });
    return { success: true };
  }

  private assertFontKey(key: string, fonts: CustomFontView[]) {
    if ((BUILTIN_FONT_KEYS as readonly string[]).includes(key)) return;
    const m = /^custom:(\d+)$/.exec(key);
    if (m && fonts.some((f) => f.id === Number(m[1]))) return;
    throw new BadRequestException('Font không hợp lệ');
  }

  private toView(pref: UserPreference | null, fonts: CustomFontView[]): UserPreferencesView {
    return {
      themeMode: (THEME_MODES as readonly string[]).includes(pref?.themeMode ?? '') ? (pref!.themeMode as ThemeMode) : 'light',
      primaryColor: pref?.primaryColor ?? null,
      fontFamily: pref?.fontFamily ?? 'default',
      fontSize: pref?.fontSize != null && (FONT_SIZES as readonly number[]).includes(pref.fontSize) ? pref.fontSize : null,
      density: pref?.density === 'compact' ? 'compact' : 'comfortable',
      sidebarTheme: (SIDEBAR_THEMES as readonly string[]).includes(pref?.sidebarTheme ?? '') ? (pref!.sidebarTheme as SidebarTheme) : 'dark',
      sidebarConfig: pref?.sidebarConfig ?? null,
      customFonts: fonts,
    };
  }
}
