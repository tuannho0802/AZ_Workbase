import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { UserPreferencesService } from './user-preferences.service';
import { UpdateUserPreferencesDto } from './dto/update-user-preferences.dto';
import { CUSTOM_FONT_MAX_BYTES } from './user-preferences.constants';

const FONT_MIME: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };

/**
 * Cài đặt hiển thị CÁ NHÂN (trang "Cài đặt"): không gắn permission - ai đăng nhập cũng chỉ đọc/sửa được cài đặt
 * của CHÍNH MÌNH (userId lấy từ JWT, không nhận userId từ client).
 */
@ApiTags('Cài đặt cá nhân (giao diện)')
@ApiBearerAuth()
@Controller('me')
@UseGuards(JwtAuthGuard)
export class UserPreferencesController {
  constructor(private readonly service: UserPreferencesService) {}

  @Get('preferences')
  @ApiOperation({ summary: 'Cài đặt hiển thị của tôi (màu, font, sáng/tối, sidebar) + danh sách font tự upload' })
  getMine(@GetUser() user: { id: number }) {
    return this.service.getMine(user.id);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Cập nhật 1 phần cài đặt hiển thị của tôi' })
  updateMine(@GetUser() user: { id: number }, @Body() dto: UpdateUserPreferencesDto) {
    return this.service.updateMine(user.id, dto);
  }

  @Delete('preferences')
  @ApiOperation({ summary: 'Khôi phục toàn bộ cài đặt hiển thị về mặc định (giữ font đã upload)' })
  resetMine(@GetUser() user: { id: number }) {
    return this.service.resetMine(user.id);
  }

  @Get('fonts')
  listFonts(@GetUser() user: { id: number }) {
    return this.service.listFonts(user.id);
  }

  @Post('fonts')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload font tuỳ chỉnh (.woff2/.woff/.ttf/.otf, ≤ 2MB, tối đa 5 font)' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CUSTOM_FONT_MAX_BYTES, files: 1 } }))
  uploadFont(
    @GetUser() user: { id: number },
    @UploadedFile() file: { originalname: string; size: number; buffer: Buffer } | undefined,
    @Body('name') name?: string,
  ) {
    return this.service.uploadFont(user.id, file, name);
  }

  @Get('fonts/:id/file')
  @ApiOperation({ summary: 'Tải dữ liệu file font tự upload (chỉ của chính mình)' })
  async getFontFile(@GetUser() user: { id: number }, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const f = await this.service.getFontFile(user.id, id);
    res.setHeader('Content-Type', FONT_MIME[f.format] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(f.data);
  }

  @Post('fonts/:id/check')
  @ApiOperation({ summary: 'Kiểm tra lại font có đủ dấu tiếng Việt không (font upload trước khi có tính năng này)' })
  checkFont(@GetUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.service.checkFont(user.id, id);
  }

  @Delete('fonts/:id')
  deleteFont(@GetUser() user: { id: number }, @Param('id', ParseIntPipe) id: number) {
    return this.service.deleteFont(user.id, id);
  }
}
