import { readAppResetMarker } from '../services/appResetState';

/**
 * Read-only view of the reset marker for foreground startup code, which has
 * to know whether a reset may be pending before the background service can
 * answer. What a marker means is still for `ServiceApp` to decide.
 */
export function readAppResetStartupMarker() {
  return readAppResetMarker();
}
