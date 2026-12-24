import { displayNo } from '@ips/shared';
import { Router } from 'express';
import multer from 'multer';
import type { AppDeps } from '../app.js';
import { MAX_PDF_BYTES } from '../pdf/inspect.js';
import { ingest } from '../services/ingest.js';

export function invoiceRoutes(deps: AppDeps): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 5 },
    defParamCharset: 'utf8',
  }).single('file');

  router.post('/', upload, async (request, response) => {
    if (!request.file) {
      response.status(400).json({ code: 'no_file' });
      return;
    }
    const result = await ingest(deps, { bytes: request.file.buffer, filename: request.file.originalname });
    if (!result.ok) {
      response.status(result.reason === 'too_large' ? 413 : 422).json({ code: result.reason });
      return;
    }
    deps.onUploaded();
    response.status(201).json({ id: result.id, displayNo: displayNo(result.id) });
  });

  return router;
}
