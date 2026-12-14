import { useImperativeHandle, useMemo, useState } from 'react';
import type { Ref } from 'react';

import { Stack } from '@onekeyhq/components';

import { PrimeTopEdgeBlurLayer } from './PrimeTopEdgeBlurLayer';

export interface IPrimeTopEdgeBlurControl {
  setVisible: (visible: boolean) => void;
}

// Full blur down to the close button's bottom edge (its glyph ends about
// 20pt below its top), then a fade to clear.
const SOLID_BELOW_CLOSE_BUTTON_TOP = 20;
const FADE_HEIGHT = 32;

// The dashboard has no header: the close button floats over the page, and on
// a full-screen phone the content scrolls under the status bar. Once the page
// has moved, a blur that fades out downwards keeps both readable. It keeps
// its own state (like the referral page's ScrollEdgeFade) so the scroll
// handler toggles it without re-rendering the page.
export function PrimeTopEdgeBlur({
  closeButtonTop,
  controlRef,
}: {
  closeButtonTop: number;
  controlRef: Ref<IPrimeTopEdgeBlurControl>;
}) {
  const [isVisible, setIsVisible] = useState(false);
  useImperativeHandle(controlRef, () => ({ setVisible: setIsVisible }), []);

  const solidHeight = closeButtonTop + SOLID_BELOW_CLOSE_BUTTON_TOP;
  const height = solidHeight + FADE_HEIGHT;
  // One set of stops for every platform's gradient and mask.
  const fadeStops = useMemo(
    () => [solidHeight / height, 1] as const,
    [solidHeight, height],
  );

  if (!isVisible) {
    return null;
  }
  return (
    <Stack
      position="absolute"
      top={0}
      left={0}
      right={0}
      height={height}
      // Above the page, below the close button ($5).
      zIndex="$4"
      pointerEvents="none"
    >
      <PrimeTopEdgeBlurLayer fadeStops={fadeStops} />
    </Stack>
  );
}
