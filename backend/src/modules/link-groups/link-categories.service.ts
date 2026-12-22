import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LinkCategory } from '../../database/entities/link-category.entity';
import { LinkGroup } from '../../database/entities/link-group.entity';
import { CreateLinkCategoryDto } from './dto/create-link-category.dto';
import { UpdateLinkCategoryDto } from './dto/update-link-category.dto';
import { AuditService } from '../audit/audit.service';
import { normalizeSearchableText } from '../../common/utils/text-normalize.util';

const dbErrorCode = (err: unknown): string | undefined => {
  const e = err as { code?: string; driverError?: { code?: string } } | null | undefined;
  return e?.code ?? e?.driverError?.code;
};
const isDupEntry = (err: unknown): boolean => dbErrorCode(err) === 'ER_DUP_ENTRY';

@Injectable()
export class LinkCategoriesService {
  constructor(
    @InjectRepository(LinkCategory)
    private readonly categoryRepo: Repository<LinkCategory>,
    @InjectRepository(LinkGroup)
    private readonly groupRepo: Repository<LinkGroup>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * @param activeOnly true = chỉ trả category CHƯA khoá (dùng cho dropdown
   * chọn category khi tạo Group mới). false/undefined = trả TẤT CẢ (trang
   * quản lý - admin cần thấy cả category đã khoá).
   */
  async findAll(activeOnly = false): Promise<LinkCategory[]> {
    return this.categoryRepo.find({
      where: activeOnly ? { isLocked: false } : {},
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
  }

  /** [B4-03] Chuẩn hoá tên (NBSP/zero-width -> dấu cách, gộp khoảng trắng, trim); rỗng -> 400. */
  private normalizeName(raw: string): string {
    const name = normalizeSearchableText(raw);
    if (!name) throw new BadRequestException('Tên category là bắt buộc');
    return name;
  }

  async create(dto: CreateLinkCategoryDto, callerId?: number): Promise<LinkCategory> {
    const name = this.normalizeName(dto.name);
    const existing = await this.categoryRepo.findOne({ where: { name } });
    if (existing) {
      throw new ConflictException(`Category "${name}" đã tồn tại`);
    }
    const created = this.categoryRepo.create({
      name,
      color: dto.color ?? '#1677ff',
      sortOrder: dto.sortOrder ?? 0,
    });
    let saved: LinkCategory;
    try {
      saved = await this.categoryRepo.save(created);
    } catch (err) {
      // [B4-03] 2 request cùng tên đồng thời đều qua bước kiểm tra -> UNIQUE(name) ở DB chặn -> 409.
      if (isDupEntry(err)) throw new ConflictException(`Category "${name}" đã tồn tại`);
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'CREATE_LINK_CATEGORY', 'link_category', saved.id, null, saved);
    }
    return saved;
  }

  async update(id: number, dto: UpdateLinkCategoryDto, callerId?: number): Promise<LinkCategory> {
    const category = await this.categoryRepo.findOne({ where: { id } });
    if (!category) {
      throw new NotFoundException('Không tìm thấy category này');
    }
    const before = { ...category };

    const newName = dto.name != null ? this.normalizeName(dto.name) : null;
    if (newName && newName !== category.name) {
      const existing = await this.categoryRepo.findOne({ where: { name: newName } });
      // [B4-02] collation _ci: đổi chỉ khác hoa/thường tìm thấy CHÍNH nó -> không phải trùng.
      if (existing && existing.id !== category.id) {
        throw new ConflictException(`Category "${newName}" đã tồn tại`);
      }
      category.name = newName;
    }
    // [B4-12] @IsOptional() cho qua null -> không ghi null vào cột NOT NULL.
    if (dto.color != null) category.color = dto.color;
    if (dto.sortOrder != null) category.sortOrder = dto.sortOrder;

    let saved: LinkCategory;
    try {
      saved = await this.categoryRepo.save(category);
    } catch (err) {
      if (isDupEntry(err)) throw new ConflictException(`Category "${category.name}" đã tồn tại`);
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'UPDATE_LINK_CATEGORY', 'link_category', saved.id, before, saved);
    }
    return saved;
  }

  async setLocked(id: number, isLocked: boolean, callerId?: number): Promise<LinkCategory> {
    const category = await this.categoryRepo.findOne({ where: { id } });
    if (!category) {
      throw new NotFoundException('Không tìm thấy category này');
    }
    const before = { id: category.id, name: category.name, isLocked: category.isLocked };
    category.isLocked = isLocked;
    const saved = await this.categoryRepo.save(category);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        isLocked ? 'LOCK_LINK_CATEGORY' : 'UNLOCK_LINK_CATEGORY',
        'link_category',
        saved.id,
        before,
        { id: saved.id, name: saved.name, isLocked: saved.isLocked },
      );
    }
    return saved;
  }

  async remove(id: number, callerId?: number): Promise<{ deleted: true }> {
    // [B4-05] FK link_groups.category_id là ON DELETE CASCADE: nếu "đếm group" và "xoá" tách rời, 1 group tạo
    // song song giữa 2 bước sẽ bị CASCADE xoá mất (kèm toàn bộ membership của nó). Khoá dòng category (FOR UPDATE)
    // rồi mới đếm + xoá trong CÙNG transaction: insert group con phải chờ khoá (FK check lấy S-lock dòng cha) nên
    // hoặc đã commit trước (bị đếm), hoặc chạy sau và bị FK chặn.
    const snapshot = await this.categoryRepo.manager.transaction(async (manager) => {
      const categoryRepo = manager.getRepository(LinkCategory);
      const category = await categoryRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!category) {
        throw new NotFoundException('Không tìm thấy category này');
      }

      const groupCount = await manager.getRepository(LinkGroup).count({ where: { categoryId: id } });
      if (groupCount > 0) {
        throw new BadRequestException(
          `Không thể xoá "${category.name}" vì đang có ${groupCount} nhóm thuộc category này. Hãy xoá/chuyển các nhóm đó trước, hoặc dùng chức năng Khoá.`,
        );
      }

      // [AUDIT] chụp snapshot TRƯỚC remove() (TypeORM xoá `id` khỏi entity sau khi xoá).
      const snap = { ...category };
      await categoryRepo.remove(category);
      return snap;
    });
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'DELETE_LINK_CATEGORY', 'link_category', id, snapshot, null);
    }
    return { deleted: true };
  }
}
