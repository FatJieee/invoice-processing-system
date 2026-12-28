import { useEffect } from 'react';

/** A short confirmation that leaves by itself. The empty box stays so that screen readers hear it. */
export function Notice({ text, onDone }: { text: string; onDone(): void }) {
  useEffect(() => {
    if (!text) return;
    const timer = window.setTimeout(onDone, 4000);
    return () => window.clearTimeout(timer);
  }, [text, onDone]);
  return <div className="notice" role="status">{text}</div>;
}
