import { displayNo } from '@ips/shared';
import { Router } from 'express';
import multer from 'multer';
import type { AppDeps } from '../app.js';
import { MAX_PDF_BYTES } from '../pdf/inspect.js';
import { ingest } from '../services/ingest.js';
import { getInvoice, listInvoices } from '../services/read-invoices.js';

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
    const file = { bytes: request.file.buffer, filename: request.file.originalname };
    const result = await ingest(deps, file, request.user!.id);
    if (!result.ok) {
      response.status(result.reason === 'too_large' ? 413 : 422).json({ code: result.reason });
      return;
    }
    deps.onUploaded();
    response.status(201).json({ id: result.id, displayNo: displayNo(result.id) });
  });

  router.get('/', async (request, response) => {
    const page = Number(request.query.page);
    response.json(await listInvoices(deps.db, Number.isSafeInteger(page) && page > 0 ? page : 1));
  });

  router.get('/:id', async (request, response) => {
    const id = Number(request.params.id);
    if (!/^\d+$/.test(request.params.id) || !Number.isSafeInteger(id) || id < 1) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    const invoice = await getInvoice(deps.db, id);
    if (!invoice) {
      response.status(404).json({ code: 'not_found' });
      return;
    }
    response.json(invoice);
  });

  return router;
}
