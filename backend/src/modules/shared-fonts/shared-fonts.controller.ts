import { Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Patch, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { CUSTOM_FONT_MAX_BYTES } from '../user-preferences/user-preferences.constants';
import { SharedFontsService } from './shared-fonts.service';

const FONT_MIME: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };

export class RenameSharedFontDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;
}

/**
 * Font dùng chung của công ty (PLAN_USER_SETTINGS_V2 GĐ E - #10).
 * Xem danh sách + tải file: ai đăng nhập cũng được (không gắn quyền). Quản lý: `shared_fonts.manage` (mặc định Admin).
 */
@ApiTags('Cài đặt - Font dùng chung')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('fonts/shared')
export class SharedFontsController {
  constructor(private readonly service: SharedFontsService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách font dùng chung (mọi người đăng nhập)' })
  list() {
    return this.service.list();
  }

  @Get(':id/file')
  @ApiOperation({ summary: 'Tải file font dùng chung (có ETag - trình duyệt không tải lại khi không đổi)' })
  async file(@Param('id', ParseIntPipe) id: number, @Headers('if-none-match') ifNoneMatch: string | undefined, @Res() res: Response) {
    const f = await this.service.getFile(id);
    res.setHeader('ETag', f.etag);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    if (ifNoneMatch && ifNoneMatch === f.etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', FONT_MIME[f.format] ?? 'application/octet-stream');
    res.send(f.data);
  }

  @Get(':id/usage')
  @RequirePermission('shared_fonts.manage')
  @ApiOperation({ summary: 'Số người đang dùng font này (hỏi xác nhận trước khi xoá)' })
  usage(@Param('id', ParseIntPipe) id: number) {
    return this.service.usage(id);
  }

  @Post()
  @RequirePermission('shared_fonts.manage')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload font dùng chung (.woff2/.woff/.ttf/.otf, ≤ 2MB, tối đa 10 font, tên không trùng)' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CUSTOM_FONT_MAX_BYTES, files: 1 } }))
  upload(
    @UploadedFile() file: { originalname: string; size: number; buffer: Buffer } | undefined,
    @Body('name') name: string | undefined,
    @GetUser() user: { id: number },
  ) {
    return this.service.upload(file, name, user.id);
  }

  @Patch(':id')
  @RequirePermission('shared_fonts.manage')
  @ApiOperation({ summary: 'Đổi tên font dùng chung' })
  rename(@Param('id', ParseIntPipe) id: number, @Body() dto: RenameSharedFontDto, @GetUser() user: { id: number }) {
    return this.service.rename(id, dto.name, user.id);
  }

  @Delete(':id')
  @RequirePermission('shared_fonts.manage')
  @ApiOperation({ summary: 'Xoá font dùng chung - người đang dùng tự về font mặc định' })
  remove(@Param('id', ParseIntPipe) id: number, @GetUser() user: { id: number }) {
    return this.service.remove(id, user.id);
  }
}
