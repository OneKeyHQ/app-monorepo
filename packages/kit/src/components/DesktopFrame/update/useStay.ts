// What goes by itself waits for whoever is on it, then fades.
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

import { MS } from '@onekeyhq/components/src/desktop/tokens';

const LOOK_MS = 250;

export function useStay(
  isOn: boolean,
  ref: RefObject<HTMLElement | null>,
  // On it is the pointer, and where it would be taken from under it, the keyboard too.
  withKeyboard = false,
) {
  const [stay, setStay] = useState<'here' | 'leaving' | undefined>(
    isOn ? 'here' : undefined,
  );
  if (isOn && stay !== 'here') setStay('here');
  useEffect(() => {
    if (isOn || !stay) return undefined;
    if (stay === 'leaving') {
      const timer = setTimeout(() => setStay(undefined), MS.fade);
      return () => clearTimeout(timer);
    }
    const look = () => {
      const at = document.activeElement;
      const isHeld =
        ref.current?.matches(':hover') ||
        (withKeyboard &&
          ref.current?.contains(at) &&
          at?.matches(':focus-visible'));
      if (!isHeld) setStay('leaving');
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [isOn, ref, stay, withKeyboard]);
  return stay;
}
