import { BadRequestException, Body, Controller, Get, Param, Patch, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream, mkdirSync } from 'node:fs';
import { diskStorage } from 'multer';
import { extname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MediaService } from './media.service';

const mediaDirectory = resolve(__dirname, '../../uploads/products');
mkdirSync(mediaDirectory, { recursive: true });
const imageTypes: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif' };
const videoTypes: Record<string, string> = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
type UploadedMedia = { filename: string; originalname: string; mimetype: string; size: number };

@Controller()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('catalog/products/:id/media')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_request, _file, callback) => callback(null, mediaDirectory),
      filename: (_request, file, callback) => callback(null, `${randomUUID()}${imageTypes[file.mimetype] || videoTypes[file.mimetype] || extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: 250 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      if (!imageTypes[file.mimetype] && !videoTypes[file.mimetype]) return callback(new BadRequestException('Only JPEG, PNG, WebP, AVIF, GIF, MP4, WebM, and MOV files are accepted'), false);
      callback(null, true);
    },
  }))
  async upload(@Param('id') productId: string, @UploadedFile() file: UploadedMedia | undefined, @Body() body: Record<string, string>) {
    if (!file) throw new BadRequestException('Choose an image or video file');
    return this.media.add(productId, file, body);
  }

  @Post('catalog/media/:id/approve')
  approve(@Param('id') id: string, @Body() body: { approvedBy?: string }) {
    return this.media.approve(id, body.approvedBy);
  }

  @Patch('catalog/media/:id')
  updateNotes(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.media.updateNotes(id, body);
  }

  @Post('catalog/media/:id/archive')
  archive(@Param('id') id: string) {
    return this.media.archive(id);
  }

  @Get('media/:filename')
  file(@Param('filename') filename: string) {
    if (!/^[0-9a-f-]+\.(jpg|png|webp|avif|gif|mp4|webm|mov)$/i.test(filename)) throw new BadRequestException('Invalid media path');
    const typeByExtension: Record<string, string> = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
    return new StreamableFile(createReadStream(resolve(mediaDirectory, filename)), { type: typeByExtension[extname(filename).toLowerCase()] });
  }
}
