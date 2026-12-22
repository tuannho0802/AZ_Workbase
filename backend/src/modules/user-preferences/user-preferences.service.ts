import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Density, SidebarConfig, SidebarTheme, ThemeMode, UserPreference } from '../../database/entities/user-preference.entity';
import { UserCustomFont } from '../../database/entities/user-custom-font.entity';
import { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import { checkVietnameseCoverage } from './font-coverage';
import { SharedFontsService } from '../shared-fonts/shared-fonts.service';
import {
  BUILTIN_FONT_KEYS,
  CUSTOM_FONT_MAX_BYTES,
  CUSTOM_FONT_MAX_PER_USER,
  GROUP_ID_PATTERN,
  NAV_KEY_PATTERN,
  SIDEBAR_GROUP_NAME_MAX,
  SIDEBAR_MAX_GROUPS,
  SIDEBAR_MAX_KEYS,
  SIDEBAR_MAX_FAVORITES,
  SIDEBAR_UNHIDEABLE_KEYS,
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
  /** GĐ E: % ký tự tiếng Việt có dấu có trong font; null = font upload trước GĐ E (chưa kiểm tra). */
  viCoverage: number | null;
  viMissing: string | null;
  createdAt: Date;
}

const FONT_VIEW_COLUMNS: (keyof UserCustomFont)[] = ['id', 'name', 'fileName', 'format', 'sizeBytes', 'viCoverage', 'viMissing', 'createdAt'];
const fontView = (f: UserCustomFont): CustomFontView => ({
  id: f.id,
  name: f.name,
  fileName: f.fileName,
  format: f.format,
  sizeBytes: f.sizeBytes,
  viCoverage: f.viCoverage ?? null,
  viMissing: f.viMissing ?? null,
  createdAt: f.createdAt,
});

const DEFAULTS = {
  themeMode: 'light' as const,
  primaryColor: null,
  fontFamily: 'default',
  fontSize: null,
  density: 'comfortable' as const,
  sidebarTheme: 'dark' as const,
  sidebarConfig: null,
};

/** Lỗi trùng khoá UNIQUE của MySQL/MariaDB (TypeORM QueryFailedError chép `code` của driver lên chính nó). */
function isDuplicateKeyError(err: unknown): boolean {
  const e = err as {
    code?: string;
    errno?: number;
    driverError?: { code?: string; errno?: number };
  } | null;
  return (
    !!e &&
    (e.code === 'ER_DUP_ENTRY' ||
      e.errno === 1062 ||
      e.driverError?.code === 'ER_DUP_ENTRY' ||
      e.driverError?.errno === 1062)
  );
}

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
 * v2 (GĐ D): `favorites` ≤ 8 (giữ thứ tự ghim), `hidden` ≤ 120, mục vừa ẩn vừa ghim -> bỏ khỏi `hidden` (ghim thắng),
 * `cai-dat` không bao giờ bị ẩn. Bản v1 (không có 2 mảng này) vẫn nhận bình thường, kết quả luôn có `v: 2`.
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
  const favorites = cleanKeys(r.favorites, new Set()).slice(0, SIDEBAR_MAX_FAVORITES);
  const fav = new Set(favorites);
  const hidden = cleanKeys(r.hidden, new Set()).filter(
    (k) => !fav.has(k) && !(SIDEBAR_UNHIDEABLE_KEYS as readonly string[]).includes(k),
  );
  return { v: 2, order, groupsEnabled: r.groupsEnabled === true, groups, hidden, favorites };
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
    private readonly sharedFonts: SharedFontsService,
  ) {}

  async getMine(userId: number): Promise<UserPreferencesView> {
    const [pref, fonts] = await Promise.all([this.prefRepo.findOne({ where: { userId } }), this.listFonts(userId)]);
    return this.toView(pref, fonts);
  }

  async updateMine(userId: number, dto: UpdateUserPreferencesDto): Promise<UserPreferencesView> {
    const fonts = await this.listFonts(userId);
    if (dto.fontFamily !== undefined) await this.assertFontKey(dto.fontFamily, fonts);
    // Làm sạch sidebarConfig TRƯỚC (có thể ném 400) để không phải làm lại khi thử lưu lần 2.
    const sidebarConfig =
      dto.sidebarConfig !== undefined
        ? sanitizeSidebarConfig(dto.sidebarConfig)
        : undefined;
    const apply = (pref: UserPreference): UserPreference => {
      if (dto.themeMode !== undefined) pref.themeMode = dto.themeMode;
      if (dto.primaryColor !== undefined)
        pref.primaryColor = dto.primaryColor
          ? dto.primaryColor.toLowerCase()
          : null;
      if (dto.fontFamily !== undefined) pref.fontFamily = dto.fontFamily;
      if (dto.fontSize !== undefined) pref.fontSize = dto.fontSize;
      if (dto.density !== undefined) pref.density = dto.density;
      if (dto.sidebarTheme !== undefined) pref.sidebarTheme = dto.sidebarTheme;
      if (sidebarConfig !== undefined) pref.sidebarConfig = sidebarConfig;
      return pref;
    };
    const existing = await this.prefRepo.findOne({ where: { userId } });
    if (existing)
      return this.toView(await this.prefRepo.save(apply(existing)), fonts);
    try {
      return this.toView(
        await this.prefRepo.save(
          apply(this.prefRepo.create({ userId, ...DEFAULTS })),
        ),
        fonts,
      );
    } catch (err) {
      // [AUDIT A3] Lần lưu ĐẦU TIÊN bị gọi 2 lần gần như đồng thời (đổi theme + kéo sidebar liên tiếp, 2 tab...):
      // cả 2 đều thấy "chưa có dòng" -> cả 2 INSERT -> lần sau vướng UNIQUE(user_id) = 500. Dòng đã có -> đọc lại
      // và áp phần thay đổi của request này lên dòng đó (không ghi đè field request kia vừa lưu bằng mặc định).
      if (!isDuplicateKeyError(err)) throw err;
      const winner = await this.prefRepo.findOne({ where: { userId } });
      if (!winner) throw err;
      return this.toView(await this.prefRepo.save(apply(winner)), fonts);
    }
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
      select: FONT_VIEW_COLUMNS,
    });
    return rows.map(fontView);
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
    // GĐ E (#12): đo độ phủ tiếng Việt - thiếu dấu KHÔNG chặn (FE cảnh báo); file hỏng -> 400.
    const coverage = checkVietnameseCoverage(file.buffer);
    const fileName = (file.originalname || 'font').slice(0, 255);
    const displayName = ((name ?? '').trim() || fileName.replace(/\.(woff2?|ttf|otf)$/i, '')).slice(0, 100) || 'Font tuỳ chỉnh';
    const saved = await this.fontRepo.save(
      this.fontRepo.create({ userId, name: displayName, fileName, format, sizeBytes: file.buffer.length, data: file.buffer, ...coverage }),
    );
    return fontView(saved);
  }

  /** "Kiểm tra lại" cho font upload trước GĐ E (cột NULL): tính độ phủ tiếng Việt và lưu. Chỉ font của chính mình. */
  async checkFont(userId: number, id: number): Promise<CustomFontView> {
    const font = await this.fontRepo
      .createQueryBuilder('f')
      .addSelect('f.data')
      .where('f.id = :id AND f.user_id = :userId', { id, userId })
      .getOne();
    if (!font) throw new NotFoundException('Không tìm thấy font');
    const coverage = checkVietnameseCoverage(font.data);
    await this.fontRepo.update({ id, userId }, coverage);
    return fontView({ ...font, ...coverage });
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

  private async assertFontKey(key: string, fonts: CustomFontView[]) {
    if ((BUILTIN_FONT_KEYS as readonly string[]).includes(key)) return;
    const m = /^custom:(\d+)$/.exec(key);
    if (m && fonts.some((f) => f.id === Number(m[1]))) return;
    // GĐ E (#10): font dùng chung còn tồn tại.
    const s = /^shared:(\d+)$/.exec(key);
    if (s && (await this.sharedFonts.exists(Number(s[1])))) return;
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
