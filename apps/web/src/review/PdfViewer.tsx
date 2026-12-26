import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Draws the pages as pictures only: nothing in the document can be clicked or run. */
export function PdfViewer({ url }: { url: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const target = container.current!;
    let cancelled = false;
    const loading = getDocument({ url });
    void (async () => {
      const document_ = await loading.promise;
      for (let number = 1; number <= document_.numPages && !cancelled; number++) {
        const page = await document_.getPage(number);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.setAttribute('aria-label', `Page ${number}`);
        await page.render({ canvas, viewport }).promise;
        if (!cancelled) target.append(canvas);
      }
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      void loading.destroy();
      target.replaceChildren();
    };
  }, [url]);

  return (
    <div className="pdf">
      {failed && <p className="error">The PDF could not be shown. <a href={url}>Open it</a></p>}
      <div ref={container} />
    </div>
  );
}
