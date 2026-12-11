import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { SizableText, Stack, XStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { estimatedDateLabel } from '../../../utils/earnActivationLabel';

import { hasActivePrincipal, isActivationPending } from './myPortfolio.utils';

import type { IEarnPositionView } from './earnPositionModel';

/**
 * A stake still activating (Everstake; D392-D396, P167-P169): the day it
 * starts earning, in the slot a Withdraw takes once it does, and the change
 * in place when it does (D393, P168).
 */

/** An estimated day in a row's action slot (D392, G1.9) */
export function EstimatedDateText({
  at,
  ...textProps
}: { at: number } & ISizableTextProps) {
  const intl = useIntl();
  const label = estimatedDateLabel(intl, at);
  if (!label) {
    return null;
  }
  return (
    <SizableText
      size="$bodyMd"
      color="$textSubdued"
      numberOfLines={1}
      flexShrink={0}
      {...textProps}
    >
      {label}
    </SizableText>
  );
}

export function ActivationDateText({
  activatesAt,
  ...textProps
}: { activatesAt: number } & ISizableTextProps) {
  return <EstimatedDateText at={activatesAt} {...textProps} />;
}

// D393: 1.2 s after the page shows, a 0.48 s ease-out with a 4 px rise
const REVEAL_DELAY_MS = 1200;
const REVEAL_DURATION_MS = 480;
// The old layer leaves once the fade has played
const REVEAL_SETTLE_MS = 120;
const REVEAL_TRANSITION = [
  'popoverQuick',
  { duration: REVEAL_DURATION_MS },
] as ['popoverQuick', { duration: number }];
const SHOWN = { opacity: 1, y: 0 } as const;
const LEFT = { opacity: 0, y: -4 } as const;
const AWAITED = { opacity: 0, y: 4 } as const;

export type IEarnActivationReveal = {
  /**
   * `from` still shows the stake activating, `to` runs the change, `done`
   * holds its end in the same views
   */
  step: 'from' | 'to' | 'done';
  /** the day the stake had, for the slot its Withdraw takes */
  activatesAt?: number;
};

type IActivationState = 'activating' | 'earning' | 'other';

// The holdings this runtime last showed with nothing but a stake still
// activating, with that stake's day: a card that mounts once the stake
// earns still plays the change, once
const activatingHoldings = new Map<string, { activatesAt?: number }>();

function activationStateOf(position: IEarnPositionView): IActivationState {
  if (isActivationPending(position)) {
    return 'activating';
  }
  return hasActivePrincipal(position) &&
    !position.sections.some((section) => section.kind === 'pendingActivation')
    ? 'earning'
    : 'other';
}

function activationDateOf(position: IEarnPositionView): number | undefined {
  return position.sections
    .find((section) => section.kind === 'pendingActivation')
    ?.assets.find((asset) => asset.activatesAt)?.activatesAt;
}

/**
 * Whether a holding is changing from a stake still activating to one that
 * earns, and how far: the Deposited title and the first row's slot read
 * their old state until the change runs. Only the change from nothing but
 * the stake activating plays (D393); a stake joining an earning one simply
 * shows in its row (D394). Reduced motion shows the end state at once. My
 * portfolio's cards play it; the detail page shows the new state as it
 * loads (D396). Once played, the change stays at its end for the holding
 * rather than going away: the Withdraw it brought in is never mounted
 * again, so a press made while it played keeps its state.
 */
export function useActivationReveal(
  position: IEarnPositionView,
): IEarnActivationReveal | undefined {
  const reduceMotion = useReducedMotion();
  // Per account: one wallet's holding never plays another's change
  const key = `${position.source.owner}|${position.key}`;
  const state = activationStateOf(position);
  const activatesAt =
    state === 'activating' ? activationDateOf(position) : undefined;
  // What this card last showed, starting from what the runtime last showed
  const [shown, setShown] = useState<{
    key: string;
    state: IActivationState;
    activatesAt?: number;
  }>(() => {
    const remembered =
      state === 'earning' ? activatingHoldings.get(key) : undefined;
    return remembered
      ? { key, state: 'activating', activatesAt: remembered.activatesAt }
      : { key, state, activatesAt };
  });
  const [reveal, setReveal] = useState<IEarnActivationReveal>();
  if (
    shown.key !== key ||
    shown.state !== state ||
    shown.activatesAt !== activatesAt
  ) {
    // Set while rendering, so the first frame of the new state is the
    // change's own first frame
    const plays =
      shown.key === key &&
      shown.state === 'activating' &&
      state === 'earning' &&
      !reduceMotion;
    const isSameHolding = shown.key === key;
    setReveal((current) => {
      if (plays) {
        return { step: 'from', activatesAt: shown.activatesAt };
      }
      if (!isSameHolding || !current) {
        return undefined;
      }
      return current.step === 'done' ? current : { step: 'done' };
    });
    setShown({ key, state, activatesAt });
  }
  useEffect(() => {
    if (state === 'activating') {
      activatingHoldings.set(key, { activatesAt });
    } else {
      activatingHoldings.delete(key);
    }
  }, [key, state, activatesAt]);
  const mountedAtRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);
  useEffect(() => {
    if (!reveal || reveal.step === 'done') {
      return undefined;
    }
    if (reveal.step === 'from') {
      const shownFor = Date.now() - (mountedAtRef.current ?? Date.now());
      const timer = setTimeout(
        () => setReveal((current) => current && { ...current, step: 'to' }),
        Math.max(0, REVEAL_DELAY_MS - shownFor),
      );
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(
      () => setReveal((current) => current && { step: 'done' }),
      REVEAL_DURATION_MS + REVEAL_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [reveal]);
  return reveal;
}

/**
 * The change in place: what the spot showed rises out as what it shows now
 * rises in. The old layer lies over the new one at its start or end edge,
 * in a row, so its text keeps its own width; neither layer takes a press or
 * a screen reader's focus while it is hidden. Done, the old layer goes and
 * the new one stays where it is.
 */
function ActivationFade({
  step,
  from,
  align,
  children,
}: {
  step: IEarnActivationReveal['step'];
  from: ReactNode;
  align: 'start' | 'end';
  children: ReactNode;
}) {
  const isShown = step !== 'from';
  return (
    <XStack position="relative" ai="center">
      <Stack
        transition={REVEAL_TRANSITION}
        animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
        {...(isShown ? SHOWN : AWAITED)}
        pointerEvents={isShown ? 'auto' : 'none'}
        aria-hidden={!isShown}
        // Android keeps this view whole while its pointerEvents change
        // (REACT-NATIVE-3RP)
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
      >
        {children}
      </Stack>
      {from && step !== 'done' ? (
        <Stack
          position="absolute"
          top={0}
          bottom={0}
          {...(align === 'end' ? { right: 0 } : { left: 0 })}
          jc="center"
          transition={REVEAL_TRANSITION}
          animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
          {...(isShown ? LEFT : SHOWN)}
          pointerEvents="none"
          aria-hidden={isShown}
        >
          {from}
        </Stack>
      ) : null}
    </XStack>
  );
}

/** The Deposited title through the change: Pending activation gives way to it */
export function ActivationRevealTitle({
  reveal,
  children,
  ...textProps
}: {
  reveal: IEarnActivationReveal;
  children: string;
} & ISizableTextProps) {
  const intl = useIntl();
  return (
    <ActivationFade
      step={reveal.step}
      align="start"
      from={
        <SizableText numberOfLines={1} {...textProps}>
          {intl.formatMessage({ id: ETranslations.earn_pending_activation })}
        </SizableText>
      }
    >
      <SizableText numberOfLines={1} {...textProps}>
        {children}
      </SizableText>
    </ActivationFade>
  );
}

/**
 * The first Deposited row's slot through the change: the day gives way to
 * Withdraw. The phone row ends on it; the wide table has it right after the
 * token's name (`start`).
 */
export function ActivationRevealSlot({
  reveal,
  align = 'end',
  children,
}: {
  reveal: IEarnActivationReveal;
  align?: 'start' | 'end';
  children: ReactNode;
}) {
  return (
    <ActivationFade
      step={reveal.step}
      align={align}
      from={
        reveal.activatesAt ? (
          <ActivationDateText activatesAt={reveal.activatesAt} />
        ) : null
      }
    >
      {children}
    </ActivationFade>
  );
}
