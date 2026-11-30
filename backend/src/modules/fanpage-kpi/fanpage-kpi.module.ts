import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import { FanpageKpiController } from './fanpage-kpi.controller';
import { FanpageKpiBotController } from './fanpage-kpi-bot.controller';
import { FanpageKpiService } from './fanpage-kpi.service';

/** Báo cáo KPI Fanpage (module MỚI, độc lập - không sửa module Fanpage cũ). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Fanpage,
      FanpageKpiDaily,
      FanpageKpiClip,
      Setting,
      User,
    ]),
  ],
  controllers: [FanpageKpiController, FanpageKpiBotController],
  providers: [FanpageKpiService],
})
export class FanpageKpiModule {}
