import { createHash, timingSafeEqual } from 'node:crypto';
import { displayNo } from '@ips/shared';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { ingest } from '../services/ingest.js';
import { DEFAULT_APP_BASE_URL, enqueue } from '../services/notify.js';

// Far above the invoice limit, so that an oversized attachment still arrives with its ids and is
// announced. Gmail receives messages of up to about 50 MB.
const UPLOAD_LIMIT_BYTES = 60 * 1024 * 1024;

const fields = z.object({
  messageId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  attachmentNumber: z.coerce.number().int().min(1).max(1000),
});

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Compared as digests, so that neither the content nor the length of the key shows in the timing. */
const requireKey =
  (key: string | undefined): RequestHandler =>
  (request, response, next) => {
    const given = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (key && given && timingSafeEqual(digest(given), digest(key))) return next();
    response.status(401).json({ code: 'unauthenticated' });
  };

/** Intake for n8n. It reads no cookie, and the key opens nothing else. */
export function ingestRoutes(deps: AppDeps, now: () => Date): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: UPLOAD_LIMIT_BYTES, files: 1, fields: 5 },
    defParamCharset: 'utf8',
  }).single('file');

  // The key is checked before the body is read, so a stranger's file is never taken in.
  router.post('/', requireKey(deps.ingestKey), upload, async (request, response) => {
    const parsed = fields.safeParse(request.body);
    if (!parsed.success || !request.file) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    const { messageId, attachmentNumber } = parsed.data;
    const bytes = request.file.buffer;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const result = await ingest(
      deps,
      { bytes, filename: request.file.originalname },
      { source: 'email', sourceKey: `gmail:${messageId}:${sha256}` },
    );
    if (!result.ok) {
      await deps.db.transaction((tx) =>
        enqueue(
          tx,
          { type: 'rejected', messageId, attachment: attachmentNumber, reason: result.reason, receivedAt: now() },
          deps.appBaseUrl ?? DEFAULT_APP_BASE_URL,
        ),
      );
      response.status(result.reason === 'too_large' ? 413 : 422).json({ code: result.reason });
      return;
    }
    if (result.created) deps.onUploaded();
    response.status(result.created ? 201 : 200).json({ id: result.id, displayNo: displayNo(result.id) });
  });

  return router;
}
