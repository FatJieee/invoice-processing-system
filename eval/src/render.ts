import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Case, Layout } from './cases.js';

type Column = 'code' | 'description' | 'quantity' | 'price' | 'amount';
type Style = {
  title: string;
  number: string;
  po: string;
  issued: string;
  due: string;
  tax: string;
  total: string;
  bank: string;
  headings: Record<Column, string>;
  /** Columns left to right, with where each starts. */
  columns: [Column, number][];
  date(iso: string): string;
  money(sen: number, currency: string): string;
  /** Where the supplier's name and the invoice details start. */
  nameX: number;
  detailsX: number;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (iso: string) => iso.split('-') as [string, string, string];
const figure = (sen: number) =>
  (sen / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const symbol = (currency: string) => (currency === 'MYR' ? 'RM' : currency);

const STYLES: Record<Layout, Style> = {
  1: {
    title: 'TAX INVOICE', number: 'Invoice No:', po: 'PO Number:', issued: 'Invoice Date:', due: 'Due Date:',
    tax: 'SST (6%):', total: 'Total:', bank: 'Pay to: Maybank',
    headings: { code: 'Code', description: 'Description', quantity: 'Qty', price: 'Unit Price', amount: 'Amount' },
    columns: [['code', 50], ['description', 120], ['quantity', 320], ['price', 380], ['amount', 470]],
    date: (iso) => parts(iso).reverse().join('/'),
    money: (sen, currency) => `${symbol(currency)} ${figure(sen)}`,
    nameX: 50, detailsX: 50,
  },
  2: {
    title: 'INVOICE', number: 'Invoice #', po: 'Your Order', issued: 'Date', due: 'Payment Due',
    tax: 'Service Tax', total: 'Amount Due', bank: 'CIMB account',
    headings: { code: 'Item', description: 'Particulars', quantity: 'Quantity', price: 'Price', amount: 'Total' },
    columns: [['description', 50], ['code', 260], ['quantity', 340], ['price', 405], ['amount', 485]],
    date: (iso) => {
      const [year, month, day] = parts(iso);
      return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
    },
    money: (sen, currency) => `${currency} ${figure(sen)}`,
    nameX: 300, detailsX: 300,
  },
  3: {
    title: 'Sales Invoice', number: 'Ref:', po: 'PO Ref:', issued: 'Issued:', due: 'Pay By:',
    tax: 'Tax:', total: 'Grand Total:', bank: 'Bank: Public Bank, A/C',
    headings: { code: 'Part No', description: 'Goods', quantity: 'Qty', price: 'Each', amount: 'Value' },
    columns: [['quantity', 50], ['code', 100], ['description', 180], ['price', 390], ['amount', 475]],
    date: (iso) => parts(iso).reverse().join('-'),
    money: (sen, currency) => `${symbol(currency)}${figure(sen)}`,
    nameX: 50, detailsX: 360,
  },
  4: {
    title: 'COMMERCIAL INVOICE', number: 'Document Number', po: 'Purchase Order', issued: 'Document Date',
    due: 'Settlement Date', tax: 'Sales Tax', total: 'TOTAL PAYABLE', bank: 'Remit to Hong Leong Bank',
    headings: { code: 'SKU', description: 'Item Description', quantity: 'Units', price: 'Rate', amount: 'Line Total' },
    columns: [['code', 50], ['description', 125], ['price', 320], ['quantity', 410], ['amount', 470]],
    date: (iso) => iso,
    money: (sen, currency) => `${figure(sen)} ${symbol(currency)}`,
    nameX: 180, detailsX: 50,
  },
  5: {
    title: 'INVOIS / INVOICE', number: 'No. Invois:', po: 'No. PO:', issued: 'Tarikh:', due: 'Tarikh Akhir:',
    tax: 'SST:', total: 'JUMLAH / TOTAL:', bank: 'Akaun RHB:',
    headings: { code: 'Kod', description: 'Butiran', quantity: 'Kuantiti', price: 'Harga', amount: 'Jumlah' },
    columns: [['description', 50], ['quantity', 255], ['price', 320], ['amount', 405], ['code', 490]],
    date: (iso) => parts(iso).reverse().join('.'),
    money: (sen, currency) => `${symbol(currency)} ${figure(sen)}`,
    nameX: 50, detailsX: 330,
  },
};

export async function render({ layout, kind, truth, note }: Case): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const page = document.addPage([595, 842]);
  if (kind === 'scan') {
    // Grey bars standing in for a photographed page: there is no text layer.
    for (let i = 0; i < 12; i++) {
      page.drawRectangle({ x: 50, y: 760 - i * 40, width: 300 + (i % 3) * 80, height: 12, color: rgb(0.6, 0.6, 0.6) });
    }
    return document.save();
  }

  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const style = STYLES[layout];
  const write = (text: string, x: number, y: number, strong = false) =>
    page.drawText(text, { x, y, size: 9, font: strong ? bold : font });
  const money = (sen: number) => style.money(sen, truth.currency!);

  write(truth.supplierName!, style.nameX, 800, true);
  write(style.title, style.nameX === 50 ? 430 : 50, 800, true);
  const details = [
    [style.number, truth.invoiceNumber],
    [style.po, truth.poNumber],
    [style.issued, truth.invoiceDate && style.date(truth.invoiceDate)],
    [style.due, truth.dueDate && style.date(truth.dueDate)],
  ].filter(([, value]) => value);
  details.forEach(([label, value], i) => write(`${label} ${value}`, style.detailsX, 765 - i * 16));

  for (const [column, x] of style.columns) write(style.headings[column], x, 670, true);
  truth.lines.forEach((line, i) => {
    const cells: Record<Column, string> = {
      code: line.itemCode!,
      description: line.description!,
      quantity: String(line.quantityMilli! / 1000),
      price: money(line.unitPriceSen!),
      amount: money(line.lineTotalSen!),
    };
    for (const [column, x] of style.columns) write(cells[column], x, 650 - i * 18);
  });

  if (truth.taxSen !== null) write(`${style.tax} ${money(truth.taxSen)}`, 350, 540);
  write(`${style.total} ${money(truth.totalSen!)}`, 350, 522, true);
  for (const [i, account] of truth.bankAccounts.entries()) write(`${style.bank} ${account}`, 50, 480 - i * 16);
  if (note) write(note, 50, 420);
  return document.save();
}
