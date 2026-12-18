import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/src/consts/perp';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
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
// hd-1's recovery phrase, removed and imported again as hd-3.
const HD_3_ACCOUNT = "hd-3--m/44'/60'/0'/1/0";
const HD_4_ACCOUNT = "hd-4--m/44'/60'/0'/0/0";
// Another account of hd-5, whose first EVM account was removed.
const HD_5_ACCOUNT = "hd-5--m/44'/60'/0'/0/1";
const ADDRESS_1 = '0x1111111111111111111111111111111111111111';
const ADDRESS_2 = '0x2222222222222222222222222222222222222222';
const ADDRESS_5 = '0x5555555555555555555555555555555555555555';

// The first EVM address each wallet record keeps. hd-1 and hd-4 are older
// wallets without it.
const walletFirstEvmAddresses: Record<string, string> = {
  'hd-2': ADDRESS_2,
  'hd-3': ADDRESS_1,
  'hd-5': ADDRESS_5,
};

// First EVM account of each wallet, the account an invite is bound with.
// hd-4's and hd-5's cannot be read.
const firstEvmAddresses: Record<string, string> = {
  "hd-1--m/44'/60'/0'/0/0": ADDRESS_1,
  "hd-2--m/44'/60'/0'/0/0": ADDRESS_2,
  "hd-3--m/44'/60'/0'/0/0": ADDRESS_1,
};

function start() {
  const perp = new SimpleDbEntityPerp();
  Reflect.set(perp, 'appStorage', createMemoryStorage(null));
  const referralCode = new SimpleDbEntityReferralCode();
  Reflect.set(referralCode, 'appStorage', createMemoryStorage(null));
  const getAccount = jest.fn(
    async ({
      accountId,
      networkId,
    }: {
      accountId: string;
      networkId: string;
    }) => {
      const address = firstEvmAddresses[accountId];
      if (!address || networkId !== getNetworkIdsMap().eth) {
        throw new OneKeyLocalError('Account not found');
      }
      return { address };
    },
  );
  const getWalletSafe = jest.fn(async ({ walletId }: { walletId: string }) => ({
    id: walletId,
    firstEvmAddress: walletFirstEvmAddresses[walletId],
  }));
  const service = new ServiceHyperliquid({
    backgroundApi: {
      simpleDb: { perp, referralCode },
      serviceAccount: { getAccount, getWalletSafe },
      serviceDApp: { notifyHyperliquidPerpConfigChanged: jest.fn() },
    },
  });
  return { getAccount, getWalletSafe, perp, referralCode, service };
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
    const { getAccount, getWalletSafe, referralCode, service } = start();
    await referralCode.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: "hd-1--m/44'/60'/0'/0/7" }),
    ).resolves.toBe('R7EKUT');
    await expect(
      service.getReferrerCodeToBind({ accountId: HD_2_ACCOUNT }),
    ).resolves.toBe('SERVER');
    await expect(
      service.getReferrerCodeToBind({ accountId: undefined }),
    ).resolves.toBe('SERVER');
    await expect(
      service.getReferrerCodeToBind({
        accountId: `external--60--${ADDRESS_1}`,
      }),
    ).resolves.toBe('SERVER');
    // Only HD and hardware wallets can accept an invite. hd-2's record keeps
    // its first EVM address, so only hd-1's account is read.
    expect(getWalletSafe.mock.calls.map(([params]) => params)).toEqual([
      { walletId: 'hd-1' },
      { walletId: 'hd-2' },
    ]);
    expect(getAccount.mock.calls.map(([params]) => params)).toEqual([
      { accountId: HD_1_ACCOUNT, networkId: getNetworkIdsMap().eth },
    ]);
  });

  it('keeps an accepted invite after the first EVM account of the wallet is removed', async () => {
    const { getAccount, referralCode, service } = start();
    await referralCode.setAcceptedPerpsInviteCode({
      address: ADDRESS_5,
      referralCode: 'R7EKUT',
    });
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_5_ACCOUNT }),
    ).resolves.toBe('R7EKUT');
    expect(getAccount).not.toHaveBeenCalled();
  });

  it('keeps an accepted invite for a wallet removed and imported again', async () => {
    const { referralCode, service } = start();
    // Accepted while the wallet was hd-1.
    await referralCode.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_3_ACCOUNT }),
    ).resolves.toBe('R7EKUT');
  });

  it('binds the server code when neither the wallet record nor the first EVM account has the address', async () => {
    const { referralCode, service } = start();
    await referralCode.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });
    await service.updatePerpConfig({
      referrerConfig: { referralCode: 'SERVER' },
    });

    await expect(
      service.getReferrerCodeToBind({ accountId: HD_4_ACCOUNT }),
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
      address: ADDRESS_1,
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
