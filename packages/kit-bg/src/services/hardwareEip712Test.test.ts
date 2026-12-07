import {
  signTypedData,
  signTypedData_v4 as signTypedDataV4,
} from 'eth-sig-util';

import {
  buildHardwareEip712TestCase,
  computeEip712Hashes,
  testHardwareEip712,
} from './hardwareEip712Test';

import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type {
  EVMSignTypedDataParams,
  Success,
  Unsuccessful,
} from '@onekeyfe/hd-core';
import type { TypedMessage } from 'eth-sig-util';

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: { getDeviceByQuery: jest.fn(async () => undefined) },
}));
jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: {
    getDeviceTypeFromFeatures: async () => 'pro',
    getDeviceVersion: async () => ({ firmwareVersion: '4.10.0' }),
  },
}));
jest.mock('@onekeyhq/shared/src/errors', () => ({ OneKeyLocalError: Error }));
jest.mock('@onekeyhq/shared/src/errors/utils/deviceErrorUtils', () => ({
  convertDeviceResponse: async (
    operation: () => Promise<Success<unknown> | Unsuccessful>,
  ) => {
    const { OneKeyLocalError } = jest.requireMock<
      typeof import('@onekeyhq/shared/src/errors')
    >('@onekeyhq/shared/src/errors');
    const result = await operation();
    if (!result.success) throw new OneKeyLocalError(result.payload.error);
    return result.payload;
  },
}));

// Deterministic test-only private key (Hardhat/Anvil account #0, never used in production).
const TEST_PRIVATE_KEY = Buffer.from(
  'ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  'hex',
);
const TEST_ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

function setup() {
  const abort = new AbortController();
  const evmSignTypedData = jest.fn<
    Promise<Success<{ address: string; signature: string }> | Unsuccessful>,
    [string, string, EVMSignTypedDataParams]
  >(async (_connectId, _deviceId, params) => {
    const signer = params.metamaskV4Compat ? signTypedDataV4 : signTypedData;
    const signature = signer(TEST_PRIVATE_KEY, {
      data: params.data as unknown as TypedMessage<any>,
    });
    return {
      success: true,
      payload: {
        address: TEST_ADDRESS,
        signature,
      },
    };
  });
  const sdk = {
    openWalletSession: jest.fn(async () => ({
      success: true,
      payload: { deviceId: 'pro-device', walletType: 'standard' },
    })),
    evmGetAddress: jest.fn(async () => ({
      success: true,
      payload: { address: TEST_ADDRESS, path: "m/44'/60'/0'/0/0" },
    })),
    evmSignTypedData,
  };
  const hardware = {
    getCompatibleConnectId: jest.fn(async () => 'compatible-pro'),
    getFeaturesWithoutCache: jest.fn(async () => ({
      major_version: 4,
      minor_version: 10,
      patch_version: 0,
    })),
    getSDKInstance: jest.fn(async () => sdk),
    cancel: jest.fn(async () => undefined),
  };
  const lease = { signal: abort.signal };
  const api = {
    serviceHardware: hardware,
    serviceHardwareUI: {
      withHardwareProcessing: async <T>(
        operation: (l: { signal: AbortSignal }) => Promise<T>,
      ) => operation(lease),
    },
  } as unknown as IBackgroundApi;

  return { api, evmSignTypedData, sdk, hardware, abort, lease };
}

test('oversized presets exceed Pro 1536-byte dynamic field limit and normal preset stays under', () => {
  expect(
    buildHardwareEip712TestCase('pro_oversized_string_v4').maxFieldBytes,
  ).toBeGreaterThan(1536);
  expect(
    buildHardwareEip712TestCase('pro_oversized_bytes_v4').maxFieldBytes,
  ).toBeGreaterThan(1536);
  expect(
    buildHardwareEip712TestCase('pro_oversized_string_v3').maxFieldBytes,
  ).toBeGreaterThan(1536);
  expect(
    buildHardwareEip712TestCase('domain_only_oversized_v4').maxFieldBytes,
  ).toBeGreaterThan(1536);
  expect(buildHardwareEip712TestCase('normal_v4').maxFieldBytes).toBeLessThan(
    1536,
  );
});

test.each([
  'pro_oversized_string_v4',
  'pro_oversized_bytes_v4',
  'normal_v4',
  'pro_oversized_string_v3',
  'domain_only_oversized_v4',
] as const)('signs and verifies ecrecover for preset %s', async (preset) => {
  const { api, evmSignTypedData, hardware, lease } = setup();
  const result = await testHardwareEip712(api, {
    connectId: 'selected-pro',
    preset,
  });

  expect(result.signatureVerified).toBe(true);
  expect(result.recoveredAddress.toLowerCase()).toBe(
    TEST_ADDRESS.toLowerCase(),
  );
  expect(result.deviceType).toBe('pro');
  expect(result.firmwareVersion).toBe('4.10.0');

  const [, , sdkParams] = evmSignTypedData.mock.calls[0];
  const testCase = buildHardwareEip712TestCase(preset);
  const hashes = computeEip712Hashes(testCase.data, testCase.metamaskV4Compat);
  expect(sdkParams.domainHash).toBe(hashes.domainHash);
  if (preset === 'domain_only_oversized_v4') {
    expect(sdkParams.messageHash).toBeUndefined();
    expect(result.messageHash).toBeUndefined();
  } else {
    expect(sdkParams.messageHash).toBe(hashes.messageHash);
    expect(result.messageHash).toBe(`0x${hashes.messageHash}`);
  }
  expect(hardware.cancel).toHaveBeenCalledWith({
    connectId: 'compatible-pro',
    oneKeyOperationLease: lease,
    immediate: true,
  });
});

test('omits domainHash and messageHash when omitHashes is enabled', async () => {
  const { api, evmSignTypedData } = setup();
  await testHardwareEip712(api, {
    connectId: 'selected-pro',
    preset: 'pro_oversized_string_v4',
    omitHashes: true,
  });

  const [, , sdkParams] = evmSignTypedData.mock.calls[0];
  expect(sdkParams.domainHash).toBeUndefined();
  expect(sdkParams.messageHash).toBeUndefined();
});

test('rejects invalid input before touching hardware', async () => {
  const { api, hardware } = setup();
  await expect(
    testHardwareEip712(api, {
      connectId: '',
      preset: 'pro_oversized_string_v4',
    }),
  ).rejects.toThrow('Select a device and a valid EIP-712 preset.');
  expect(hardware.getCompatibleConnectId).not.toHaveBeenCalled();
});
