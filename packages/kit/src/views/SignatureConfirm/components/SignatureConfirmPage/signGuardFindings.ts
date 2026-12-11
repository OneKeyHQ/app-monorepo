import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ISignGuardLine, ISignGuardTone } from './signGuardVerdict';

// Two marks: a circled question mark for what isn't known, a triangle for what was found, amber or red by how bad.
export const SIGN_GUARD_MARK: Record<
  ISignGuardTone,
  { icon: IKeyOfIcons; iconColor: IIconProps['color'] }
> = {
  neutral: { icon: 'QuestionmarkSolid', iconColor: '$iconSubdued' },
  caution: { icon: 'ErrorSolid', iconColor: '$iconCaution' },
  critical: { icon: 'ErrorSolid', iconColor: '$iconCritical' },
};

// Draws the card's lines in place of the footer's own, with what opens them (SignGuardFindingDetails); none where the
// page has nothing to open.
const SignGuardFindingsContext = createContext<
  ((lines: ISignGuardLine[]) => ReactNode) | undefined
>(undefined);

export const SignGuardFindingsProvider = SignGuardFindingsContext.Provider;

export function useSignGuardFindingsRenderer() {
  return useContext(SignGuardFindingsContext);
}

// A check run again can find nothing any more: on the web the card fades where it stands before the footer closes up.
const LEAVE_MS = 160;

export function useSignGuardLeaving<
  T extends {
    isCard: boolean;
    isChecking: boolean;
    lines: ISignGuardLine[];
    isRed: boolean;
    isTickNeeded: boolean;
  },
>(state: T): T & { isLeaving: boolean } {
  const isOn = Boolean(useSignGuardFindingsRenderer()) && !platformEnv.isNative;
  const lastCardRef = useRef<T | undefined>(undefined);
  const [wasCard, setWasCard] = useState(state.isCard);
  const [held, setHeld] = useState<T>();
  if (state.isCard) {
    lastCardRef.current = state;
  }
  if (wasCard !== state.isCard) {
    setWasCard(state.isCard);
    setHeld(
      isOn && !state.isCard && !state.isChecking
        ? lastCardRef.current
        : undefined,
    );
  }
  useEffect(() => {
    if (!held) {
      return undefined;
    }
    const timer = setTimeout(() => setHeld(undefined), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [held]);
  return held
    ? {
        ...state,
        lines: held.lines,
        isCard: true,
        isRed: held.isRed,
        isTickNeeded: held.isTickNeeded,
        isLeaving: true,
      }
    : { ...state, isLeaving: false };
}
