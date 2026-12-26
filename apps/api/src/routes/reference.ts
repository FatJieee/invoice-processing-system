import type { Db } from '@ips/db';
import { Router } from 'express';
import { getPurchaseOrder, listSuppliers } from '../services/read-invoices.js';
import { parseId } from './params.js';

export function referenceRoutes(db: Db): Router {
  const router = Router();

  router.get('/suppliers', async (_request, response) => {
    response.json(await listSuppliers(db));
  });

  router.get('/purchase-orders/:id', async (request, response) => {
    const id = parseId(request, response);
    if (id === null) return;
    const order = await getPurchaseOrder(db, id);
    if (!order) {
      response.status(404).json({ code: 'not_found' });
      return;
    }
    response.json(order);
  });

  return router;
}
