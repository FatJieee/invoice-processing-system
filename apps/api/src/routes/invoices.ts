import { invoices } from '@ips/db';
import { displayNo, editSchema } from '@ips/shared';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import multer from 'multer';
import type { AppDeps } from '../app.js';
import { MAX_PDF_BYTES } from '../pdf/inspect.js';
import { editInvoice } from '../services/edit.js';
import { ingest } from '../services/ingest.js';
import { getHistory, getInvoice, listFilters, listInvoices } from '../services/read-invoices.js';
import { parseId } from './params.js';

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
    const filters = listFilters.safeParse(request.query);
    if (!filters.success) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    const page = Number(request.query.page);
    response.json(await listInvoices(deps.db, Number.isSafeInteger(page) && page > 0 ? page : 1, filters.data));
  });

  router.get('/:id', async (request, response) => {
    const id = parseId(request, response);
    if (id === null) return;
    const invoice = await getInvoice(deps.db, id);
    if (!invoice) {
      response.status(404).json({ code: 'not_found' });
      return;
    }
    response.json(invoice);
  });

  router.patch('/:id', async (request, response) => {
    const id = parseId(request, response);
    if (id === null) return;
    const body = editSchema.safeParse(request.body);
    if (!body.success) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    await editInvoice(deps.db, id, body.data, request.user!.id);
    response.json(await getInvoice(deps.db, id));
  });

  router.get('/:id/history', async (request, response) => {
    const id = parseId(request, response);
    if (id === null) return;
    response.json(await getHistory(deps.db, id));
  });

  router.get('/:id/file', async (request, response) => {
    const id = parseId(request, response);
    if (id === null) return;
    const [row] = await deps.db.select({ fileKey: invoices.fileKey }).from(invoices).where(eq(invoices.id, id));
    const bytes = row ? await deps.storage.get(row.fileKey).catch(() => null) : null;
    if (!bytes) {
      response.status(404).json({ code: 'not_found' });
      return;
    }
    response
      .set({ 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' })
      .send(Buffer.from(bytes));
  });

  return router;
}
