import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service';

@Injectable()
export class LiveDisplayService {
  private revision = 0;
  private product: Record<string, any> | null = null;
  private mediaId: string | null = null;
  private answerText = '';
  private answerUpdatedAt: string | null = null;

  private speaking = false;
  private speakingAt = 0;

  constructor(private readonly catalog: CatalogService) {}

  // The dashboard plays the voice; the display page only needs to know when to move the avatar's mouth.
  setSpeaking(value: unknown) {
    if (typeof value !== 'boolean') throw new BadRequestException('speaking must be true or false');
    this.speaking = value;
    this.speakingAt = Date.now();
    return this.getSpeaking();
  }

  getSpeaking() {
    // If the dashboard closes mid-sentence, the avatar must not talk forever.
    if (this.speaking && Date.now() - this.speakingAt > 90_000) this.speaking = false;
    return { speaking: this.speaking };
  }

  private toDisplayProduct(product: Record<string, any>) {
    return {
      id: product.id,
      name: product.name,
      list_price: product.list_price,
      live_price: product.live_price,
      short_description: product.short_description,
      selling_points: product.selling_points,
      media: (Array.isArray(product.media) ? product.media : []).filter((item) => item.approvalStatus === 'approved'),
    };
  }

  async getState() {
    if (this.product) {
      const products = await this.catalog.listProducts('demo-shop');
      const current = products.find((row) => row.id === this.product?.id);
      if (!current || current.approval_status !== 'approved' || current.is_demo) {
        this.product = null;
        this.mediaId = null;
        this.answerText = '';
        this.answerUpdatedAt = null;
        this.revision += 1;
      } else {
        const fresh = this.toDisplayProduct(current);
        const availableMedia = fresh.media as Array<Record<string, any>>;
        if (!availableMedia.some((item) => item.id === this.mediaId)) {
          this.mediaId = availableMedia.find((item) => item.isPrimary)?.id || availableMedia[0]?.id || null;
        }
        if (JSON.stringify(fresh) !== JSON.stringify(this.product)) {
          this.product = fresh;
          this.revision += 1;
        }
      }
    }
    return {
      revision: this.revision,
      product: this.product,
      mediaId: this.mediaId,
      answerText: this.answerText,
      answerUpdatedAt: this.answerUpdatedAt,
    };
  }

  async selectProduct(productId: unknown) {
    if (typeof productId !== 'string' || !productId.trim()) {
      throw new BadRequestException('productId is required');
    }
    const products = await this.catalog.listProducts('demo-shop');
    const product = products.find((row) => row.id === productId.trim());
    if (!product || product.approval_status !== 'approved' || product.is_demo) {
      throw new NotFoundException('Only a real, approved product can be shown on the broadcast display');
    }

    this.product = this.toDisplayProduct(product);
    const media = this.product.media as Array<Record<string, any>>;
    this.mediaId = media.find((item) => item.isPrimary)?.id || media[0]?.id || null;
    this.answerText = '';
    this.answerUpdatedAt = null;
    this.revision += 1;
    return this.getState();
  }

  async publishAnswer(textInput: unknown, productId?: unknown, mediaId?: unknown) {
    if (typeof textInput !== 'string' || !textInput.trim() || textInput.trim().length > 1600) {
      throw new BadRequestException('text is required (maximum 1600 characters)');
    }
    if (productId !== undefined && productId !== null && productId !== '') {
      if (typeof productId !== 'string') throw new BadRequestException('productId must be text');
      if (this.product?.id !== productId) await this.selectProduct(productId);
    }
    if (mediaId !== undefined && mediaId !== null && mediaId !== '') {
      if (typeof mediaId !== 'string') throw new BadRequestException('mediaId must be text');
      const media = (this.product?.media || []) as Array<Record<string, any>>;
      if (media.some((item) => item.id === mediaId)) this.mediaId = mediaId;
    }
    this.answerText = textInput.trim();
    this.answerUpdatedAt = new Date().toISOString();
    this.revision += 1;
    return this.getState();
  }

  clear() {
    this.product = null;
    this.mediaId = null;
    this.answerText = '';
    this.answerUpdatedAt = null;
    this.revision += 1;
    return this.getState();
  }
}
