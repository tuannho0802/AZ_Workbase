import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { FanpageKpiRunDetail } from '../../database/entities/fanpage-kpi-run-detail.entity';
import { FanpageKpiBackup } from '../../database/entities/fanpage-kpi-backup.entity';
import { FanpageKpiBotRun } from '../../database/entities/fanpage-kpi-bot-run.entity';
import { FanpageKpiPageState } from '../../database/entities/fanpage-kpi-page-state.entity';
import { FanpageKpiBotAgent, FanpageKpiBotPageAgent } from '../../database/entities/fanpage-kpi-bot-agent.entity';
import { FanpageFollowerWatch } from '../../database/entities/fanpage-follower-watch.entity';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import { FanpageKpiController } from './fanpage-kpi.controller';
import { FanpageKpiBotController } from './fanpage-kpi-bot.controller';
import { FanpageKpiCronController } from './fanpage-kpi-cron.controller';
import { FanpageKpiService } from './fanpage-kpi.service';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { FanpagesModule } from '../fanpages/fanpages.module';

/** Báo cáo KPI Fanpage (module MỚI, độc lập - không sửa module Fanpage cũ). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Fanpage,
      FanpageKpiDaily,
      FanpageKpiClip,
      FanpageKpiRunDetail,
      FanpageKpiBackup,
      FanpageKpiBotRun,
      FanpageKpiPageState,
      FanpageKpiBotAgent,
      FanpageKpiBotPageAgent,
      FanpageFollowerWatch,
      Setting,
      User,
    ]),
    FanpagesModule, // FanpageRemindersService: nhắc "chưa đăng bài" ngay sau lượt quét tối
  ],
  controllers: [FanpageKpiController, FanpageKpiBotController, FanpageKpiCronController],
  providers: [FanpageKpiService, FanpageKpiBotControlService],
})
export class FanpageKpiModule {}
