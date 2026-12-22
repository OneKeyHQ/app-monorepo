import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityReferralCode } from './SimpleDbEntityReferralCode';

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

const ADDRESS_1 = '0xAbCdEf0000000000000000000000000000000001';
const ADDRESS_2 = '0x0000000000000000000000000000000000000002';

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityReferralCode();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

describe('SimpleDbEntityReferralCode accepted Perps invite codes', () => {
  it('keeps each code for the address that bound it, across a restart', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);

    await entity.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });

    const restarted = createEntity(storage);
    await expect(
      restarted.getAcceptedPerpsInviteCode({ address: ADDRESS_1 }),
    ).resolves.toBe('R7EKUT');
    await expect(
      restarted.getAcceptedPerpsInviteCode({ address: ADDRESS_2 }),
    ).resolves.toBeUndefined();
  });

  it('matches the address in any letter case', async () => {
    const entity = createEntity(createMemoryStorage(null));

    await entity.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });

    await expect(
      entity.getAcceptedPerpsInviteCode({ address: ADDRESS_1.toLowerCase() }),
    ).resolves.toBe('R7EKUT');
    expect((await entity.getRawData())?.acceptedPerpsInviteCodes).toEqual({
      [ADDRESS_1.toLowerCase()]: 'R7EKUT',
    });
  });

  it('keeps the other referral data', async () => {
    const entity = createEntity(createMemoryStorage(null));
    await entity.setWalletReferralCode({
      walletId: 'hd-1',
      referralCodeInfo: {
        walletId: 'hd-1',
        address: ADDRESS_1,
        networkId: 'evm--1',
        pubkey: '',
        isBound: true,
      },
    });
    await entity.setCachedInviteCode('CACHED');

    await entity.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: 'R7EKUT',
    });

    await expect(
      entity.getWalletReferralCode({ walletId: 'hd-1' }),
    ).resolves.toMatchObject({ address: ADDRESS_1, isBound: true });
    await expect(entity.getCachedInviteCode()).resolves.toBe('CACHED');
  });

  it('stores nothing without an address or a code', async () => {
    const entity = createEntity(createMemoryStorage(null));

    await entity.setAcceptedPerpsInviteCode({
      address: '',
      referralCode: 'R7EKUT',
    });
    await entity.setAcceptedPerpsInviteCode({
      address: ADDRESS_1,
      referralCode: '',
    });

    await expect(entity.getRawData()).resolves.toBeFalsy();
    await expect(
      entity.getAcceptedPerpsInviteCode({ address: '' }),
    ).resolves.toBeUndefined();
  });
});
