import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { PeriodicTaskSupervisorsService } from './periodic-task-supervisors.service';
import { UpsertSupervisorDto } from './dto/upsert-supervisor.dto';

/** Người giám sát Công việc định kỳ - toàn bộ route cần `periodic_task_supervisors.manage` (mặc định chỉ Admin). */
@ApiTags('Công việc định kỳ - Người giám sát')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('periodic-task-supervisors')
export class PeriodicTaskSupervisorsController {
  constructor(private readonly service: PeriodicTaskSupervisorsService) {}

  @Get()
  @RequirePermission('periodic_task_supervisors.manage')
  @ApiOperation({ summary: 'Danh sách người giám sát + phạm vi' })
  list() {
    return this.service.list();
  }

  @Post(':userId/check-access')
  @RequirePermission('periodic_task_supervisors.manage')
  @ApiOperation({ summary: 'Kiểm tra người này có quyền xem đủ phạm vi giám sát không (cảnh báo ở Modal, không lưu gì)' })
  checkAccess(@Param('userId', ParseIntPipe) userId: number, @Body() dto: UpsertSupervisorDto) {
    return this.service.checkAccess(userId, dto);
  }

  @Put(':userId')
  @RequirePermission('periodic_task_supervisors.manage')
  @ApiOperation({ summary: 'Đặt / sửa phạm vi giám sát của 1 người (toàn hệ thống / N phòng ban / N người)' })
  upsert(@Param('userId', ParseIntPipe) userId: number, @Body() dto: UpsertSupervisorDto, @GetUser() user: { id: number }) {
    return this.service.upsert(userId, dto, user.id);
  }

  @Delete(':userId')
  @RequirePermission('periodic_task_supervisors.manage')
  @ApiOperation({ summary: 'Bỏ người giám sát' })
  remove(@Param('userId', ParseIntPipe) userId: number, @GetUser() user: { id: number }) {
    return this.service.remove(userId, user.id);
  }
}
