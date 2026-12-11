import type { ComponentType } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';

import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';

import type { IOverlayViewProps } from '@onekeyfe/react-native-native-overlay';

// `hostDocument` comes with the app's patch of the package and is web only.
const OverlayViewWithHost = OverlayView as ComponentType<
  IOverlayViewProps & { hostDocument?: Document }
>;

/** An OverlayView in the layers of the document it is opened from. */
export function HostedOverlayView(props: IOverlayViewProps) {
  const hostDocument = useHostDocument();
  return (
    <OverlayViewWithHost
      {...props}
      {...(hostDocument ? { hostDocument } : undefined)}
    />
  );
}
