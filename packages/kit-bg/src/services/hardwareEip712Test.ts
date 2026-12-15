import { recoverTypedSignature_v4 as recoverTypedSignatureV4 } from 'eth-sig-util';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';

import localDb from '../dbs/local/localDb';
import { buildOneKeyEip712Hashes } from '../utils/onekeyEip712';

import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type {
  EthereumSignTypedDataMessage,
  EthereumSignTypedDataTypes,
} from '@onekeyfe/hd-core';
import type { TypedMessage } from 'eth-sig-util';

const TEST_PATH = "m/44'/60'/0'/0/0";
const TEST_CHAIN_ID = 1;
const DOMAIN_FIELDS = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
];

export type IHardwareEip712TestPreset =
  | 'oversized_string_v4'
  | 'oversized_bytes_v4'
  | 'normal_v4';

export interface IHardwareEip712TestParams {
  connectId: string;
  preset: IHardwareEip712TestPreset;
}

export interface IHardwareEip712TestResult {
  preset: IHardwareEip712TestPreset;
  deviceType: string;
  firmwareVersion: string;
  maxFieldBytes: number;
  domainHash: string;
  messageHash: string;
  expectedAddress: string;
  recoveredAddress: string;
  signatureVerified: boolean;
  durationMs: number;
}

function buildTestCase(preset: IHardwareEip712TestPreset): {
  maxFieldBytes: number;
  data: EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>;
} {
  if (preset === 'oversized_bytes_v4') {
    return {
      maxFieldBytes: 2048,
      data: {
        types: {
          EIP712Domain: DOMAIN_FIELDS,
          BlobEntry: [{ name: 'payload', type: 'bytes' }],
          BlobBatch: [{ name: 'entries', type: 'BlobEntry[]' }],
        },
        primaryType: 'BlobBatch',
        domain: {
          name: 'OneKey EIP-712 Dev Test',
          version: '1',
          chainId: TEST_CHAIN_ID,
        },
        message: { entries: [{ payload: `0x${'ab'.repeat(2048)}` }] },
      } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
    };
  }

  const terms =
    preset === 'oversized_string_v4'
      ? `OneKey Dev EIP-712 Test (OK-66706) 超过1536字节测试: ${'OneKey Pro oversized EIP-712 spot-terms payload. '.repeat(45)}`
      : 'OneKey Dev EIP-712 normal-length structured signing test.';

  return {
    maxFieldBytes: Buffer.byteLength(terms, 'utf8'),
    data: {
      types: {
        EIP712Domain: DOMAIN_FIELDS,
        SpotTerms: [
          { name: 'account', type: 'address' },
          { name: 'terms', type: 'string' },
          { name: 'nonce', type: 'uint256' },
        ],
      },
      primaryType: 'SpotTerms',
      domain: {
        name: 'OneKey EIP-712 Dev Test',
        version: '1',
        chainId: TEST_CHAIN_ID,
      },
      message: {
        account: '0x000000000000000000000000000000000000dEaD',
        terms,
        nonce: preset === 'oversized_string_v4' ? 66_706 : 1,
      },
    } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
  };
}

export async function testHardwareEip712(
  backgroundApi: IBackgroundApi,
  { connectId: selectedConnectId, preset }: IHardwareEip712TestParams,
): Promise<IHardwareEip712TestResult> {
  if (
    !selectedConnectId ||
    !['oversized_string_v4', 'oversized_bytes_v4', 'normal_v4'].includes(preset)
  ) {
    throw new OneKeyLocalError('Select a device and a valid EIP-712 preset.');
  }

  const { maxFieldBytes, data } = buildTestCase(preset);
  const { domainHash, messageHash } = buildOneKeyEip712Hashes(data, true);

  const hardware = backgroundApi.serviceHardware;
  const dbDevice = await localDb.getDeviceByQuery({
    connectId: selectedConnectId,
  });

  // Hold full result outside withHardwareProcessing so its completion log
  // only records non-sensitive metadata instead of wallet addresses.
  let diagnosticResult: IHardwareEip712TestResult | undefined;

  await backgroundApi.serviceHardwareUI.withHardwareProcessing(
    async (lease) => {
      const assertActive = () => {
        if (lease?.signal?.aborted) {
          throw new OneKeyLocalError('EIP-712 hardware test cancelled.');
        }
      };
      const connectId = await hardware.getCompatibleConnectId({
        connectId: selectedConnectId,
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });
      const sdk = await hardware.getSDKInstance({ connectId });
      assertActive();

      let sessionAcquired = false;
      try {
        const session = await convertDeviceResponse(() =>
          sdk.openWalletSession(connectId, {
            mode: 'standard',
            keepSession: true,
          }),
        );
        sessionAcquired = true;
        if (
          session.walletType !== 'standard' ||
          session.passphraseState ||
          !session.deviceId
        ) {
          throw new OneKeyLocalError('Use the standard wallet for this test.');
        }
        assertActive();

        const state = await convertDeviceResponse(() =>
          sdk.getDeviceState(connectId, { scope: 'runtime' }),
        );
        assertActive();

        const addressResp = await convertDeviceResponse(() =>
          sdk.evmGetAddress(connectId, session.deviceId, {
            path: TEST_PATH,
            showOnOneKey: false,
            chainId: TEST_CHAIN_ID,
            useEmptyPassphrase: true,
            keepSession: true,
          }),
        );
        assertActive();

        const startedAt = Date.now();
        const signResult = await convertDeviceResponse(() =>
          sdk.evmSignTypedData(connectId, session.deviceId, {
            path: TEST_PATH,
            metamaskV4Compat: true,
            data,
            domainHash,
            messageHash,
            chainId: TEST_CHAIN_ID,
            useEmptyPassphrase: true,
          }),
        );
        assertActive();

        const recoveredAddress = recoverTypedSignatureV4({
          data: data as unknown as TypedMessage<any>,
          sig: hexUtils.addHexPrefix(signResult.signature || ''),
        });
        const expectedAddress = addressResp.address;
        const signatureVerified =
          recoveredAddress.toLowerCase() === expectedAddress.toLowerCase() &&
          (!signResult.address ||
            recoveredAddress.toLowerCase() ===
              signResult.address.toLowerCase());
        const durationMs = Date.now() - startedAt;
        const deviceType = state.identity.deviceType ?? 'unknown';
        const firmwareVersion = state.versions.firmware ?? 'unknown';

        diagnosticResult = {
          preset,
          deviceType,
          firmwareVersion,
          maxFieldBytes,
          domainHash: `0x${domainHash}`,
          messageHash: `0x${messageHash}`,
          expectedAddress,
          recoveredAddress,
          signatureVerified,
          durationMs,
        };

        return {
          preset,
          deviceType,
          firmwareVersion,
          signatureVerified,
          durationMs,
        };
      } finally {
        if (sessionAcquired) {
          await hardware.cancel({
            connectId,
            oneKeyOperationLease: lease,
            immediate: true,
          });
        }
      }
    },
    {
      deviceParams: dbDevice ? { dbDevice } : undefined,
      debugMethodName: 'EIP-712 hardware dev test',
    },
  );

  if (!diagnosticResult) {
    throw new OneKeyLocalError('EIP-712 hardware test did not complete.');
  }
  return diagnosticResult;
}
