import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as express from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'], bodyParser: false });
  const port = Number(process.env.API_PORT || 3001);
  // The API has no login, so refuse writes that a browser sends on behalf of another website.
  const ownOrigins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  app.use((request: express.Request, response: express.Response, next: express.NextFunction) => {
    const { origin } = request.headers;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && origin && !ownOrigins.includes(origin)) {
      response.status(403).json({ statusCode: 403, message: 'Cross-origin request refused' });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '10mb' }));
  app.setGlobalPrefix('api', { exclude: [
    { path: '', method: RequestMethod.GET },
    { path: 'styles.css', method: RequestMethod.GET },
    { path: 'app.js', method: RequestMethod.GET },
    { path: 'display', method: RequestMethod.GET },
    { path: 'display.css', method: RequestMethod.GET },
    { path: 'display.js', method: RequestMethod.GET },
    { path: 'media/:filename', method: RequestMethod.GET },
    { path: 'avatar/:filename', method: RequestMethod.GET },
  ] });
  app.enableShutdownHooks();
  await app.listen(port, '127.0.0.1');
}

void bootstrap();
