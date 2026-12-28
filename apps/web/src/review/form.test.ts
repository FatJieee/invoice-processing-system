import { parseEdit } from '@ips/core';
import type { InvoiceDetail, SessionUser } from '@ips/shared';
import { expect, test } from 'vitest';
import { allowedActions, canSave, supplierLabel, toForm } from './form.js';

const detail = (change: Partial<InvoiceDetail> = {}): InvoiceDetail => ({
  id: 1, displayNo: 'INV-000001', status: 'ready', originalFilename: 'a.pdf', supplierName: 'Acme',
  invoiceNumber: 'A-1', currency: 'MYR', totalSen: 123_450, anomalyCount: 0, createdAt: '2026-12-26T00:00:00Z',
  poNumber: 'PO-1', invoiceDate: '2026-04-03', dueDate: null, taxSen: -5, bankAccounts: ['123'],
  lines: [{
    lineNo: 1, itemCode: 'A', description: null, quantityMilli: 1_500_500, unitPriceSen: 100, lineTotalSen: null,
    poLineId: 7, poLineManual: false,
  }],
  anomalies: [], blockers: [], checks: null, failureReason: null, version: 3, checksHash: 'h', supplierId: 2,
  supplierManual: false, poId: 1, submittedBy: null, decidedBy: null, decisionReason: null, involvedUserIds: [1],
  ...change,
});
const clerk: SessionUser = { id: 1, name: 'P', role: 'processor' };
const manager: SessionUser = { id: 2, name: 'M', role: 'manager' };

test('the form shows values as a person types them, and they read back unchanged', () => {
  const form = toForm(detail());
  expect(form).toMatchObject({
    version: 3, supplierId: null, invoiceDate: '03/04/2026', dueDate: '', taxAmount: '-0.05', totalAmount: '1,234.50',
    lines: [{ quantity: '1,500.5', unitPrice: '1.00', lineTotal: '', poLineId: null }],
  });
  expect(parseEdit(form)).toMatchObject({
    ok: true,
    data: { invoiceDate: '2026-04-03', taxSen: -5, totalSen: 123_450, lines: [{ quantityMilli: 1_500_500, lineTotalSen: null }] },
  });
});

test('choices made by hand are kept in the form', () => {
  const line = { ...detail().lines[0]!, poLineManual: true };
  expect(toForm(detail({ supplierManual: true, lines: [line] }))).toMatchObject({ supplierId: 2, lines: [{ poLineId: 7 }] });
});

test('who may do what', () => {
  const can = (change: Partial<InvoiceDetail>, user: SessionUser) => allowedActions(detail(change), user);
  const pending = { status: 'pending_approval', submittedBy: 1 } as const;

  expect(can({}, clerk)).toMatchObject({ edit: true, submit: true, withdraw: false, approve: false, reject: false });
  expect(can({ status: 'needs_review', blockers: ['MISSING_TOTAL'] }, clerk)).toMatchObject({ edit: true, submit: false });
  expect(can(pending, clerk)).toMatchObject({ edit: false, withdraw: true, approve: false, reject: false });
  expect(can(pending, manager)).toMatchObject({ withdraw: false, approve: true, reject: true });
  expect(can({ ...pending, involvedUserIds: [1, 2] }, manager)).toMatchObject({ approve: false, reject: true });
  expect(can({ ...pending, submittedBy: 2 }, manager)).toMatchObject({ withdraw: true });
  expect(Object.values(can({ status: 'approved' }, manager))).not.toContain(true);
  expect(Object.values(can({ status: 'discarded' }, manager))).not.toContain(true);
  expect(can({ status: 'needs_review', blockers: ['NOT_REVIEWED'] }, clerk).discard).toBe(true);
  expect(can({}, manager).discard).toBe(true);
  expect(can(pending, manager).discard).toBe(false);
});

test('a failed extraction can be saved without typing anything', () => {
  expect(canSave(detail(), false)).toBe(false);
  expect(canSave(detail(), true)).toBe(true);
  expect(canSave(detail({ status: 'needs_review', blockers: ['NOT_REVIEWED'] }), false)).toBe(true);
});

test('a supplier chosen by hand is named beside the printed name', () => {
  const suppliers = [{ id: 2, name: 'Acme' }];
  expect(supplierLabel(detail({ supplierName: 'Evil Sdn Bhd', supplierManual: true }), suppliers)).toBe(
    'Evil Sdn Bhd (matched by hand to Acme)',
  );
  expect(supplierLabel(detail({ supplierName: null }), suppliers)).toBe('—');
});
