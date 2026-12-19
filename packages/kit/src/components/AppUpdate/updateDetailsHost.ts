import {
  isBlockingLevel,
  overlayStore,
} from '@onekeyfe/react-native-native-overlay';

import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';

// Desktop UI and background business code share this renderer runtime.
type IUpdateDetailsHost = (target: IAppUpdateInfo, open: boolean) => boolean;
const hosts = new Set<IUpdateDetailsHost>();

export function registerUpdateDetailsHost(host: IUpdateDetailsHost) {
  hosts.add(host);
  return () => {
    hosts.delete(host);
  };
}

export function tryOpenUpdateDetails(target: IAppUpdateInfo, open = true) {
  for (const host of hosts) {
    if (host(target, open)) return true;
  }
  return false;
}

export function hasBlockingUpdateOverlay(protectedOnly = false) {
  return overlayStore
    .getSnapshot()
    .entries.some(
      (entry) =>
        entry.blocking &&
        !entry.suspended &&
        isBlockingLevel(entry.level) &&
        (!protectedOnly || entry.level !== 'modal'),
    );
}
