import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/src/consts/perp';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';
import type { ISimpleDbPerpData } from './SimpleDbEntityPerp';

let mockStores: IPerpSplitStores | undefined;

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStoresAfterClear: () => Promise.resolve(),
}));

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

const savedPerpData: ISimpleDbPerpData = {
  hyperliquidOrderBookTickOptions: {
    BTC: { value: '10' } as never,
  },
  abstractionModeUsers: { '0xabc': 'unifiedAccount' },
  referralBannerSnoozedUntil: { '0xabc': 1_900_000_000_000 },
  hyperliquidCustomSettings: { skipOrderConfirm: true },
  tradingUniverses: [[{ name: 'BTC' } as never]],
};

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityPerp();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

async function createEntityWithSavedData(data: ISimpleDbPerpData) {
  const storage = createMemoryStorage(null);
  const entity = createEntity(storage);
  await entity.setPerpData((prev) => ({ ...prev, ...data }));
  return { entity, storage };
}

// What the iOS and Android bridge does to the arguments of a call from the
// UI runtime to the background runtime.
function passThroughNativeBridge<T extends unknown[]>(args: T): T {
  return JSON.parse(JSON.stringify(args)) as T;
}

describe.each([
  ['split storage', () => createFakePerpSplitStores().stores],
  ['single record', () => undefined],
])(
  'SimpleDbEntityPerp accepted invite codes with %s',
  (_name, createStores) => {
    beforeEach(() => {
      mockStores = createStores();
    });

    afterEach(() => {
      mockStores = undefined;
    });

    it('saves the code for the wallet from a native bridge call and keeps the other Perps data', async () => {
      const { entity, storage } =
        await createEntityWithSavedData(savedPerpData);

      await entity.setAcceptedInviteReferralCode(
        ...passThroughNativeBridge([
          { walletId: 'hd-1', referralCode: 'R7EKUT' },
        ] as const),
      );

      const expected = {
        ...savedPerpData,
        acceptedInviteReferralCodes: { 'hd-1': 'R7EKUT' },
      };
      expect(await entity.getPerpData()).toMatchObject(expected);
      // A new runtime reads the same data back from storage.
      expect(await createEntity(storage).getPerpData()).toMatchObject(expected);
    });

    it("binds the wallet's accepted code, then the server code, then the OneKey default", async () => {
      const { entity } = await createEntityWithSavedData({
        ...savedPerpData,
        referralCode: 'SERVER',
      });
      await entity.setAcceptedInviteReferralCode({
        walletId: 'hd-1',
        referralCode: 'R7EKUT',
      });

      expect(await entity.getReferralCodeToBind({ walletId: 'hd-1' })).toBe(
        'R7EKUT',
      );
      // Another wallet, or an account without one, never gets the invite.
      expect(await entity.getReferralCodeToBind({ walletId: 'hd-2' })).toBe(
        'SERVER',
      );
      expect(await entity.getReferralCodeToBind({ walletId: undefined })).toBe(
        'SERVER',
      );

      const { entity: withoutServerCode } =
        await createEntityWithSavedData(savedPerpData);
      expect(
        await withoutServerCode.getReferralCodeToBind({ walletId: 'hd-2' }),
      ).toBe(HYPERLIQUID_REFERRAL_CODE);
    });

    it('keeps the accepted code when the server config writes its own code', async () => {
      const { entity, storage } =
        await createEntityWithSavedData(savedPerpData);
      await entity.setAcceptedInviteReferralCode({
        walletId: 'hd-1',
        referralCode: 'R7EKUT',
      });

      // What updatePerpConfig does with a non-empty server code.
      await entity.setPerpData((prev) => ({ ...prev, referralCode: 'SERVER' }));

      const reread = createEntity(storage);
      expect(await reread.getReferralCodeToBind({ walletId: 'hd-1' })).toBe(
        'R7EKUT',
      );
      expect(await reread.getReferralCodeToBind({ walletId: 'hd-2' })).toBe(
        'SERVER',
      );
    });

    it('does not write when the wallet already accepted the same code', async () => {
      const { entity, storage } = await createEntityWithSavedData({
        ...savedPerpData,
        acceptedInviteReferralCodes: { 'hd-1': 'R7EKUT' },
      });
      const writes = storage.setItem.mock.calls.length;

      await entity.setAcceptedInviteReferralCode({
        walletId: 'hd-1',
        referralCode: 'R7EKUT',
      });

      expect(storage.setItem.mock.calls.length).toBe(writes);
    });
  },
);
