import { Body, Controller, Get, Post } from '@nestjs/common';
import { LiveDisplayService } from './live-display.service';

@Controller('live-display')
export class LiveDisplayController {
  constructor(private readonly display: LiveDisplayService) {}

  @Get('state')
  getState() {
    return this.display.getState();
  }

  @Get('speaking')
  getSpeaking() {
    return this.display.getSpeaking();
  }

  @Post('speaking')
  setSpeaking(@Body() body: { speaking?: unknown }) {
    return this.display.setSpeaking(body.speaking);
  }

  @Post('product')
  selectProduct(@Body() body: { productId?: unknown }) {
    return this.display.selectProduct(body.productId);
  }

  @Post('answer')
  publishAnswer(@Body() body: { text?: unknown; productId?: unknown; mediaId?: unknown }) {
    return this.display.publishAnswer(body.text, body.productId, body.mediaId);
  }

  @Post('clear')
  clear() {
    return this.display.clear();
  }
}
