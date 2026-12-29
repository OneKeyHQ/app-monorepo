import { useState } from 'react';

import { useIsTransientWindowRotationActive } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import { useSafeAreaInsets } from './useLayout';

// For page chrome that pads itself with the insets. Native layout resizes the
// page in the frame the window rotates, but the new insets only reach JS some
// frames later. In landscape a three-button navigation bar moves to a side and
// the status bar can be shorter, so a page coming back to portrait would show
// its header and footer out of place and then jump. Keep the insets from before
// a transient rotation until it is over.
export function useSettledSafeAreaInsets() {
  const insets = useSafeAreaInsets();
  const isRotating = useIsTransientWindowRotationActive();
  const [settledInsets, setSettledInsets] = useState(insets);
  if (!isRotating && settledInsets !== insets) {
    setSettledInsets(insets);
  }
  return isRotating ? settledInsets : insets;
}
