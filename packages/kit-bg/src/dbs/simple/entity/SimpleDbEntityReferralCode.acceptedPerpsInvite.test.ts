import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityReferralCode } from './SimpleDbEntityReferralCode';

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityReferralCode();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

describe('SimpleDbEntityReferralCode accepted Perps invite codes', () => {
  it('keeps each code for the wallet that accepted it, across a restart', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);

    await entity.setAcceptedPerpsInviteCode({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });
    await entity.setAcceptedPerpsInviteCode({
      walletId: 'hw-abc',
      referralCode: 'OTHER',
    });

    const restarted = createEntity(storage);
    await expect(
      restarted.getAcceptedPerpsInviteCode({ walletId: 'hd-1' }),
    ).resolves.toBe('R7EKUT');
    await expect(
      restarted.getAcceptedPerpsInviteCode({ walletId: 'hw-abc' }),
    ).resolves.toBe('OTHER');
    await expect(
      restarted.getAcceptedPerpsInviteCode({ walletId: 'hd-2' }),
    ).resolves.toBeUndefined();
  });

  it('keeps the other referral data', async () => {
    const entity = createEntity(createMemoryStorage(null));
    await entity.setWalletReferralCode({
      walletId: 'hd-1',
      referralCodeInfo: {
        walletId: 'hd-1',
        address: '0xabc',
        networkId: 'evm--1',
        pubkey: '',
        isBound: true,
      },
    });
    await entity.setCachedInviteCode('CACHED');

    await entity.setAcceptedPerpsInviteCode({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });

    await expect(
      entity.getWalletReferralCode({ walletId: 'hd-1' }),
    ).resolves.toMatchObject({ address: '0xabc', isBound: true });
    await expect(entity.getCachedInviteCode()).resolves.toBe('CACHED');
  });

  it('stores nothing without a wallet or a code', async () => {
    const entity = createEntity(createMemoryStorage(null));

    await entity.setAcceptedPerpsInviteCode({
      walletId: '',
      referralCode: 'R7EKUT',
    });
    await entity.setAcceptedPerpsInviteCode({
      walletId: 'hd-1',
      referralCode: '',
    });

    await expect(entity.getRawData()).resolves.toBeFalsy();
  });
});
