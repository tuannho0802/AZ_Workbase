import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { Notification } from '../../database/entities/notification.entity';
import { User } from '../../database/entities/user.entity';
import { PeriodicTaskSupervisor } from '../../database/entities/periodic-task-supervisor.entity';
import { PushPermissions } from './push-permissions';
import { PushCronController } from './push-cron.controller';
import { PushController } from './push.controller';
import { PushSender } from './push-sender';
import { PushSubscriptionsService } from './push-subscriptions.service';
import { PushDispatchService } from './push-dispatch.service';

/** Thông báo đẩy (Web Push) - PLAN_PUSH_NOTIFICATIONS. NotificationsModule + PermissionsModule là @Global. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      PushSubscription,
      PushSetting,
      Notification,
      User,
      PeriodicTaskSupervisor,
    ]),
  ],
  controllers: [PushController, PushCronController],
  providers: [
    PushSender,
    PushPermissions,
    PushSubscriptionsService,
    PushDispatchService,
  ],
  exports: [PushSubscriptionsService, PushDispatchService],
})
export class PushModule {}
