import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LinkGroup } from '../../database/entities/link-group.entity';
import { LinkCategory } from '../../database/entities/link-category.entity';
import { CustomerGroupMembership } from '../../database/entities/customer-group-membership.entity';
import { User } from '../../database/entities/user.entity';
import { CreateLinkGroupDto } from './dto/create-link-group.dto';
import { UpdateLinkGroupDto } from './dto/update-link-group.dto';
import { AuditService } from '../audit/audit.service';
import { LinkGroupSecondaryManager } from '../../database/entities/link-group-secondary-manager.entity';
import { LinkGroupContentStaff } from '../../database/entities/link-group-content-staff.entity';
import { normalizeSearchableText } from '../../common/utils/text-normalize.util';

const dbErrCode = (err: unknown): string | undefined => {
  const e = err as { code?: string; driverError?: { code?: string } } | null | undefined;
  return e?.code ?? e?.driverError?.code;
};

@Injectable()
export class LinkGroupsService {
  constructor(
    @InjectRepository(LinkGroup)
    private readonly groupRepo: Repository<LinkGroup>,
    @InjectRepository(LinkCategory)
    private readonly categoryRepo: Repository<LinkCategory>,
    @InjectRepository(CustomerGroupMembership)
    private readonly membershipRepo: Repository<CustomerGroupMembership>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * @param categoryId lọc theo 1 category cụ thể (optional).
   * @param activeOnly true = chỉ trả group CHƯA ẩn (isActive=true).
   *
   * ⚠️ Endpoint public cho MỌI user đã đăng nhập (dùng cho checklist "tham
   * gia nhóm" khi tạo/sửa khách hàng) - KHÔNG áp permission theo
   * primary/secondary manager ở đây. Muốn xem CHỈ nhóm mình quản lý, dùng
   * `LinkGroupManagersService.listManagedByMe()` (GET /link-groups/managed-by-me).
   */
  async findAll(categoryId?: number, activeOnly = false): Promise<LinkGroup[]> {
    return this.groupRepo.find({
      where: {
        ...(categoryId != null ? { categoryId } : {}),
        ...(activeOnly ? { isActive: true } : {}),
      },
      // ⚠️ BỔ SUNG `contentStaff`/`contentStaff.user` (2026-09-08): trang
      // "Quản lý nhóm liên kết" (FE) cần đếm/hiển thị số Nhân viên Content
      // của từng nhóm ngay trên bảng danh sách (cột riêng, giống cách đang
      // hiển thị `+N phụ` cho secondaryManagers) - nếu thiếu relation này ở
      // đây, FE luôn nhận mảng rỗng dù DB đã có dữ liệu (không phải bug ở
      // FE, mà do BE không nạp quan hệ này trong `findAll`, chỉ nạp trong
      // `LinkGroupManagersService` phục vụ Modal riêng).
      relations: [
        'category',
        'primaryManager',
        'secondaryManagers',
        'secondaryManagers.user',
        'contentStaff',
        'contentStaff.user',
      ],
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
  }

  private async validatePrimaryManagerId(primaryManagerId: number | null | undefined): Promise<void> {
    if (primaryManagerId == null) return; // null/undefined = không gán hoặc bỏ gán, hợp lệ
    const user = await this.userRepo.findOneBy({ id: primaryManagerId, isActive: true });
    if (!user) {
      throw new BadRequestException(`Nhân viên ID ${primaryManagerId} không tồn tại hoặc đã bị khóa`);
    }
  }

  /** [B4-04] Chuẩn hoá tên (NBSP/zero-width -> dấu cách, gộp khoảng trắng, trim); rỗng -> 400. */
  private normalizeName(raw: string): string {
    const name = normalizeSearchableText(raw);
    if (!name) throw new BadRequestException('Tên nhóm là bắt buộc');
    return name;
  }

  async create(dto: CreateLinkGroupDto, callerId?: number): Promise<LinkGroup> {
    const name = this.normalizeName(dto.name);
    const category = await this.categoryRepo.findOne({ where: { id: dto.categoryId } });
    if (!category) {
      throw new NotFoundException('Không tìm thấy category này');
    }

    const existing = await this.groupRepo.findOne({
      where: { categoryId: dto.categoryId, name },
    });
    if (existing) {
      throw new ConflictException(`Nhóm "${name}" đã tồn tại trong category "${category.name}"`);
    }

    await this.validatePrimaryManagerId(dto.primaryManagerId);

    const created = this.groupRepo.create({
      categoryId: dto.categoryId,
      name,
      url: dto.url,
      sortOrder: dto.sortOrder ?? 0,
      primaryManagerId: dto.primaryManagerId ?? null,
    });
    let saved: LinkGroup;
    try {
      saved = await this.groupRepo.save(created);
    } catch (err) {
      const code = dbErrCode(err);
      // [B4-04] 2 request cùng tên đồng thời -> UNIQUE(category_id, name) ở DB chặn -> 409 thay vì 500.
      if (code === 'ER_DUP_ENTRY') {
        throw new ConflictException(`Nhóm "${name}" đã tồn tại trong category "${category.name}"`);
      }
      // [B4-04] Category bị xoá song song (sau bước kiểm tra ở trên) -> FK chặn insert -> 404.
      if (code === 'ER_NO_REFERENCED_ROW_2' || code === 'ER_NO_REFERENCED_ROW') {
        throw new NotFoundException('Không tìm thấy category này');
      }
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'CREATE_LINK_GROUP', 'link_group', saved.id, null, saved);
    }
    return saved;
  }

  async update(id: number, dto: UpdateLinkGroupDto, callerId?: number): Promise<LinkGroup> {
    const group = await this.groupRepo.findOne({ where: { id } });
    if (!group) {
      throw new NotFoundException('Không tìm thấy nhóm này');
    }
    const before = { ...group };

    const newName = dto.name != null ? this.normalizeName(dto.name) : null;
    if (newName && newName !== group.name) {
      const existing = await this.groupRepo.findOne({
        where: { categoryId: group.categoryId, name: newName },
      });
      // [B4-02] collation _ci: đổi chỉ khác hoa/thường tìm thấy CHÍNH nó -> không phải trùng.
      if (existing && existing.id !== group.id) {
        throw new ConflictException(`Nhóm "${newName}" đã tồn tại trong category này`);
      }
      group.name = newName;
    }
    // [B4-12] @IsOptional() cho qua null -> không ghi null vào cột NOT NULL (url/sort_order).
    if (dto.url != null) group.url = dto.url;
    if (dto.sortOrder != null) group.sortOrder = dto.sortOrder;
    let newPrimaryId: number | null = null;
    if (dto.primaryManagerId !== undefined) {
      await this.validatePrimaryManagerId(dto.primaryManagerId);
      if (dto.primaryManagerId != null && dto.primaryManagerId !== group.primaryManagerId) {
        newPrimaryId = dto.primaryManagerId;
      }
      group.primaryManagerId = dto.primaryManagerId;
    }

    let saved: LinkGroup;
    try {
      saved = await this.groupRepo.manager.transaction(async (manager) => {
        const result = await manager.getRepository(LinkGroup).save(group);
        if (newPrimaryId != null) {
          // [B4-14] Quản lý chính mới đang là Quản lý phụ / Nhân viên Content -> gỡ khỏi 2 bảng đó (cùng quy tắc
          // addSecondaryManager/addContentStaff "không thể vừa là chính vừa là phụ", và giống UTM transferPrimary).
          await manager.delete(LinkGroupSecondaryManager, { groupId: group.id, userId: newPrimaryId });
          await manager.delete(LinkGroupContentStaff, { groupId: group.id, userId: newPrimaryId });
        }
        return result;
      });
    } catch (err) {
      if (dbErrCode(err) === 'ER_DUP_ENTRY') {
        throw new ConflictException(`Nhóm "${group.name}" đã tồn tại trong category này`);
      }
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'UPDATE_LINK_GROUP', 'link_group', saved.id, before, saved);
    }
    return saved;
  }

  async setActive(id: number, isActive: boolean, callerId?: number): Promise<LinkGroup> {
    const group = await this.groupRepo.findOne({ where: { id } });
    if (!group) {
      throw new NotFoundException('Không tìm thấy nhóm này');
    }
    const before = { id: group.id, name: group.name, isActive: group.isActive };
    group.isActive = isActive;
    const saved = await this.groupRepo.save(group);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        isActive ? 'ACTIVATE_LINK_GROUP' : 'DEACTIVATE_LINK_GROUP',
        'link_group',
        saved.id,
        before,
        { id: saved.id, name: saved.name, isActive: saved.isActive },
      );
    }
    return saved;
  }

