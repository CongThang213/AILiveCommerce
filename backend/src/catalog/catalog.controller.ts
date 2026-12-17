import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CatalogService } from './catalog.service';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('products')
  listProducts(@Query('shop') shop = 'demo-shop') {
    return this.catalog.listProducts(shop);
  }

  @Get('search')
  search(@Query('shop') shop = 'demo-shop', @Query('q') query = '') {
    return this.catalog.search(shop, query);
  }

  @Post('products')
  createProduct(@Body() body: Record<string, unknown>) {
    return this.catalog.createProduct(body);
  }

  @Patch('products/:id')
  updateProduct(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.updateProduct(id, body);
  }

  @Post('products/:id/approve')
  approveProduct(@Param('id') id: string, @Body() body: { approvedBy?: string }) {
    return this.catalog.approveProduct(id, body.approvedBy);
  }

  @Post('products/:id/archive')
  archiveProduct(@Param('id') id: string, @Body() body: { actor?: string }) {
    return this.catalog.archiveProduct(id, body.actor);
  }

  @Post('products/:id/variants')
  addVariant(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.addVariant(id, body);
  }

  @Patch('variants/:id/stock')
  updateStock(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.updateStock(id, body);
  }

  @Patch('variants/:id')
  updateVariant(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.updateVariant(id, body);
  }

  @Post('products/:id/faqs')
  addFaq(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.addFaq(id, body);
  }

  @Post('faqs/:id/approve')
  approveFaq(@Param('id') id: string, @Body() body: { approvedBy?: string }) {
    return this.catalog.approveFaq(id, body.approvedBy);
  }
}
