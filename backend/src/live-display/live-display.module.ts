import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { LiveDisplayController } from './live-display.controller';
import { LiveDisplayService } from './live-display.service';

@Module({
  imports: [CatalogModule],
  controllers: [LiveDisplayController],
  providers: [LiveDisplayService],
})
export class LiveDisplayModule {}
