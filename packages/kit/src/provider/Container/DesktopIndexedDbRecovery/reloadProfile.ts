import { reportDesktopIndexedDbFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';

export function reloadDesktopProfile() {
  try {
    BootRecovery.markBootSuccess();
  } catch (error) {
    reportDesktopIndexedDbFault(
      'desktop-profile',
      'boot-success-marker',
      error,
    );
    // The current renderer can reload even when the preload bridge is absent.
  }
  globalThis.location.reload();
}
