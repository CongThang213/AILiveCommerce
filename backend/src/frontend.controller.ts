import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const appFile = (name: string) => readFileSync(resolve(__dirname, '../../app', name), 'utf8');

@Controller()
export class FrontendController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  index() { return appFile('index.html'); }

  @Get('styles.css')
  @Header('Content-Type', 'text/css; charset=utf-8')
  styles() { return appFile('styles.css'); }

  @Get('app.js')
  @Header('Content-Type', 'text/javascript; charset=utf-8')
  script() { return appFile('app.js'); }

  @Get('display')
  @Header('Content-Type', 'text/html; charset=utf-8')
  display() { return appFile('display.html'); }

  @Get('display.css')
  @Header('Content-Type', 'text/css; charset=utf-8')
  displayStyles() { return appFile('display.css'); }

  @Get('avatar/:filename')
  avatar(@Param('filename') filename: string) {
    if (!['im-lang.png', 'dang-noi.png'].includes(filename)) throw new NotFoundException();
    return new StreamableFile(readFileSync(resolve(__dirname, '../../app/avatar', filename)), { type: 'image/png' });
  }

  @Get('display.js')
  @Header('Content-Type', 'text/javascript; charset=utf-8')
  displayScript() { return appFile('display.js'); }

}
