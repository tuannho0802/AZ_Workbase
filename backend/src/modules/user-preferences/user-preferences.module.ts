import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserPreference } from '../../database/entities/user-preference.entity';
import { UserCustomFont } from '../../database/entities/user-custom-font.entity';
import { UserPreferencesController } from './user-preferences.controller';
import { UserPreferencesService } from './user-preferences.service';
import { SharedFontsModule } from '../shared-fonts/shared-fonts.module';

@Module({
  imports: [TypeOrmModule.forFeature([UserPreference, UserCustomFont]), SharedFontsModule],
  controllers: [UserPreferencesController],
  providers: [UserPreferencesService],
})
export class UserPreferencesModule {}
