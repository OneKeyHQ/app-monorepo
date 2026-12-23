import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { SharingOptions } from '@onekeyfe/react-native-sharing';

const sharing = {
  shareAsync: async (
    _url: string,
    _options: SharingOptions = {},
  ): Promise<void> => {
    throw new OneKeyLocalError('Function not implemented.');
  },
  isAvailableAsync: async (): Promise<boolean> => {
    throw new OneKeyLocalError('Function not implemented.');
  },
};

// only native modules available, please check index.native.ts
export default sharing;
