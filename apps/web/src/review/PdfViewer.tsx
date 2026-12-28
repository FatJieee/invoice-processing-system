import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { appendNewPages } from './copies.js';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Draws the pages as pictures only: nothing in the document can be clicked or run. */
export function PdfViewer({ url }: { url: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const large = useRef<HTMLDivElement>(null);

  /** Brings the enlarged view up to date. They are copies: a cloned canvas would be blank. */
  function copyPages() {
    const view = large.current!;
    appendNewPages([...container.current!.querySelectorAll('canvas')], view.childElementCount, (page) => {
      const copy = document.createElement('canvas');
      copy.width = page.width;
      copy.height = page.height;
      copy.setAttribute('aria-label', page.getAttribute('aria-label')!);
      copy.getContext('2d')!.drawImage(page, 0, 0);
      view.append(copy);
    });
  }

  function enlarge() {
    if (!container.current!.querySelector('canvas')) return;
    large.current!.replaceChildren();
    copyPages();
    dialog.current!.showModal();
  }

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
        if (cancelled) break;
        target.append(canvas);
        if (dialog.current?.open) copyPages();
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
      {/* The frame fills the panel; the pages stay on screen while the fields are scrolled. */}
      <div className="pdf-frame">
        <div
          className="pdf-pages"
          ref={container}
          role="button"
          tabIndex={0}
          aria-label="Enlarge the invoice"
          onClick={(event) => {
            if (event.target instanceof HTMLCanvasElement) enlarge();
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            enlarge();
          }}
        />
      </div>
      {/* Escape closes it and returns the focus; so does a click anywhere but on a page. */}
      <dialog
        className="enlarged"
        ref={dialog}
        aria-label="Enlarged invoice"
        onClick={(event) => {
          if (!(event.target instanceof HTMLCanvasElement)) dialog.current!.close();
        }}
      >
        <div ref={large} />
      </dialog>
    </div>
  );
}
