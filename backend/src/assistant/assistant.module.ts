import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { SpeechController } from './speech.controller';
import { SpeechService } from './speech.service';

@Module({ imports: [CatalogModule], controllers: [AssistantController, SpeechController], providers: [AssistantService, SpeechService] })
export class AssistantModule {}
