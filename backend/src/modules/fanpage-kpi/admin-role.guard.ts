import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';

/**
 * Báo cáo KPI Fanpage: CHỈ role `admin` (mọi Admin, không riêng Root Admin) - đúng yêu cầu "chỉ Admin mới xem được".
 * HARDCODE có chủ đích (không qua bảng Phân quyền) giống `RootAdminGuard`, để không lỡ tay cấp cho role khác.
 * Phải đặt SAU `JwtAuthGuard`.
 */
@Injectable()
export class AdminRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest().user;
    if (user?.role === Role.ADMIN) return true;
    throw new ForbiddenException('Chỉ Admin mới xem được Báo cáo KPI Fanpage');
  }
}
