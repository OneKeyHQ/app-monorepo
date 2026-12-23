import { isAvailableAsync, shareAsync } from '@onekeyfe/react-native-sharing';

import type { SharingOptions } from '@onekeyfe/react-native-sharing';

const sharing = {
  shareAsync: async (url: string, options: SharingOptions = {}) =>
    shareAsync(url, options),
  isAvailableAsync: async () => isAvailableAsync(),
};

// only native modules available, please check index.native.ts
export default sharing;
