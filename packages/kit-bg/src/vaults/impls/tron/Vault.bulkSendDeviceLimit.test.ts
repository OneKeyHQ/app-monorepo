/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.bulkSendDeviceLimit.test.ts

OK-68314: a Pro 2 on Bluetooth could not sign a bulk send of 50 different
amounts ("Protocol V2 frame too large for transport: 3411 > 2048"). A USB
frame is larger, there the firmware's 2048 bytes of call data are the limit.
A Pro, Touch or Classic on Bluetooth signed it and could not send the answer
back. The batch size follows the link the device signs over.
*/
import { EDeviceType } from '@onekeyfe/hd-shared';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import VaultTron from './Vault';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const hwAccountId = "hw-wallet-1--m/44'/195'/0'/0/0";
const hdAccountId = "hd-1--m/44'/195'/0'/0/0";
const differentAmounts = { isNativeToken: false, isSameAmount: false };

function makeVault({
  accountId = hwAccountId,
  deviceType,
  vendor = EHardwareVendor.onekey,
  detectUSBDeviceAvailability = jest.fn().mockResolvedValue(false),
}: {
  accountId?: string;
  deviceType?: EDeviceType;
  vendor?: EHardwareVendor;
  detectUSBDeviceAvailability?: jest.Mock;
}) {
  const getAccountDeviceSafe = jest
    .fn()
    .mockResolvedValue(
      deviceType ? { deviceType, vendor, connectId: 'P2D00000000A' } : null,
    );
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    backgroundApi: {
      serviceAccount: { getAccountDeviceSafe },
      serviceHardware: { connectionManager: { detectUSBDeviceAvailability } },
    },
    getVaultSettings: jest
      .fn()
      .mockResolvedValue({ bulkSendMaxTransfersPerTx: 50 }),
  });
  return { vault, getAccountDeviceSafe, detectUSBDeviceAvailability };
}

function setPlatform({
  isNative,
  isSupportDesktopBle,
}: {
  isNative: boolean;
  isSupportDesktopBle: boolean;
}) {
  jest.replaceProperty(platformEnv, 'isNative', isNative);
  jest.replaceProperty(platformEnv, 'isSupportDesktopBle', isSupportDesktopBle);
}

describe('VaultTron bulk send device limit', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([[EDeviceType.Pro2], [EDeviceType.Neo]])(
    'splits for Bluetooth on mobile with %s',
    async (deviceType) => {
      setPlatform({ isNative: true, isSupportDesktopBle: false });
      const { vault, detectUSBDeviceAvailability } = makeVault({ deviceType });

      await expect(
        vault.getBulkSendMaxTransfersPerTx(differentAmounts),
      ).resolves.toBe(28);
      expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
    },
  );

  it('splits for the call data limit where a Pro 2 only connects over USB', async () => {
    // Extension, web app and Linux desktop
    setPlatform({ isNative: false, isSupportDesktopBle: false });
    const { vault, detectUSBDeviceAvailability } = makeVault({
      deviceType: EDeviceType.Pro2,
    });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(30);
    expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
  });

  it('follows the link a Pro 2 is found on where desktop has both', async () => {
    setPlatform({ isNative: false, isSupportDesktopBle: true });

    const plugged = makeVault({
      deviceType: EDeviceType.Pro2,
      detectUSBDeviceAvailability: jest.fn().mockResolvedValue(true),
    });
    await expect(
      plugged.vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(30);
    expect(plugged.detectUSBDeviceAvailability).toHaveBeenCalledWith(
      'P2D00000000A',
      'V2',
    );

    const unplugged = makeVault({ deviceType: EDeviceType.Pro2 });
    await expect(
      unplugged.vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(28);
  });

  it('splits for Bluetooth when the USB lookup fails', async () => {
    setPlatform({ isNative: false, isSupportDesktopBle: true });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { vault } = makeVault({
      deviceType: EDeviceType.Pro2,
      detectUSBDeviceAvailability: jest
        .fn()
        .mockRejectedValue(new Error('usb unavailable')),
    });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(28);
  });

  it.each([
    [EDeviceType.Pro, 43],
    [EDeviceType.Touch, 10],
    [EDeviceType.Classic, 10],
  ])('splits for Bluetooth on mobile with %s', async (deviceType, expected) => {
    setPlatform({ isNative: true, isSupportDesktopBle: false });
    const { vault, detectUSBDeviceAvailability } = makeVault({ deviceType });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(expected);
    expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
  });

  it.each([
    [EDeviceType.Pro, 50, 43],
    [EDeviceType.Touch, 50, 10],
    [EDeviceType.Classic, 30, 10],
  ])(
    'follows the link %s is found on where desktop has both',
    async (deviceType, onUsb, onBluetooth) => {
      setPlatform({ isNative: false, isSupportDesktopBle: true });

      const plugged = makeVault({
        deviceType,
        detectUSBDeviceAvailability: jest.fn().mockResolvedValue(true),
      });
      await expect(
        plugged.vault.getBulkSendMaxTransfersPerTx(differentAmounts),
      ).resolves.toBe(onUsb);
      expect(plugged.detectUSBDeviceAvailability).toHaveBeenCalledWith(
        'P2D00000000A',
        'V1',
      );

      const unplugged = makeVault({ deviceType });
      await expect(
        unplugged.vault.getBulkSendMaxTransfersPerTx(differentAmounts),
      ).resolves.toBe(onBluetooth);
    },
  );

  it('keeps the chain limit where a Pro only connects over USB', async () => {
    // Extension, web app and Linux desktop
    setPlatform({ isNative: false, isSupportDesktopBle: false });
    const { vault, detectUSBDeviceAvailability } = makeVault({
      deviceType: EDeviceType.Pro,
    });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(50);
    expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
  });

  it.each([
    [EDeviceType.Classic1s, 30],
    [EDeviceType.ClassicPure, 30],
    [EDeviceType.Mini, 13],
  ])(
    'does not look for USB with %s, whose limit is not the link',
    async (deviceType, expected) => {
      setPlatform({ isNative: false, isSupportDesktopBle: true });
      const { vault, detectUSBDeviceAvailability } = makeVault({ deviceType });

      await expect(
        vault.getBulkSendMaxTransfersPerTx(differentAmounts),
      ).resolves.toBe(expected);
      expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
    },
  );

  it('splits for what a Keystone signs', async () => {
    setPlatform({ isNative: false, isSupportDesktopBle: true });
    const { vault, detectUSBDeviceAvailability } = makeVault({
      deviceType: EDeviceType.Unknown,
      vendor: EHardwareVendor.keystone,
    });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(7);
    expect(detectUSBDeviceAvailability).not.toHaveBeenCalled();
  });

  it('keeps the chain limit for a software wallet', async () => {
    setPlatform({ isNative: true, isSupportDesktopBle: false });
    const { vault, getAccountDeviceSafe } = makeVault({
      accountId: hdAccountId,
    });

    await expect(
      vault.getBulkSendMaxTransfersPerTx(differentAmounts),
    ).resolves.toBe(50);
    expect(getAccountDeviceSafe).not.toHaveBeenCalled();
  });
});
