import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SharedFont } from '../../database/entities/shared-font.entity';
import { SharedFontsController } from './shared-fonts.controller';
import { SharedFontsService } from './shared-fonts.service';

/** Font dùng chung (GĐ E). AuditModule / PermissionsModule là @Global. */
@Module({
  imports: [TypeOrmModule.forFeature([SharedFont])],
  controllers: [SharedFontsController],
  providers: [SharedFontsService],
  exports: [SharedFontsService],
})
export class SharedFontsModule {}
