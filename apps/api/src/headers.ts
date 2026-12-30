import type { RequestHandler } from 'express';

const PAGE_POLICY = [
  "default-src 'self'",
  // pdf.js decodes some pictures with WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** `https` adds the header that keeps a browser from using plain HTTP again. */
export const securityHeaders =
  (https: boolean): RequestHandler =>
  (_request, response, next) => {
    response.set({
      'Content-Security-Policy': PAGE_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      ...(https && { 'Strict-Transport-Security': 'max-age=31536000' }),
    });
    next();
  };

/** For answers that hold business data. */
export const noStore: RequestHandler = (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
};
