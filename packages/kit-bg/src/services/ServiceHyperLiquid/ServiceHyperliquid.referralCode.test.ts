import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityPerp } from '../../dbs/simple/entity/SimpleDbEntityPerp';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import ServiceHyperliquid from './ServiceHyperliquid';

jest.mock('p-timeout', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('./hyperLiquidApiClients', () => ({ hyperLiquidApiClients: {} }));
jest.mock('../../dbs/simple/entity/perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => undefined,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStoresAfterClear: () => Promise.resolve(),
}));

function start() {
  const perp = new SimpleDbEntityPerp();
  Reflect.set(perp, 'appStorage', createMemoryStorage(null));
  const service = new ServiceHyperliquid({
    backgroundApi: {
      simpleDb: { perp },
      serviceDApp: { notifyHyperliquidPerpConfigChanged: jest.fn() },
    },
  });
  return { perp, service };
}

describe('ServiceHyperliquid.updatePerpConfig and the referral code to bind', () => {
  let previousScope: boolean | undefined;

  beforeAll(() => {
    previousScope = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    globalJotaiStorageReadyHandler.resolveReady(true);
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousScope;
  });

  it('replaces a code kept in referralCode with a non-empty server code', async () => {
    const { perp, service } = start();
    await perp.setPerpData((prev) => ({ ...prev, referralCode: 'R7EKUT' }));

    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    expect((await perp.getPerpData()).referralCode).toBe('SERVER');
  });

  it('keeps an accepted invite code for its wallet through a server refresh', async () => {
    const { perp, service } = start();
    await perp.setAcceptedInviteReferralCode({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });

    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    expect(await perp.getReferralCodeToBind({ walletId: 'hd-1' })).toBe(
      'R7EKUT',
    );
    expect(await perp.getReferralCodeToBind({ walletId: 'hd-2' })).toBe(
      'SERVER',
    );
  });
});
