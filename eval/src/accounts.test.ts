import { inspectPdf } from '@ips/api/pdf/inspect';
import { accountsInText, isPrinted, normalizeAccount } from '@ips/core';
import { expect, test } from 'vitest';
import { buildCases } from './cases.js';
import { render } from './render.js';

test('the text of every generated invoice yields its accounts and no other number', async () => {
  for (const testCase of buildCases().filter((c) => c.kind !== 'scan')) {
    const inspection = await inspectPdf(await render(testCase));
    if (!inspection.ok) throw new Error(testCase.id);
    const { bankAccounts } = testCase.truth;
    expect(accountsInText(inspection.pages).map(normalizeAccount), testCase.id).toEqual(bankAccounts.map(normalizeAccount));
    expect(bankAccounts.every((account) => isPrinted(account, inspection.pages)), testCase.id).toBe(true);
  }
});
