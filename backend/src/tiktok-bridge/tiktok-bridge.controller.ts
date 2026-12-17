import { Controller, Get, Post, Query } from '@nestjs/common';
import { TikTokBridgeService } from './tiktok-bridge.service';

@Controller('tiktok-bridge')
export class TikTokBridgeController {
  constructor(private readonly bridge: TikTokBridgeService) {}

  @Get('status') status() { return this.bridge.getStatus(); }
  @Post('connect') connect() { return this.bridge.connect(); }
  @Post('disconnect') disconnect() { return this.bridge.disconnect(); }
  @Get('events') events(@Query('after') after: string) { return this.bridge.getEvents(after); }
}
