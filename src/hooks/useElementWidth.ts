import { useEffect, useState } from "react";

/** Width of an element, followed as the page changes size. Attach the returned setter as its ref. */
export function useElementWidth(fallback: number) {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(100, entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { ref, width };
}
