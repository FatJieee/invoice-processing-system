import { PDFDocument, StandardFonts } from 'pdf-lib';

const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** One entry per page: its lines of text, or a page holding only a picture. */
export async function makePdf(pages: (string[] | 'image-only')[]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const content of pages) {
    const page = document.addPage([595, 842]);
    if (content === 'image-only') {
      const image = await document.embedPng(ONE_PIXEL_PNG);
      page.drawImage(image, { x: 50, y: 500, width: 200, height: 200 });
      continue;
    }
    content.forEach((line, index) => page.drawText(line, { x: 50, y: 790 - index * 18, size: 11, font }));
  }
  return document.save();
}