  async remove(id: number, callerId?: number): Promise<{ deleted: true }> {
    // [B4-06] FK customer_group_memberships.group_id là ON DELETE CASCADE: nếu "đếm membership" và "xoá" tách rời,
    // 1 lượt tick "đã join" song song giữa 2 bước sẽ bị CASCADE xoá mất âm thầm. Khoá dòng group (FOR UPDATE) rồi
    // mới đếm + xoá trong CÙNG transaction.
    const snapshot = await this.groupRepo.manager.transaction(async (manager) => {
      const groupRepo = manager.getRepository(LinkGroup);
      const group = await groupRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!group) {
        throw new NotFoundException('Không tìm thấy nhóm này');
      }

      const membershipCount = await manager.getRepository(CustomerGroupMembership).count({ where: { groupId: id } });
      if (membershipCount > 0) {
        throw new BadRequestException(
          `Không thể xoá "${group.name}" vì đang có ${membershipCount} khách hàng có dữ liệu "đã join" gắn với nhóm này. Hãy dùng chức năng Ẩn thay vì Xoá.`,
        );
      }

      // [AUDIT] `repo.remove(entity)` của TypeORM XOÁ `id` khỏi object sau khi
      // xoá -> phải chụp snapshot TRƯỚC khi gọi remove().
      const snap = { ...group };
      await groupRepo.remove(group);
      return snap;
    });
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'DELETE_LINK_GROUP', 'link_group', id, snapshot, null);
    }
    return { deleted: true };
  }
}
