import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { CatalogModule } from './catalog/catalog.module';
import { HealthController } from './health.controller';
import { FrontendController } from './frontend.controller';
import { MediaModule } from './media/media.module';
import { AssistantModule } from './assistant/assistant.module';
import { LiveDisplayModule } from './live-display/live-display.module';
import { TikTokBridgeModule } from './tiktok-bridge/tiktok-bridge.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../db/.env', '.env'] }),
    DatabaseModule,
    CatalogModule,
    MediaModule,
    AssistantModule,
    LiveDisplayModule,
    TikTokBridgeModule,
  ],
  controllers: [HealthController, FrontendController],
})
export class AppModule {}
