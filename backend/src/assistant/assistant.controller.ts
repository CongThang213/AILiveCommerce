import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { AssistantService, CartNumbers } from './assistant.service';

const cartNumbers = (value: unknown): CartNumbers => Object.fromEntries(
  Object.entries(value && typeof value === 'object' ? value : {})
    .filter((entry): entry is [string, number] => Number.isInteger(entry[1]) && (entry[1] as number) >= 1 && (entry[1] as number) <= 999)
    .slice(0, 200),
);

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post('draft')
  draft(@Body() body: Record<string, unknown>) {
    if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 2000) {
      throw new BadRequestException('question is required (maximum 2000 characters)');
    }
    const shopSlug = typeof body.shopSlug === 'string' && body.shopSlug.trim() ? body.shopSlug.trim() : 'demo-shop';
    const activeProductId = typeof body.activeProductId === 'string' ? body.activeProductId : undefined;
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((item): item is { question: string; answer: string } => typeof item?.question === 'string' && typeof item?.answer === 'string')
      .slice(-4);
    return this.assistant.draft(shopSlug, body.question.trim(), activeProductId, history, cartNumbers(body.cart));
  }

  @Post('extract-product')
  extractProduct(@Body() body: Record<string, unknown>) {
    if (typeof body.text !== 'string' || body.text.trim().length < 30 || body.text.length > 20000) {
      throw new BadRequestException('text must be 30 to 20000 characters');
    }
    return this.assistant.extractProduct(body.text.trim());
  }

  @Post('script')
  script(@Body() body: Record<string, unknown>) {
    if (typeof body.productId !== 'string' || !body.productId.trim() || body.productId.length > 80) {
      throw new BadRequestException('productId is required');
    }
    const shopSlug = typeof body.shopSlug === 'string' && body.shopSlug.trim() ? body.shopSlug.trim() : 'demo-shop';
    const variant = [0, 1, 2].includes(body.variant as number) ? body.variant as number : 0;
    return this.assistant.script(shopSlug, body.productId.trim(), variant, cartNumbers(body.cart));
  }

  @Post('engagement')
  engagement(@Body() body: Record<string, unknown>) {
    if (typeof body.productId !== 'string' || !body.productId.trim() || body.productId.length > 80) {
      throw new BadRequestException('productId is required');
    }
    const recentLines = Array.isArray(body.recentLines)
      ? body.recentLines.filter((line): line is string => typeof line === 'string').slice(-3)
      : [];
    const shopSlug = typeof body.shopSlug === 'string' && body.shopSlug.trim() ? body.shopSlug.trim() : 'demo-shop';
    return this.assistant.engagement(shopSlug, body.productId.trim(), recentLines, cartNumbers(body.cart));
  }
}
