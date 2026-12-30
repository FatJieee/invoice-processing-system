import { invoices } from '@ips/db';
import { displayNo, editSchema } from '@ips/shared';
import { eq } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { requireRole } from '../auth/middleware.js';
import { MAX_PDF_BYTES } from '../pdf/inspect.js';
import { editInvoice } from '../services/edit.js';
import { ingest } from '../services/ingest.js';
import { approve } from '../services/approve.js';
import { discard, reject, submit, withdraw } from '../services/workflow.js';
import { getHistory, getInvoice, listFilters, listInvoices, storableText } from '../services/read-invoices.js';
import { exportCsv } from '../services/reports.js';
import { parseId } from './params.js';

const versioned = z.object({ version: z.number().int().positive() });
const rejection = versioned.extend({ reason: storableText(1000) });
const approval = versioned.extend({ checksHash: z.string().max(100), reason: storableText(1000).optional() });

/** The body in the expected shape, or null after answering 400. */
function body<T>(schema: z.ZodType<T>, request: Request, response: Response): T | null {
  const parsed = schema.safeParse(request.body);
  if (parsed.success) return parsed.data;
  response.status(400).json({ code: 'bad_request' });
  return null;
}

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
    const result = await ingest(deps, file, { source: 'web', uploadedBy: request.user!.id });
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

  // Before '/:id', which would otherwise take the file name for an invoice number.
  router.get('/export.csv', async (request, response) => {
    const filters = listFilters.safeParse(request.query);
    if (!filters.success) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    const csv = await exportCsv(deps.db, filters.data);
    response
      .set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="invoices.csv"',
        'Cache-Control': 'private, no-store',
      })
      .send(csv);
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

  for (const [name, action] of [['submit', submit], ['withdraw', withdraw]] as const) {
    router.post(`/:id/${name}`, async (request, response) => {
      const id = parseId(request, response);
      const input = id === null ? null : body(versioned, request, response);
      if (id === null || !input) return;
      // Only a submission sends a message, so only it takes the link address.
      await action(deps.db, id, input.version, request.user!, deps.appBaseUrl);
      response.json(await getInvoice(deps.db, id));
    });
  }

  router.post('/:id/discard', async (request, response) => {
    const id = parseId(request, response);
    const input = id === null ? null : body(rejection, request, response);
    if (id === null || !input) return;
    await discard(deps.db, id, input.version, input.reason, request.user!);
    response.json(await getInvoice(deps.db, id));
  });

  router.post('/:id/reject', requireRole('manager'), async (request, response) => {
    const id = parseId(request, response);
    const input = id === null ? null : body(rejection, request, response);
    if (id === null || !input) return;
    await reject(deps.db, id, input.version, input.reason, request.user!, deps.appBaseUrl);
    response.json(await getInvoice(deps.db, id));
  });

  router.post('/:id/approve', requireRole('manager'), async (request, response) => {
    const id = parseId(request, response);
    const input = id === null ? null : body(approval, request, response);
    if (id === null || !input) return;
    const { changed } = await approve(deps.db, id, input, request.user!);
    const invoice = await getInvoice(deps.db, id);
    if (changed) response.status(409).json({ code: 'result_changed', invoice });
    else response.json(invoice);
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
      .set({
        'Content-Type': 'application/pdf',
        'Cache-Control': 'private, no-store',
        // The page policy would block the browser's own PDF viewer.
        'Content-Security-Policy': "frame-ancestors 'none'",
      })
      .send(Buffer.from(bytes));
  });

  return router;
}
