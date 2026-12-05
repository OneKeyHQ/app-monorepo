import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';

export function reloadDesktopProfile() {
  try {
    BootRecovery.markBootSuccess();
  } catch {
    // The current renderer can reload even when the preload bridge is absent.
  }
  globalThis.location.reload();
}
