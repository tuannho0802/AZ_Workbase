import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { PeriodicTaskFeedbacksService } from './periodic-task-feedbacks.service';
import { CreatePeriodicTaskFeedbackDto } from './dto/create-periodic-task-feedback.dto';

/** Feedback của Công việc định kỳ - `/periodic-tasks/:id/feedbacks`. Quyền = quyền XEM Task. */
@ApiTags('Periodic Tasks (Công việc định kỳ)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('periodic-tasks')
export class PeriodicTaskFeedbacksController {
  constructor(
    private readonly feedbacksService: PeriodicTaskFeedbacksService,
  ) {}

  @Get(':id/feedbacks')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({
    summary: 'Toàn bộ feedback của Task (timeline, mới nhất trước)',
  })
  list(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.feedbacksService.list(id, user, scope);
  }

  @Post(':id/feedbacks')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Gửi feedback cho Task' })
  create(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreatePeriodicTaskFeedbackDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.feedbacksService.create(id, dto.content, user, scope);
  }

  @Delete(':id/feedbacks/:feedbackId')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Xoá feedback (chỉ người gửi hoặc Admin)' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Param('feedbackId', ParseIntPipe) feedbackId: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.feedbacksService.remove(id, feedbackId, user, scope);
  }
}
