import type { Db } from '@ips/db';
import { Router } from 'express';
import { z } from 'zod';
import { getStats } from '../services/reports.js';

const range = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to);

export function reportRoutes(db: Db): Router {
  const router = Router();

  router.get('/stats', async (request, response) => {
    const parsed = range.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({ code: 'bad_request' });
      return;
    }
    response.json(await getStats(db, parsed.data.from, parsed.data.to));
  });

  return router;
}
