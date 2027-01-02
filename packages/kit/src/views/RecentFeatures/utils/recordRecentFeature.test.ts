import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { recordRecentFeature } from './recordRecentFeature';

const mockRecord = jest.fn(async (_params: unknown) => undefined);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      recordRecentFeature: (params: unknown) => mockRecord(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/isTravelModeActive', () => ({
  isTravelModeActive: () => false,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtension: false },
}));

// These call it themselves, without the navigation listener.
describe.each(['notif', 'support', 'redeem'] as const)(
  'recordRecentFeature for %s',
  (id) => {
    beforeEach(() => jest.clearAllMocks());

    it('never calls the background in the extension', () => {
      Object.assign(platformEnv, { isExtension: true });
      recordRecentFeature(id);
      expect(mockRecord).not.toHaveBeenCalled();
    });

    it('sends the id elsewhere', () => {
      Object.assign(platformEnv, { isExtension: false });
      recordRecentFeature(id);
      expect(mockRecord.mock.calls).toEqual([[{ id }]]);
    });
  },
);
