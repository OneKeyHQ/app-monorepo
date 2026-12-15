import { Stack } from '@onekeyhq/components';

import { EarnPhoneGuideBar } from '../phoneGuide/EarnPhoneGuideBar';

import { EarnDesktopGuidePortal } from './EarnDesktopGuidePortal';

import type { IEarnGuideHome } from './useEarnGuideHome';

export type IEarnDesktopGuideControllerProps = {
  guide: IEarnGuideHome;
};

/**
 * The folded guide on the desktop home (D125): the pill in the window's
 * corner, over whatever the home scrolls. None while the guide's window
 * shows a step card (D120)
 */
export function EarnDesktopGuideController({
  guide,
}: IEarnDesktopGuideControllerProps) {
  const { bar, onOpenStep, onHide } = guide;
  if (!bar) return null;
  return (
    <EarnDesktopGuidePortal>
      <Stack right="$6" bottom="$6" zIndex={40} style={{ position: 'fixed' }}>
        <EarnPhoneGuideBar
          done={bar.done}
          total={bar.total}
          onPress={onOpenStep}
          onHide={onHide}
        />
      </Stack>
    </EarnDesktopGuidePortal>
  );
}
