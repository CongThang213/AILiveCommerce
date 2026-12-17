import { BadRequestException, Body, Controller, Get, Post, Res } from '@nestjs/common';
import { SpeechService } from './speech.service';

@Controller('assistant/speech')
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Get('voices')
  voices() {
    return this.speech.status();
  }

  @Post('synthesize')
  async synthesize(@Body() body: Record<string, unknown>, @Res() response: any) {
    if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1600) {
      throw new BadRequestException('text is required (maximum 1600 characters)');
    }
    const voice = typeof body.voice === 'string' ? body.voice : 'Kore';
    const audio = await this.speech.synthesize(body.text.trim(), voice);
    response.setHeader('Content-Type', 'audio/wav');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).send(audio);
  }
}
