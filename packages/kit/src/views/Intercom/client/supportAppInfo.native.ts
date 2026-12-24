import { osName, osVersion } from 'expo-device';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

// "6.9.0 (2026122401) · iOS 27.2", with a no-break space before each version so
// that it stays on the line of its name.
export async function getSupportAppInfo() {
  return `${platformEnv.version ?? ''}\u00A0(${platformEnv.buildNumber ?? ''}) · ${osName ?? ''}\u00A0${osVersion ?? ''}`;
}
