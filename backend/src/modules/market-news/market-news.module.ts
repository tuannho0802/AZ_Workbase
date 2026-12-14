import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MarketNewsItem } from '../../database/entities/market-news-item.entity';
import { EconomicCalendarEvent } from '../../database/entities/economic-calendar-event.entity';
import { CronRun } from '../../database/entities/cron-run.entity';
import { MarketNewsService } from './market-news.service';
import { MarketFetcher } from './market-fetcher.service';
import { MarketNewsController } from './market-news.controller';
import { MarketNewsCronController } from './market-news-cron.controller';

// AuditModule và PermissionsModule đều @Global().
@Module({
  imports: [TypeOrmModule.forFeature([MarketNewsItem, EconomicCalendarEvent, CronRun])],
  controllers: [MarketNewsController, MarketNewsCronController],
  providers: [MarketNewsService, MarketFetcher],
})
export class MarketNewsModule {}
