import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 10;
/** All of the text goes to the model, and a small file can hold millions of characters. */
export const MAX_PDF_CHARS = 100_000;
const PARSE_TIMEOUT_MS = 15_000;

export type RejectReason = 'empty' | 'too_large' | 'not_pdf' | 'encrypted' | 'damaged' | 'too_many_pages' | 'too_much_text';

export type Inspection = { ok: true; pages: string[] } | { ok: false; reason: RejectReason };

type TextPiece = { x: number; y: number; text: string };

/** Rebuilds visual rows: pieces within 2pt of the same height form one line, left to right. */
function toLines(pieces: TextPiece[]): string {
  const rows: TextPiece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.y - piece.y) <= 2) row.push(piece);
    else rows.push([piece]);
  }
  return rows
    .map((row) => row.sort((a, b) => a.x - b.x).map((p) => p.text.trim()).join(' '))
    .join('\n');
}

export async function inspectPdf(bytes: Uint8Array): Promise<Inspection> {
  const reject = (reason: RejectReason): Inspection => ({ ok: false, reason });
  if (bytes.length === 0) return reject('empty');
  if (bytes.length > MAX_PDF_BYTES) return reject('too_large');
  if (Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') return reject('not_pdf');

  // pdf.js takes ownership of the buffer it is given, so hand it a copy.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, fail) => {
    timer = setTimeout(() => fail(new Error('PDF parsing timed out')), PARSE_TIMEOUT_MS);
  });

  const read = async (): Promise<Inspection> => {
    const document = await task.promise;
    const { info } = await document.getMetadata();
    // Owner-password-only files open without a password but are still encrypted.
    if ((info as { EncryptFilterName?: string | null }).EncryptFilterName) return reject('encrypted');
    if (document.numPages > MAX_PDF_PAGES) return reject('too_many_pages');

    const pages: string[] = [];
    let characters = 0;
    for (let number = 1; number <= document.numPages; number++) {
      const content = await (await document.getPage(number)).getTextContent();
      const pieces = content.items.flatMap((item) =>
        'str' in item && item.str.trim() ? [{ x: item.transform[4]!, y: item.transform[5]!, text: item.str }] : [],
      );
      pages.push(toLines(pieces));
      characters += pages.at(-1)!.length;
      if (characters > MAX_PDF_CHARS) return reject('too_much_text');
    }
    return pages.length === 0 ? reject('damaged') : { ok: true, pages };
  };

  try {
    return await Promise.race([read(), timeout]);
  } catch (error) {
    return reject((error as Error).name === 'PasswordException' ? 'encrypted' : 'damaged');
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}
