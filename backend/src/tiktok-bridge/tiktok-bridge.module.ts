import { Module } from '@nestjs/common';
import { TikTokBridgeController } from './tiktok-bridge.controller';
import { TikTokBridgeService } from './tiktok-bridge.service';

@Module({ controllers: [TikTokBridgeController], providers: [TikTokBridgeService], exports: [TikTokBridgeService] })
export class TikTokBridgeModule {}
