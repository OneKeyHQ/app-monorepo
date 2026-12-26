// PROTO(wide-sidebar) — whether a name is cut, or has no room at all: it then fades out at its end and says itself in a
// tip; one that fits is left alone.
import { useLayoutEffect, useRef, useState } from 'react';

export function useCut<T extends HTMLElement>(
  name: string,
  ...changes: unknown[]
) {
  const [cut, setCut] = useState(false);
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const label = ref.current?.querySelector(name);
    if (!label) return undefined;
    const check = () =>
      setCut(!label.clientWidth || label.scrollWidth > label.clientWidth + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(label);
    return () => observer.disconnect();
    // The name itself, and whether it is there to be measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, changes);
  return { cut, ref };
}
