// Whether it is open: said from outside, or its own to know.
import { useCallback, useState } from 'react';

export function useOpen(said?: boolean, onChange?: (open: boolean) => void) {
  const [own, setOwn] = useState(false);
  const setOpen = useCallback(
    (next: boolean) => {
      setOwn(next);
      onChange?.(next);
    },
    [onChange],
  );
  return [said ?? own, setOpen] as const;
}
