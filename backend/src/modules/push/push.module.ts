import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { PushController } from './push.controller';
import { PushSender } from './push-sender';
import { PushSubscriptionsService } from './push-subscriptions.service';
import { PushDispatchService } from './push-dispatch.service';

/** Thông báo đẩy (Web Push) - PLAN_PUSH_NOTIFICATIONS. NotificationsModule là @Global. */
@Module({
  imports: [TypeOrmModule.forFeature([PushSubscription, PushSetting])],
  controllers: [PushController],
  providers: [PushSender, PushSubscriptionsService, PushDispatchService],
  exports: [PushSubscriptionsService, PushDispatchService],
})
export class PushModule {}
