import type { Request, Response } from 'express';

/** The `:id` in the path, or null after answering 400. */
export function parseId(request: Request, response: Response): number | null {
  const text = String(request.params.id);
  const id = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(id) || id < 1) {
    response.status(400).json({ code: 'bad_request' });
    return null;
  }
  return id;
}
