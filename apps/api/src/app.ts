import type { Db } from '@ips/db';
import express, { type ErrorRequestHandler, type Express } from 'express';
import multer from 'multer';
import { checkOrigin, requireSession } from './auth/middleware.js';
import { noStore, securityHeaders } from './headers.js';
import { authRoutes } from './routes/auth.js';
import { ingestRoutes } from './routes/ingest.js';
import { invoiceRoutes } from './routes/invoices.js';
import { referenceRoutes } from './routes/reference.js';
import { reportRoutes } from './routes/reports.js';
import { ActionError } from './services/errors.js';
import { ConflictError } from './services/locks.js';
import type { FileStorage } from './storage/local.js';

export type AppDeps = {
  db: Db;
  storage: FileStorage;
  onUploaded(): void;
  webDir?: string;
  now?: () => Date;
  allowedOrigins?: string[];
  secureCookie?: boolean;
  appBaseUrl?: string;
  /** Without it the email intake refuses everything. */
  ingestKey?: string;
  /** Proxies in front whose forwarded address is believed. */
  trustProxy?: number;
};

export const DEFAULT_ORIGINS = ['127.0.0.1', 'localhost'].flatMap((host) => [`http://${host}:5173`, `http://${host}:3000`]);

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
  if (error instanceof ActionError) {
    response.status(error.status).json({ code: error.code, ...error.extra });
    return;
  }
  if (error instanceof ConflictError) {
    response.status(409).json({ code: 'version_conflict' });
    return;
  }
  // The JSON body parser reports a bad or oversized body this way.
  const { type, status } = error as { type?: string; status?: number };
  if (type?.startsWith('entity.') && status) {
    response.status(status).json({ code: 'bad_request' });
    return;
  }
  // Never the message: a database error repeats the query's values, such as bank accounts.
  const { name, cause } = error as Error & { cause?: { code?: string } };
  console.error('Request failed:', name, cause?.code ?? '');
  response.status(500).json({ code: 'internal_error' });
};

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  if (deps.trustProxy) app.set('trust proxy', deps.trustProxy);
  const now = deps.now ?? (() => new Date());
  app.use(securityHeaders(deps.secureCookie ?? false));
  app.use('/api', noStore);
  // Before the browser rules: n8n sends no Origin and has no session.
  app.use('/api/ingest', ingestRoutes(deps, now));
  app.use('/api', checkOrigin(deps.allowedOrigins ?? DEFAULT_ORIGINS), express.json({ limit: '256kb' }));
  app.use('/api/auth', authRoutes(deps, now));
  app.use('/api', requireSession(deps.db, now));
  app.use('/api/invoices', invoiceRoutes(deps));
  app.use('/api', referenceRoutes(deps.db));
  app.use('/api', reportRoutes(deps.db));
  if (deps.webDir) app.use(express.static(deps.webDir));
  app.use(onError);
  return app;
}
