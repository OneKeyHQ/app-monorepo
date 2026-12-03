/* eslint-disable @typescript-eslint/unbound-method -- Jest mock functions do not use this binding. */
import { requireOptionalNativeModule } from 'expo';
import {
  canUseBiometricAuthentication,
  deleteItemAsync,
  getItemAsync,
  setItemAsync,
} from 'expo-secure-store';

import storage from './index.native';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  canUseBiometricAuthentication: jest.fn(),
  deleteItemAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

describe('native authenticated secure storage adapter', () => {
  beforeEach(() => jest.resetAllMocks());

  it('checks SecureStore biometric eligibility without reading an item', async () => {
    jest.mocked(canUseBiometricAuthentication).mockReturnValue(false);
    expect(await storage.supportSecureStorageWithBiometrics?.()).toBe(false);
    expect(getItemAsync).not.toHaveBeenCalled();
    jest.mocked(canUseBiometricAuthentication).mockReturnValue(true);
    expect(await storage.supportSecureStorageWithBiometrics?.()).toBe(true);
  });

  it('uses the same isolated service for authenticated writes, reads and deletion', async () => {
    const keychainService = 'synthetic-backup-service';
    const authenticationPrompt = 'Verify backup password';
    await storage.setSecureItemWithBiometrics(
      'synthetic-key-ref',
      'synthetic-key',
      { keychainService, authenticationPrompt },
    );
    expect(setItemAsync).toHaveBeenCalledWith(
      'synthetic-key-ref',
      'synthetic-key',
      {
        keychainAccessible: 6,
        keychainService,
        requireAuthentication: true,
        authenticationPrompt,
      },
    );
    expect(getItemAsync).not.toHaveBeenCalled();
    await storage.getSecureItemWithBiometrics?.('synthetic-key-ref', {
      authenticationPrompt,
      keychainService,
    });
    expect(getItemAsync).toHaveBeenCalledWith('synthetic-key-ref', {
      authenticationPrompt,
      keychainAccessible: 6,
      keychainService,
      requireAuthentication: true,
    });
    await storage.removeSecureItem('synthetic-key-ref', { keychainService });
    expect(deleteItemAsync).toHaveBeenCalledWith('synthetic-key-ref', {
      keychainAccessible: 6,
      keychainService,
    });
  });

  it('propagates authentication failures without retrying or writing', async () => {
    jest.mocked(getItemAsync).mockRejectedValueOnce(new Error('cancelled'));
    await expect(
      storage.getSecureItemWithBiometrics?.('synthetic-ref'),
    ).rejects.toThrow('cancelled');
    expect(getItemAsync).toHaveBeenCalledTimes(1);
    expect(setItemAsync).not.toHaveBeenCalled();
  });

  it('checks Android ciphertext presence without reading its value and supports older builds', async () => {
    const hasStoredValueWithKeyAsync = jest.fn(async () => false);
    jest
      .mocked(requireOptionalNativeModule)
      .mockReturnValueOnce({ hasStoredValueWithKeyAsync })
      .mockReturnValueOnce({});
    await expect(storage.hasStoredSecureItem?.('synthetic-ref')).resolves.toBe(
      false,
    );
    expect(hasStoredValueWithKeyAsync).toHaveBeenCalledWith('synthetic-ref', {
      keychainAccessible: 6,
    });
    await expect(
      storage.hasStoredSecureItem?.('synthetic-ref'),
    ).resolves.toBeUndefined();
    expect(getItemAsync).not.toHaveBeenCalled();
  });

  it('removes Android items under a key prefix without reading them and supports older builds', async () => {
    const deleteStoredValuesWithKeyPrefixAsync = jest.fn(async () => undefined);
    jest
      .mocked(requireOptionalNativeModule)
      .mockReturnValueOnce({ deleteStoredValuesWithKeyPrefixAsync })
      .mockReturnValueOnce({})
      .mockReturnValueOnce(null);
    await expect(
      storage.removeStoredSecureItemsWithPrefix?.('synthetic-prefix.'),
    ).resolves.toBe(true);
    expect(deleteStoredValuesWithKeyPrefixAsync).toHaveBeenCalledWith(
      'synthetic-prefix.',
      { keychainAccessible: 6 },
    );
    // A native build without the method, and no native module at all.
    await expect(
      storage.removeStoredSecureItemsWithPrefix?.('synthetic-prefix.'),
    ).resolves.toBe(false);
    await expect(
      storage.removeStoredSecureItemsWithPrefix?.('synthetic-prefix.'),
    ).resolves.toBe(false);
    expect(getItemAsync).not.toHaveBeenCalled();
    expect(deleteItemAsync).not.toHaveBeenCalled();
  });

  it('fails the removal under a key prefix when the native store does', async () => {
    jest.mocked(requireOptionalNativeModule).mockReturnValueOnce({
      deleteStoredValuesWithKeyPrefixAsync: jest
        .fn()
        .mockRejectedValue(new Error('commit failed')),
    });
    await expect(
      storage.removeStoredSecureItemsWithPrefix?.('synthetic-prefix.'),
    ).rejects.toThrow('commit failed');
  });
});
