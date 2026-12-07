import {
  TypedDataUtils,
  recoverTypedSignature,
  recoverTypedSignature_v4 as recoverTypedSignatureV4,
} from 'eth-sig-util';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';

import localDb from '../dbs/local/localDb';

import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type {
  EthereumSignTypedDataMessage,
  EthereumSignTypedDataTypes,
} from '@onekeyfe/hd-core';
import type { TypedMessage } from 'eth-sig-util';

const TEST_PATH = "m/44'/60'/0'/0/0";
const TEST_CHAIN_ID = 1;

export type IHardwareEip712TestPreset =
  | 'pro_oversized_string_v4'
  | 'pro_oversized_bytes_v4'
  | 'normal_v4'
  | 'pro_oversized_string_v3'
  | 'domain_only_oversized_v4';

export interface IHardwareEip712TestParams {
  connectId: string;
  preset: IHardwareEip712TestPreset;
  omitHashes?: boolean;
}

const VALID_PRESETS = new Set<IHardwareEip712TestPreset>([
  'pro_oversized_string_v4',
  'pro_oversized_bytes_v4',
  'normal_v4',
  'pro_oversized_string_v3',
  'domain_only_oversized_v4',
]);

function buildOversizedSpotTermsText(): string {
  const header =
    'OneKey Dev EIP-712 Test (OK-66706) — Extended Spot Terms verification payload (超过1536字节测试). ';
  const chunk =
    'By signing this typed message you verify that OneKey Pro routes dynamic values over 1536 bytes to typed-hash signing and produces a recoverable signature. ';
  let text = header;
  while (Buffer.byteLength(text, 'utf8') <= 2048) {
    text += chunk;
  }
  return text;
}

export function buildHardwareEip712TestCase(
  preset: IHardwareEip712TestPreset,
): {
  metamaskV4Compat: boolean;
  maxFieldBytes: number;
  data: EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>;
} {
  switch (preset) {
    case 'pro_oversized_string_v4':
    case 'pro_oversized_string_v3': {
      const terms = buildOversizedSpotTermsText();
      return {
        metamaskV4Compat: preset === 'pro_oversized_string_v4',
        maxFieldBytes: Buffer.byteLength(terms, 'utf8'),
        data: {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
            ],
            SpotTerms: [
              { name: 'account', type: 'address' },
              { name: 'terms', type: 'string' },
              { name: 'nonce', type: 'uint256' },
            ],
          },
          primaryType: 'SpotTerms',
          domain: {
            name: 'Extended Spot Terms Dev Test',
            version: '1',
            chainId: TEST_CHAIN_ID,
          },
          message: {
            account: '0x000000000000000000000000000000000000dEaD',
            terms,
            nonce: 66_706,
          },
        } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
      };
    }

    case 'pro_oversized_bytes_v4': {
      const byteLength = 2048;
      const payloadHex = `0x${'ab'.repeat(byteLength)}`;
      return {
        metamaskV4Compat: true,
        maxFieldBytes: byteLength,
        data: {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
            ],
            BlobEntry: [{ name: 'payload', type: 'bytes' }],
            BlobBatch: [{ name: 'entries', type: 'BlobEntry[]' }],
          },
          primaryType: 'BlobBatch',
          domain: {
            name: 'OneKey EIP-712 Bytes Dev Test',
            version: '1',
            chainId: TEST_CHAIN_ID,
          },
          message: {
            entries: [{ payload: payloadHex }],
          },
        } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
      };
    }

    case 'normal_v4': {
      const terms = 'OneKey Dev EIP-712 normal-length structured signing test.';
      return {
        metamaskV4Compat: true,
        maxFieldBytes: Buffer.byteLength(terms, 'utf8'),
        data: {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
            ],
            SpotTerms: [
              { name: 'account', type: 'address' },
              { name: 'terms', type: 'string' },
              { name: 'nonce', type: 'uint256' },
            ],
          },
          primaryType: 'SpotTerms',
          domain: {
            name: 'OneKey EIP-712 Normal Test',
            version: '1',
            chainId: TEST_CHAIN_ID,
          },
          message: {
            account: '0x000000000000000000000000000000000000dEaD',
            terms,
            nonce: 1,
          },
        } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
      };
    }

    case 'domain_only_oversized_v4': {
      const domainName = buildOversizedSpotTermsText();
      return {
        metamaskV4Compat: true,
        maxFieldBytes: Buffer.byteLength(domainName, 'utf8'),
        data: {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
            ],
          },
          primaryType: 'EIP712Domain',
          domain: {
            name: domainName,
            version: '1',
            chainId: TEST_CHAIN_ID,
          },
          message: {},
        } as EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
      };
    }

    default:
      throw new OneKeyLocalError('Unsupported EIP-712 test preset.');
  }
}

