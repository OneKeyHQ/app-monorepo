import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/src/consts/perp';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityPerp } from '../../dbs/simple/entity/SimpleDbEntityPerp';
import { SimpleDbEntityReferralCode } from '../../dbs/simple/entity/SimpleDbEntityReferralCode';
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

const HD_1_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
const HD_2_ACCOUNT = "hd-2--m/44'/60'/0'/0/0";

function start() {
  const perp = new SimpleDbEntityPerp();
  Reflect.set(perp, 'appStorage', createMemoryStorage(null));
  const referralCode = new SimpleDbEntityReferralCode();
  Reflect.set(referralCode, 'appStorage', createMemoryStorage(null));
  const service = new ServiceHyperliquid({
    backgroundApi: {
      simpleDb: { perp, referralCode },
      serviceDApp: { notifyHyperliquidPerpConfigChanged: jest.fn() },
    },
  });
  return { perp, referralCode, service };
}

describe('ServiceHyperliquid.getReferrerCodeToBind', () => {
  let previousScope: boolean | undefined;

  beforeAll(() => {
    previousScope = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    globalJotaiStorageReadyHandler.resolveReady(true);
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousScope;
  });

  it('binds an accepted invite only for accounts of the wallet that accepted it', async () => {
    const { referralCode, service } = start();
    await referralCode.setAcceptedPerpsInviteCode({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_1_ACCOUNT }),
    ).resolves.toBe('R7EKUT');
    await expect(
      service.getReferrerCodeToBind({ accountId: HD_2_ACCOUNT }),
    ).resolves.toBe('SERVER');
    await expect(
      service.getReferrerCodeToBind({ accountId: undefined }),
    ).resolves.toBe('SERVER');
  });

  it('ignores a code an older build kept in the legacy referralCode field', async () => {
    const { perp, service } = start();
    await perp.setPerpData((prev) => ({ ...prev, referralCode: 'R7EKUT' }));

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_1_ACCOUNT }),
    ).resolves.toBe(HYPERLIQUID_REFERRAL_CODE);

    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_1_ACCOUNT }),
    ).resolves.toBe('SERVER');
    expect(await perp.getPerpData()).toMatchObject({
      referralCode: 'R7EKUT',
      serverReferralCode: 'SERVER',
    });
  });

  it('keeps the last server code when the server sends none', async () => {
    const { service } = start();
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });
    await service.updatePerpConfig({ referrerConfig: { referralCode: '' } });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_2_ACCOUNT }),
    ).resolves.toBe('SERVER');
  });

  it('keeps an accepted invite when the Perps cache is cleared', async () => {
    const { perp, referralCode, service } = start();
    await referralCode.setAcceptedPerpsInviteCode({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await perp.clearRawData();

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_1_ACCOUNT }),
    ).resolves.toBe('R7EKUT');
    await expect(
      service.getReferrerCodeToBind({ accountId: HD_2_ACCOUNT }),
    ).resolves.toBe(HYPERLIQUID_REFERRAL_CODE);
  });
});
