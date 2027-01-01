import { verifyTronTx } from '@onekeyhq/core/src/chains/tron/verifiedTx';
import type { IVerifiedTronTx } from '@onekeyhq/core/src/chains/tron/verifiedTx';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type {
  ICoreApiGetAddressItem,
  ISignedMessagePro,
  ISignedTxPro,
} from '@onekeyhq/core/src/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ThirdPartyMethodNotSupported } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { convertThirdPartyDeviceError } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import { EMessageTypesTron } from '@onekeyhq/shared/types/message';

import { KeyringHardwareBase } from '../../base/KeyringHardwareBase';
import {
  callLedgerWithFingerprint,
  ledgerCommonCallParamsForCreateScene,
} from '../../base/ledgerFingerprintUtils';

import type { IDBAccount } from '../../../dbs/local/types';
import type {
  IBuildHwAllNetworkPrepareAccountsParams,
  IHwSdkNetwork,
  IPrepareHardwareAccountsParams,
  ISignMessageParams,
  ISignTransactionParams,
} from '../../types';
import type { AllNetworkAddressParams } from '@onekeyfe/hd-core';

export class KeyringHardwareLedger extends KeyringHardwareBase {
  override coreApi = coreChainApi.tron.hd;

  override hwSdkNetwork: IHwSdkNetwork = 'tron';

  override async prepareAccounts(
    params: IPrepareHardwareAccountsParams,
  ): Promise<IDBAccount[]> {
    return this.basePrepareHdNormalAccounts(params, {
      buildAddressesInfo: async ({ usedIndexes }) => {
        const { dbDevice } = params.deviceParams;
        const { template } = params.deriveInfo;

        const buildPath = ({ index }: { index: number }) =>
          accountUtils.buildPathFromTemplate({
            template,
            index,
          });
        const allNetworkAccounts = await this.getAllNetworkPrepareAccounts({
          params,
          usedIndexes,
          buildPath,
          buildResultAccount: ({ account }) => ({
            address: account.payload?.address || '',
            path: account.path,
            publicKey: '',
            __hwExtraInfo__: {
              rootFingerprint: account.payload?.rootFingerprint,
            },
          }),
          hwSdkNetwork: this.hwSdkNetwork,
        });
        if (allNetworkAccounts) {
          return allNetworkAccounts.payload;
        }

        const adapter =
          await this.backgroundApi.serviceThirdPartyHardware.getAdapterForVendor(
            EHardwareVendor.ledger,
          );
        if (!adapter) {
          throw new OneKeyLocalError('Ledger adapter not available');
        }

        const ret: ICoreApiGetAddressItem[] = [];
        for (const index of usedIndexes) {
          const path = buildPath({ index });

          const result = await callLedgerWithFingerprint(
            this.backgroundApi,
            dbDevice,
            'tron',
            (deviceId, connectId, context) =>
              adapter.hw.tronGetAddress(connectId, deviceId, {
                ...context,
                path,
                showOnDevice: params.isVerifyAddressAction ?? false,
                ...ledgerCommonCallParamsForCreateScene(params),
              }),
            {
              operationId: params.deviceParams.deviceCommonParams?.operationId,
              allowFingerprintBootstrap:
                params.deviceParams.deviceCommonParams
                  ?.allowDeviceIdentityBootstrap === true,
            },
          );

          if (!result.success) {
            throw convertThirdPartyDeviceError(result.payload, {
              vendor: 'Ledger',
              chain: 'Tron',
            });
          }

          const address = result.payload.address;
          if (address) {
            const { normalizedAddress } =
              await this.vault.validateAddress(address);
            ret.push({
              address: normalizedAddress || address,
              path,
              publicKey: '',
              __hwExtraInfo__: {
                rootFingerprint: 0,
              },
            });
          }
        }
        return ret;
      },
    });
  }

