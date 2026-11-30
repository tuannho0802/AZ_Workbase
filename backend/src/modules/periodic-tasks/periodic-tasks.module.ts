import { Module } from '@nestjs/common';
import { RetentionModule } from '../retention/retention.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskStatus } from '../../database/entities/periodic-task-status.entity';
import { PeriodicTaskLink } from '../../database/entities/periodic-task-link.entity';
import { PeriodicTaskCustomer } from '../../database/entities/periodic-task-customer.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { PeriodicTaskChecklistItem } from '../../database/entities/periodic-task-checklist-item.entity';
import { PeriodicTaskAuditLog } from '../../database/entities/periodic-task-audit-log.entity';
import { PeriodicTaskStatusLog } from '../../database/entities/periodic-task-status-log.entity';
import { Customer } from '../../database/entities/customer.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { PeriodicTasksService } from './periodic-tasks.service';
import { PeriodicTaskLinksService } from './periodic-task-links.service';
import { PeriodicTaskCustomersService } from './periodic-task-customers.service';
import { PeriodicTaskSecondaryAssigneesService } from './periodic-task-secondary-assignees.service';
import { PeriodicTaskChecklistItemsService } from './periodic-task-checklist-items.service';
import { PeriodicTaskAuditService } from './periodic-task-audit.service';
import { PeriodicTaskTrashService } from './periodic-task-trash.service';
import { PeriodicTasksController } from './periodic-tasks.controller';
import { PeriodicTaskPerformanceService } from './periodic-task-performance.service';
import { PeriodicTaskPerformanceController } from './periodic-task-performance.controller';
import { PeriodicTaskRemindersService } from './periodic-task-reminders.service';
import { PeriodicTaskAutoOverdueService } from './periodic-task-auto-overdue.service';
import { PeriodicTaskRemindersCronController } from './periodic-task-reminders-cron.controller';

// PermissionsService KHÔNG cần import ở `imports` - PermissionsModule là
// @Global() (xem permissions.module.ts), inject thẳng vào
// PeriodicTaskCustomersService được luôn.
@Module({
  imports: [
    RetentionModule,
    TypeOrmModule.forFeature([
      PeriodicTask,
      PeriodicTaskStatus,
      PeriodicTaskLink,
      PeriodicTaskCustomer,
      PeriodicTaskSecondaryAssignee,
      PeriodicTaskChecklistItem,
      PeriodicTaskAuditLog,
      PeriodicTaskStatusLog,
      Customer,
      User,
      Department,
      DepartmentManager,
    ]),
  ],
  controllers: [
    PeriodicTasksController,
    PeriodicTaskPerformanceController,
    PeriodicTaskRemindersCronController,
  ],
  providers: [
    PeriodicTasksService,
    PeriodicTaskLinksService,
    PeriodicTaskCustomersService,
    PeriodicTaskSecondaryAssigneesService,
    PeriodicTaskChecklistItemsService,
    PeriodicTaskAuditService,
    PeriodicTaskTrashService,
    PeriodicTaskPerformanceService,
    PeriodicTaskRemindersService,
    PeriodicTaskAutoOverdueService,
  ],
  exports: [
    PeriodicTasksService,
    PeriodicTaskLinksService,
    PeriodicTaskCustomersService,
    PeriodicTaskSecondaryAssigneesService,
    PeriodicTaskChecklistItemsService,
    PeriodicTaskAuditService,
  ],
})
export class PeriodicTasksModule { }