export function computeEip712Hashes(
  data: EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
  useV4: boolean,
): { domainHash: string; messageHash?: string } {
  const sanitized = TypedDataUtils.sanitizeData(
    data as unknown as TypedMessage<any>,
  );
  const domainHash = TypedDataUtils.hashStruct(
    'EIP712Domain',
    sanitized.domain,
    sanitized.types,
    useV4,
  ).toString('hex');
  if (sanitized.primaryType === 'EIP712Domain') {
    return { domainHash };
  }
  const messageHash = TypedDataUtils.hashStruct(
    sanitized.primaryType as string,
    sanitized.message,
    sanitized.types,
    useV4,
  ).toString('hex');
  return { domainHash, messageHash };
}

export function recoverEip712SignerAddress(
  data: EthereumSignTypedDataMessage<EthereumSignTypedDataTypes>,
  signature: string,
  useV4: boolean,
): string {
  const sig = hexUtils.addHexPrefix(signature);
  const recover = useV4 ? recoverTypedSignatureV4 : recoverTypedSignature;
  return recover({
    data: data as unknown as TypedMessage<any>,
    sig,
  });
}

export async function testHardwareEip712(
  backgroundApi: IBackgroundApi,
  {
    connectId: selectedConnectId,
    preset,
    omitHashes = false,
  }: IHardwareEip712TestParams,
) {
  if (!selectedConnectId || !VALID_PRESETS.has(preset)) {
    throw new OneKeyLocalError('Select a device and a valid EIP-712 preset.');
  }
  const { metamaskV4Compat, maxFieldBytes, data } =
    buildHardwareEip712TestCase(preset);
  const { domainHash, messageHash } = computeEip712Hashes(
    data,
    metamaskV4Compat,
  );

  const hardware = backgroundApi.serviceHardware;
  const dbDevice = await localDb.getDeviceByQuery({
    connectId: selectedConnectId,
  });

  return backgroundApi.serviceHardwareUI.withHardwareProcessing(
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
      const features = await hardware.getFeaturesWithoutCache({ connectId });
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
            metamaskV4Compat,
            data,
            ...(omitHashes
              ? {}
              : {
                  domainHash,
                  ...(messageHash ? { messageHash } : {}),
                }),
            chainId: TEST_CHAIN_ID,
            useEmptyPassphrase: true,
          }),
        );
        assertActive();
        const durationMs = Date.now() - startedAt;

        const signature = hexUtils.addHexPrefix(signResult.signature || '');
        const recoveredAddress = recoverEip712SignerAddress(
          data,
          signature,
          metamaskV4Compat,
        );
        const expectedAddress = addressResp.address;
        const signedAddress = signResult.address;
        const signatureVerified =
          recoveredAddress.toLowerCase() === expectedAddress.toLowerCase() &&
          (!signedAddress ||
            recoveredAddress.toLowerCase() === signedAddress.toLowerCase());

        const { firmwareVersion } = await deviceUtils.getDeviceVersion({
          device: undefined,
          features,
        });

        return {
          preset,
          deviceType: await deviceUtils.getDeviceTypeFromFeatures({ features }),
          firmwareVersion,
          path: TEST_PATH,
          metamaskV4Compat,
          omitHashes,
          maxFieldBytes,
          domainHash: `0x${domainHash}`,
          messageHash: messageHash ? `0x${messageHash}` : undefined,
          expectedAddress,
          signedAddress,
          recoveredAddress,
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
}

export type IHardwareEip712TestResult = Awaited<
  ReturnType<typeof testHardwareEip712>
>;