  override async signTransaction({
    unsignedTx,
    deviceParams,
  }: ISignTransactionParams): Promise<ISignedTxPro> {
    return this._signVerifiedTx({
      encodedTx: verifyTronTx(unsignedTx.encodedTx),
      deviceParams,
    });
  }

  private async _signVerifiedTx({
    encodedTx,
    deviceParams,
  }: {
    encodedTx: IVerifiedTronTx;
    deviceParams: ISignTransactionParams['deviceParams'];
  }): Promise<ISignedTxPro> {
    const checkedDeviceParams = checkIsDefined(deviceParams);
    const { dbDevice } = checkedDeviceParams;

    const adapter =
      await this.backgroundApi.serviceThirdPartyHardware.getAdapterForVendor(
        EHardwareVendor.ledger,
      );
    if (!adapter) {
      throw new OneKeyLocalError('Ledger adapter not available');
    }

    const path = await this.vault.getAccountPath();

    // Ledger TRON App signs the raw protobuf-encoded transaction directly
    const rawTxHex = encodedTx.raw_data_hex;
    if (!rawTxHex) {
      throw new OneKeyLocalError(
        'Missing raw_data_hex in TRON encoded transaction',
      );
    }

    const result = await callLedgerWithFingerprint(
      this.backgroundApi,
      dbDevice,
      'tron',
      (deviceId, connectId, context) =>
        adapter.hw.tronSignTransaction(connectId, deviceId, {
          ...context,
          path,
          rawTxHex,
        }),
      {
        operationId: checkedDeviceParams.deviceCommonParams?.operationId,
        allowFingerprintBootstrap: false,
      },
    );

    if (!result.success) {
      throw convertThirdPartyDeviceError(result.payload, {
        vendor: 'Ledger',
        chain: 'Tron',
      });
    }

    // Ledger returns 65-byte signature hex
    const signature = result.payload.signature;

    return {
      txid: encodedTx.txID,
      encodedTx,
      rawTx: JSON.stringify({
        ...encodedTx,
        signature: [signature],
      }),
    };
  }

  override async signMessage(
    params: ISignMessageParams,
  ): Promise<ISignedMessagePro> {
    const { messages, deviceParams } = params;
    // Pre-check the whole batch: a mixed batch must not put the first message
    // on the device before rejecting a later unsupported one.
    if (
      messages.some(
        (message) => message.type !== EMessageTypesTron.SIGN_MESSAGE_V2,
      )
    ) {
      throw new ThirdPartyMethodNotSupported();
    }
    const checkedDeviceParams = checkIsDefined(deviceParams);
    const { dbDevice } = checkedDeviceParams;
    const account = await this.vault.getAccount();

    const adapter =
      await this.backgroundApi.serviceThirdPartyHardware.getAdapterForVendor(
        EHardwareVendor.ledger,
      );
    if (!adapter) {
      throw new OneKeyLocalError('Ledger adapter not available');
    }

    const signatures: ISignedMessagePro = [];
    for (const message of messages) {
      const result =
        // eslint-disable-next-line no-await-in-loop
        await callLedgerWithFingerprint(
          this.backgroundApi,
          dbDevice,
          'tron',
          (deviceId, connectId, context) =>
            adapter.hw.tronSignMessage(connectId, deviceId, {
              ...context,
              path: account.path,
              messageHex: message.message,
              messageType: 'V2',
            }),
          {
            operationId: checkedDeviceParams.deviceCommonParams?.operationId,
            allowFingerprintBootstrap: false,
          },
        );

      if (!result.success) {
        throw convertThirdPartyDeviceError(result.payload, {
          vendor: 'Ledger',
          chain: 'Tron',
        });
      }

      signatures.push(hexUtils.addHexPrefix(result.payload.signature));
    }
    return signatures;
  }

  override async buildHwAllNetworkPrepareAccountsParams(
    params: IBuildHwAllNetworkPrepareAccountsParams,
  ): Promise<AllNetworkAddressParams | undefined> {
    return {
      network: this.hwSdkNetwork,
      path: params.path,
      showOnOneKey: false,
    };
  }
}
