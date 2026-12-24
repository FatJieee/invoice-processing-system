import type { Db } from '@ips/db';
import express, { type ErrorRequestHandler, type Express } from 'express';
import multer from 'multer';
import { invoiceRoutes } from './routes/invoices.js';
import type { FileStorage } from './storage/local.js';

export type AppDeps = { db: Db; storage: FileStorage; onUploaded(): void; webDir?: string };

const onError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    response.status(tooLarge ? 413 : 400).json({ code: tooLarge ? 'too_large' : 'bad_request' });
    return;
  }
  console.error('Request failed:', (error as Error).message);
  response.status(500).json({ code: 'internal_error' });
};

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/invoices', invoiceRoutes(deps));
  if (deps.webDir) app.use(express.static(deps.webDir));
  app.use(onError);
  return app;
}
