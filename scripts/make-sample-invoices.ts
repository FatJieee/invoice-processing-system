/** Writes six made-up invoices to data/samples, matching the seed data. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

type Sample = { number: string; paperPrice: number; account: string };

const money = (sen: number) =>
  `RM ${(sen / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function invoice({ number, paperPrice, account }: Sample): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const page = document.addPage([595, 842]);
  const write = (text: string, x: number, y: number, strong = false) =>
    page.drawText(text, { x, y, size: 10, font: strong ? bold : font });
  const row = (cells: string[], y: number, strong = false) =>
    cells.forEach((cell, i) => write(cell, [50, 120, 320, 380, 470][i]!, y, strong));

  write('Acme Office Supplies Sdn Bhd', 50, 790, true);
  write('TAX INVOICE', 450, 790, true);
  write(`Invoice No: ${number}`, 50, 760);
  write('PO Number: PO-2026-0001', 50, 744);
  write('Invoice Date: 03/04/2026', 50, 728);
  write('Due Date: 03/05/2026', 50, 712);

  const paperSen = paperPrice * 100;
  const tonerSen = 10 * 18_000;
  const taxSen = Math.round((paperSen + tonerSen) * 0.06);
  row(['Code', 'Description', 'Qty', 'Unit Price', 'Amount'], 670, true);
  row(['PAP-A4', 'A4 Paper 80gsm (Ream)', '100', money(paperPrice), money(paperSen)], 652);
  row(['TON-BK', 'Black Toner Cartridge', '10', money(18_000), money(tonerSen)], 634);
  write(`SST (6%): ${money(taxSen)}`, 380, 600);
  write(`Total: ${money(paperSen + tonerSen + taxSen)}`, 380, 584, true);
  write(`Pay to: Maybank ${account}`, 50, 540);
  return document.save();
}

/** Five monitors billed when the seed records only three as received. */
async function monitors(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const page = document.addPage([595, 842]);
  const write = (text: string, x: number, y: number, strong = false) =>
    page.drawText(text, { x, y, size: 10, font: strong ? bold : font });
  const row = (cells: string[], y: number, strong = false) =>
    cells.forEach((cell, i) => write(cell, [50, 120, 320, 380, 470][i]!, y, strong));

  write('Bright Tech Trading', 50, 790, true);
  write('TAX INVOICE', 450, 790, true);
  write('Invoice No: INV-B-2001', 50, 760);
  write('PO Number: PO-2026-0002', 50, 744);
  write('Invoice Date: 03/04/2026', 50, 728);
  write('Due Date: 03/05/2026', 50, 712);

  row(['Code', 'Description', 'Qty', 'Unit Price', 'Amount'], 670, true);
  row(['MON-24', '24-inch Monitor', '5', money(52_000), money(260_000)], 652);
  write(`SST (6%): ${money(15_600)}`, 380, 600);
  write(`Total: ${money(275_600)}`, 380, 584, true);
  write('Pay to: Maybank 8800 1122 3344', 50, 540);
  return document.save();
}

async function scan(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const page = document.addPage([595, 842]);
  // Grey bars standing in for a photographed page: there is no text layer.
  for (let i = 0; i < 12; i++) {
    page.drawRectangle({ x: 50, y: 760 - i * 40, width: 300 + (i % 3) * 80, height: 12, color: rgb(0.6, 0.6, 0.6) });
  }
  return document.save();
}

const registered = '5123 4567 8901';
const out = path.resolve(import.meta.dirname, '../data/samples');
mkdirSync(out, { recursive: true });

const files: [string, Promise<Uint8Array>][] = [
  ['1-clean.pdf', invoice({ number: 'INV-A-1001', paperPrice: 1250, account: registered })],
  ['2-overcharge.pdf', invoice({ number: 'INV-A-1002', paperPrice: 1350, account: registered })],
  ['3-wrong-account.pdf', invoice({ number: 'INV-A-1003', paperPrice: 1250, account: '7777 8888 9999' })],
  ['4-duplicate.pdf', invoice({ number: 'INV-A-1001', paperPrice: 1250, account: registered })],
  ['5-scan.pdf', scan()],
  ['6-not-received.pdf', monitors()],
];
for (const [name, bytes] of files) writeFileSync(path.join(out, name), await bytes);
console.log(`Wrote ${files.length} invoices to ${out}`);
