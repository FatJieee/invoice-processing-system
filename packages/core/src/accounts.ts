import { normalizeAccount } from './normalize.js';

// The model is not the only reader of bank accounts: this finds them in the text of the PDF too.
// It looks near the words that usually introduce one, so an account presented some other way is missed.
const INTRODUCES =
  /\b(pay|payable|payment|bank|banking|acc|acct|account|akaun|remit|remittance|transfer|giro|iban|maybank|cimb|rhb|hsbc|uob|ocbc|ambank)\b|\ba\/c\b/i;
/** Numbers that say what they are, and are not accounts. */
const OTHER_NUMBER = /\b(tel|telephone|phone|fax|mobile|whatsapp|company no|reg no|registration no)\b\D{0,10}\d[\d -]*/gi;
/** Digits with single spaces or hyphens, not part of a code, a date with slashes or an amount. */
const NUMBER = /(?<![\w.,/+-])\d+(?:[ -]\d+)*(?!\w|[.,]\d)/g;
// Malaysian bank accounts have 10 to 16 digits.
const MIN_DIGITS = 10;
const MAX_DIGITS = 17;

const numbersIn = (line: string): string[] =>
  (line.replace(OTHER_NUMBER, ' ').match(NUMBER) ?? []).filter((found) => {
    const digits = found.replace(/\D/g, '').length;
    return digits >= MIN_DIGITS && digits <= MAX_DIGITS;
  });

/** Each account once, however it is spaced; a later spelling replaces an earlier one. */
export const uniqueAccounts = (accounts: string[]): string[] => [
  ...new Map(accounts.map((account) => [normalizeAccount(account), account])).values(),
];

export function accountsInText(pages: string[]): string[] {
  const found = pages.flatMap((page) => {
    const lines = page.split('\n');
    return lines.flatMap((line, index) => {
      if (!INTRODUCES.test(line)) return [];
      const here = numbersIn(line);
      // A heading such as "Account No:" may have its number underneath.
      return here.length > 0 ? here : numbersIn(lines[index + 1] ?? '');
    });
  });
  return uniqueAccounts(found);
}

export const isPrinted = (account: string, pages: string[]): boolean =>
  normalizeAccount(pages.join('\n')).includes(normalizeAccount(account));
