import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PeriodicTaskSupervisor } from '../../database/entities/periodic-task-supervisor.entity';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { Department } from '../../database/entities/department.entity';
import { User } from '../../database/entities/user.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { PeriodicTaskSupervisorsController } from './periodic-task-supervisors.controller';
import { PeriodicTaskSupervisorsService } from './periodic-task-supervisors.service';

/** Người giám sát Công việc định kỳ. NotificationsModule / AuditModule / PermissionsModule là @Global. */
@Module({
  imports: [TypeOrmModule.forFeature([PeriodicTaskSupervisor, PeriodicTask, PeriodicTaskSecondaryAssignee, Department, User, DepartmentManager])],
  controllers: [PeriodicTaskSupervisorsController],
  providers: [PeriodicTaskSupervisorsService],
})
export class PeriodicTaskSupervisorsModule {}
