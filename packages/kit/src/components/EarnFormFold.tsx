import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

import { HeightTransition, YStack } from '@onekeyhq/components';
import type { IHeightTransitionProps } from '@onekeyhq/components';

// When a row comes or goes, the rows below move in this long
export const ROWS_HEIGHT_MS = 200;

/**
 * A part of a form that is there only while it has something to show (the
 * result, the fee over the button), and a list's rows that fold in place (a
 * group's positions, a card's further rows). It opens and closes with a
 * height ease and stays drawn while its space closes; closed, it is gone, so
 * nothing in it can take the keyboard's focus. Its own padding goes inside,
 * so that closes with it. It lives with the shared components, apart from the
 * Staking forms, so that a list takes the fold without the forms
 */
export function EarnFormFold({
  shows,
  duration = ROWS_HEIGHT_MS,
  opacityDuration,
  easing,
  children,
}: {
  shows: boolean;
  duration?: number;
  // A list's own fade and curve, where it has them
  opacityDuration?: IHeightTransitionProps['opacityDuration'];
  easing?: IHeightTransitionProps['easing'];
  children: ReactNode;
}) {
  // There as the form opens, it shows at once; later, it opens
  const [isThereAtOpen] = useState(shows);
  const lastRef = useRef<ReactNode>(shows ? children : null);
  if (shows) {
    lastRef.current = children;
  }
  const [isGone, setIsGone] = useState(!shows);
  useEffect(() => {
    if (shows) {
      setIsGone(false);
      return;
    }
    const timer = setTimeout(() => setIsGone(true), duration + 50);
    return () => clearTimeout(timer);
  }, [duration, shows]);
  let content: ReactNode = null;
  if (shows) {
    content = children;
  } else if (!isGone) {
    content = lastRef.current;
  }
  return (
    <HeightTransition
      hide={!shows}
      duration={duration}
      opacityDuration={opacityDuration}
      easing={easing}
      skipInitialAnimation={isThereAtOpen}
    >
      {content ? <YStack aria-hidden={!shows}>{content}</YStack> : null}
    </HeightTransition>
  );
}
