import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from '../../database/entities/user.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionsService } from '../permissions/permissions.service';

export type PermissionChecker = (permission: string) => boolean;

/**
 * Quyền của người nhận LÚC GỬI (PLAN_PUSH mục 5: "người nhận vẫn có quyền xem Module" - chặn trường hợp quyền vừa bị
 * thu hồi). Root Admin = mọi quyền (như PermissionGuard). Người đã khoá / không tìm thấy = không quyền gì.
 * Ma trận quyền đã cache 30s trong PermissionsService -> nhiều người cùng role chỉ 1 query.
 */
@Injectable()
export class PushPermissions {
  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly permissions: PermissionsService,
  ) {}

  async checkersFor(
    userIds: number[],
  ): Promise<Map<number, PermissionChecker>> {
    const out = new Map<number, PermissionChecker>();
    if (!userIds.length) return out;
    const users = await this.userRepo.find({
      where: { id: In(userIds) },
      select: [
        'id',
        'role',
        'isRootAdmin',
        'departmentId',
        'positionId',
        'isActive',
      ],
    });
    await Promise.all(
      users.map(async (u) => {
        if (!u.isActive) return out.set(u.id, () => false);
        if (u.role === (Role.ADMIN as string) && u.isRootAdmin)
          return out.set(u.id, () => true);
        try {
          const map = await this.permissions.getRolePermissions(
            u.role,
            u.departmentId,
            u.positionId,
          );
          out.set(u.id, (p) => map.has(p));
        } catch {
          out.set(u.id, () => false);
        }
      }),
    );
    for (const id of userIds) if (!out.has(id)) out.set(id, () => false);
    return out;
  }

  async checkerFor(userId: number): Promise<PermissionChecker> {
    return (await this.checkersFor([userId])).get(userId) ?? (() => false);
  }
}
