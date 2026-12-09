import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';

import {
  prefetchAcceptInvite,
  takeAcceptInvitePrefetch,
} from './acceptInvitePrefetch';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      lookupInviteCode: jest.fn(),
      getPostConfig: jest.fn(),
    },
  },
}));

const service = backgroundApiProxy.serviceReferralCode as unknown as {
  lookupInviteCode: jest.Mock;
  getPostConfig: jest.Mock;
};

const profile = { nickname: 'Y**i', avatar: null, code: 'VIP999' };
const postConfig = { inviteeDiscount: { amount: 10, unit: '%' } };

describe('acceptInvitePrefetch', () => {
  beforeEach(() => {
    service.lookupInviteCode.mockReset();
    service.getPostConfig.mockReset();
  });

  it('shares one read between the landing prefetch and the dialog', async () => {
    service.lookupInviteCode.mockResolvedValue({ validity: 'valid', profile });
    service.getPostConfig.mockResolvedValue(postConfig);

    void prefetchAcceptInvite('VIP999');
    await expect(takeAcceptInvitePrefetch('VIP999')).resolves.toEqual({
      lookup: { validity: 'valid', profile },
      postConfig,
    });
    expect(service.lookupInviteCode).toHaveBeenCalledTimes(1);

    // Taken: the next link reads again instead of reusing the old answer.
    await takeAcceptInvitePrefetch('VIP999');
    expect(service.lookupInviteCode).toHaveBeenCalledTimes(2);
  });

  it('falls back to the generic invite when the reads fail', async () => {
    service.lookupInviteCode.mockRejectedValue(new Error('offline'));
    service.getPostConfig.mockRejectedValue(new Error('offline'));

    await expect(takeAcceptInvitePrefetch('ABC123')).resolves.toEqual({
      lookup: { validity: 'unknown', profile: null },
      postConfig: undefined,
    });
  });

  it('stops waiting for a slow rate', async () => {
    jest.useFakeTimers();
    try {
      service.lookupInviteCode.mockResolvedValue({
        validity: 'valid',
        profile: null,
      });
      service.getPostConfig.mockReturnValue(new Promise(() => {}));

      const result = takeAcceptInvitePrefetch('SLOW01');
      await jest.advanceTimersByTimeAsync(3000);
      await expect(result).resolves.toEqual({
        lookup: { validity: 'valid', profile: null },
        postConfig: undefined,
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
