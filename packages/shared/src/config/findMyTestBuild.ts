import platformEnv from '../platformEnv';

// This branch only ships as the Find My certification TestFlight build.
// Certification-only shortcuts (single Find My test tab, OTA suppression, and
// dev-signed Pro 2 / Neo verification & release-check skips) are restricted to
// native certification builds so ordinary desktop/web/extension onboarding
// always enforces genuine device attestation and release checks.
export const IS_FIND_MY_TEST_BUILD = true;

export function isFindMyCertificationBuild(): boolean {
  return Boolean(platformEnv.isNative && IS_FIND_MY_TEST_BUILD);
}
