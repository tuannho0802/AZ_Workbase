import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { PushSubscriptionsService } from './push-subscriptions.service';
import { PushDispatchService } from './push-dispatch.service';
import {
  RegisterPushSubscriptionDto,
  SendTestPushDto,
  UnsubscribeByEndpointDto,
  UpdatePushSettingsDto,
  UpdatePushSubscriptionDto,
} from './dto/push.dto';

/**
 * Thông báo đẩy CÁ NHÂN (Cài đặt > Thông báo đẩy). Không gắn permission - ai đăng nhập cũng chỉ quản lý thiết bị /
 * cài đặt của CHÍNH MÌNH (userId từ JWT, không nhận từ client).
 */
@ApiTags('Cài đặt cá nhân - Thông báo đẩy')
@ApiBearerAuth()
@Controller('me/push')
@UseGuards(JwtAuthGuard)
export class PushController {
  constructor(
    private readonly subs: PushSubscriptionsService,
    private readonly dispatch: PushDispatchService,
  ) {}

  @Get('config')
  @ApiOperation({
    summary: 'Khoá công khai VAPID + cài đặt đẩy + thiết bị đã bật của tôi',
  })
  config(@GetUser() user: { id: number }) {
    return this.subs.getConfig(user.id);
  }

  @Post('subscriptions')
  @ApiOperation({ summary: 'Đăng ký / làm mới thiết bị nhận thông báo đẩy' })
  register(
    @GetUser() user: { id: number },
    @Body() dto: RegisterPushSubscriptionDto,
    @Headers('user-agent') ua?: string,
  ) {
    return this.subs.register(user.id, dto, ua);
  }

  @Post('subscriptions/unsubscribe')
  @ApiOperation({
    summary: 'Gỡ thiết bị theo endpoint (tắt trên máy này / khi đăng xuất)',
  })
  unsubscribe(
    @GetUser() user: { id: number },
    @Body() dto: UnsubscribeByEndpointDto,
  ) {
    return this.subs.unsubscribeByEndpoint(user.id, dto.endpoint);
  }

  @Patch('subscriptions/:id')
  @ApiOperation({ summary: 'Đổi tên / bật-tắt riêng 1 thiết bị' })
  update(
    @GetUser() user: { id: number },
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePushSubscriptionDto,
  ) {
    return this.subs.update(user.id, id, dto);
  }

  @Delete('subscriptions/:id')
  @ApiOperation({ summary: 'Gỡ 1 thiết bị (kể cả máy khác của tôi)' })
  remove(
    @GetUser() user: { id: number },
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.subs.remove(user.id, id);
  }

  @Put('settings')
  @ApiOperation({ summary: 'Lưu cài đặt đẩy (GĐ 1-2: công tắc tổng)' })
  updateSettings(
    @GetUser() user: { id: number },
    @Body() dto: UpdatePushSettingsDto,
  ) {
    return this.subs.updateSettings(user.id, dto);
  }

  @Post('test')
  @ApiOperation({
    summary: 'Gửi thông báo thử tới thiết bị của tôi (tối đa 5 lần / 10 phút)',
  })
  test(@GetUser() user: { id: number }, @Body() dto: SendTestPushDto) {
    return this.dispatch.sendTest(user.id, dto.subscriptionId);
  }
}
