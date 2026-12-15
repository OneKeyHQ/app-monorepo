import { OverlayView } from '@onekeyfe/react-native-native-overlay';

import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';

import type { IOverlayViewProps } from '@onekeyfe/react-native-native-overlay';

/** An OverlayView in the layers of the document it is opened from. */
export function HostedOverlayView(props: IOverlayViewProps) {
  const hostDocument = useHostDocument();
  return hostDocument ? (
    <OverlayView {...props} hostDocument={hostDocument} />
  ) : (
    <OverlayView {...props} />
  );
}
