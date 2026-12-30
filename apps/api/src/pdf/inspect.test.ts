import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, test } from 'vitest';
import { makePdf } from '../../test/fixtures.js';
import { MAX_PDF_BYTES, inspectPdf } from './inspect.js';

const fixture = (name: string) =>
  new Uint8Array(readFileSync(path.join(import.meta.dirname, '../../test/fixtures', name)));
const ascii = (text: string) => new TextEncoder().encode(text);
const rejected = (reason: string) => ({ ok: false, reason });

describe('rejected files', () => {
  test('empty', async () => {
    expect(await inspectPdf(new Uint8Array())).toEqual(rejected('empty'));
  });
  test('over 10 MB', async () => {
    expect(await inspectPdf(new Uint8Array(MAX_PDF_BYTES + 1))).toEqual(rejected('too_large'));
  });
  test('not a PDF', async () => {
    expect(await inspectPdf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toEqual(rejected('not_pdf'));
  });
  test('damaged', async () => {
    expect(await inspectPdf(ascii('%PDF-1.7\nnothing useful here'))).toEqual(rejected('damaged'));
  });
  test('more than 10 pages', async () => {
    const pdf = await makePdf(Array.from({ length: 11 }, () => ['x']));
    expect(await inspectPdf(pdf)).toEqual(rejected('too_many_pages'));
  });
  test.each(['encrypted.pdf', 'owner-encrypted.pdf'])('%s', async (name) => {
    expect(await inspectPdf(fixture(name))).toEqual(rejected('encrypted'));
  });
});

describe('accepted files', () => {
  test('returns the text of each page, one string per page', async () => {
    const result = await inspectPdf(await makePdf([['Invoice INV-1', 'Total RM 10.00'], ['Second page']]));
    expect(result).toEqual({ ok: true, pages: ['Invoice INV-1\nTotal RM 10.00', 'Second page'] });
  });

  test('keeps words drawn separately on one row in one line, left to right', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([595, 842]);
    page.drawText('180.00', { x: 400, y: 700, size: 11, font });
    page.drawText('Toner', { x: 50, y: 700.5, size: 11, font });
    const result = await inspectPdf(await document.save());
    expect(result).toEqual({ ok: true, pages: ['Toner 180.00'] });
  });

  test('gives an empty string for a picture-only page', async () => {
    const result = await inspectPdf(await makePdf([['text'], 'image-only']));
    expect(result).toEqual({ ok: true, pages: ['text', ''] });
  });

  test('does not consume the caller’s bytes', async () => {
    const pdf = await makePdf([['x']]);
    const length = pdf.length;
    await inspectPdf(pdf);
    expect(pdf.length).toBe(length);
  });
});

test('a small file holding a huge amount of text is refused', async () => {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  // 1pt type, so that all of it is on the page: text beyond the edge is not read.
  for (let number = 0; number < 4; number++) {
    const page = document.addPage([595, 842]);
    for (let line = 0; line < 40; line++) page.drawText('A'.repeat(5000), { x: 0, y: 800 - line * 20, size: 1, font });
  }
  const pdf = await document.save();
  expect(pdf.length).toBeLessThan(100_000);
  expect(await inspectPdf(pdf)).toEqual({ ok: false, reason: 'too_much_text' });
});
