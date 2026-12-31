// What opens the picker, and what it then stands beside. The accounts are read as the pointer gets to it, so they are there
// when it opens.
import { createContext, useCallback, useContext } from 'react';
import type { ComponentProps, RefObject } from 'react';

import { PopoverTrigger } from '@onekeyhq/components/src/desktop/ui/popover';

export const TriggerContext = createContext<{
  trigger: RefObject<HTMLElement | null>;
  // It is about to be opened.
  warm: () => void;
}>({ trigger: { current: null }, warm: () => {} });

export function DesktopAccountPickerTrigger({
  ref,
  onPointerEnter,
  ...props
}: ComponentProps<typeof PopoverTrigger>) {
  const { trigger, warm } = useContext(TriggerContext);
  const refs = useCallback(
    (element: HTMLButtonElement | null) => {
      trigger.current = element;
      if (typeof ref === 'function') return ref(element);
      if (ref) ref.current = element;
      return undefined;
    },
    [ref, trigger],
  );
  return (
    <PopoverTrigger
      {...props}
      ref={refs}
      onPointerEnter={(event) => {
        warm();
        onPointerEnter?.(event);
      }}
    />
  );
}
