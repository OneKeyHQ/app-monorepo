/* eslint-disable @typescript-eslint/no-unused-vars */

import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { EDeviceType } from '@onekeyfe/hd-shared';

import {
  buildHardwareEvmTransaction,
  buildSignedTxFromSignatureEvm,
} from '@onekeyhq/core/src/chains/evm/sdkEvm';
import {
  decodePQERC20TransferData,
  isPQDemoChainId,
  isPQDemoEligiblePath,
} from '@onekeyhq/core/src/chains/evm/sdkEvm/pqDemo';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type {
  ICoreApiGetAddressItem,
  ISignedMessagePro,
  ISignedTxPro,
  IUnsignedMessage,
  IUnsignedMessageEth,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import {
  PQ_DEMO_CHAIN_ID,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';
import { NotImplemented, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  convertDeviceError,
  convertDeviceResponse,
} from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import { CoreSDKLoader } from '@onekeyhq/shared/src/hardware/instance';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import type { IDeviceSharedCallParams } from '@onekeyhq/shared/types/device';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { getPersistedPqDemoSettings } from '../../../services/ServiceHardware/pqDemoSettingsStore';
import { executeEvmPQDualSignTransaction } from '../../../services/ServiceHardware/pqDevnetManager';
import { buildOneKeyEip712Hashes } from '../../../utils/onekeyEip712';
import { KeyringHardwareBase } from '../../base/KeyringHardwareBase';

import type { IDBAccount } from '../../../dbs/local/types';
import type {
  IBuildHwAllNetworkPrepareAccountsParams,
  IHwSdkNetwork,
  IPrepareHardwareAccountsParams,
  ISignMessageParams,
  ISignTransactionParams,
} from '../../types';
import type { AllNetworkAddressParams, CoreApi } from '@onekeyfe/hd-core';

async function hardwareEvmSignTransaction({
  sdk,
  path,
  chainId,
  unsignedTx,
  deviceParams,
}: {
  sdk: CoreApi;
  path: string;
  chainId: number;
  unsignedTx: IUnsignedTxPro;
  deviceParams: IDeviceSharedCallParams;
}): Promise<ISignedTxPro> {
  const { dbDevice, deviceCommonParams } = checkIsDefined(deviceParams);
  const { connectId = '', deviceId } = dbDevice;

  const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm;

  const { hwTransaction, unsignedTx: tx } = buildHardwareEvmTransaction({
    ...encodedTx,
    chainId,
  });

  const result = await convertDeviceResponse(async () =>
    sdk.evmSignTransaction(connectId, deviceId, {
      path,
      transaction: hwTransaction,
      ...deviceCommonParams,
    }),
  );

  const { rawTx, txid } = buildSignedTxFromSignatureEvm({
    tx,
    signature: result,
  });
  return { rawTx, txid, encodedTx };
}

export class KeyringHardware extends KeyringHardwareBase {
  override coreApi = coreChainApi.evm.hd;

  async signTransaction(params: ISignTransactionParams): Promise<ISignedTxPro> {
    const sdk = await this.getHardwareSDKInstance({
      connectId: params.deviceParams?.dbDevice?.connectId || '',
    });
    const path = await this.vault.getAccountPath();
    const chainId = await this.getNetworkChainId();
    const numericChainId = Number(chainId);
    const { unsignedTx } = params;
    const pqEncodedTx = unsignedTx.encodedTx as IEncodedTxEvm;
    const pqDemoSettings = await getPersistedPqDemoSettings();
    const decodedTransfer = decodePQERC20TransferData(pqEncodedTx?.data);
    const chainDeployment =
      pqDemoSettings?.deploymentsByChainId?.[String(numericChainId)];
    const configuredAccount =
      chainDeployment?.accountAddress ||
      (numericChainId === PQ_DEMO_CHAIN_ID
        ? pqDemoSettings?.accountAddress
        : '');
    const configuredRelayer = chainDeployment?.relayerAddress || '';
    const isEmptyData = !pqEncodedTx?.data || pqEncodedTx.data === '0x';
    const nativeRecipient =
      isEmptyData && pqEncodedTx?.to ? pqEncodedTx.to.toLowerCase() : '';
    const isFundingConfiguredAccount = Boolean(
      (decodedTransfer &&
        configuredAccount &&
        decodedTransfer.recipient.toLowerCase() ===
          configuredAccount.toLowerCase()) ||
      (nativeRecipient &&
        ((configuredAccount &&
          nativeRecipient === configuredAccount.toLowerCase()) ||
          (configuredRelayer &&
            nativeRecipient === configuredRelayer.toLowerCase()))),
    );
    const presetDeployment = getPqDemoPresetDeployment(numericChainId);
    const hasConfiguredLivePqTarget = Boolean(
      chainDeployment?.accountAddress ||
      chainDeployment?.tokenAddress ||
      pqDemoSettings?.deployerPrivateKey ||
      pqDemoSettings?.externalDeployerUrl ||
      presetDeployment?.externalDeployerUrl,
    );
    const protocolMode = pqDemoSettings?.protocolMode ?? 'pq_digest';
    const isEmptyDevnetTx = numericChainId === PQ_DEMO_CHAIN_ID && isEmptyData;
    const isOptInNativeEthTx = Boolean(
      pqDemoSettings?.routeNativeEthSends &&
      protocolMode === 'pq_digest' &&
      isEmptyData &&
      pqEncodedTx?.to &&
      hasConfiguredLivePqTarget,
    );
    const shouldRouteToPQ = Boolean(
      pqDemoSettings?.enabled &&
      isPQDemoChainId(chainId) &&
      isPQDemoEligiblePath(path) &&
      !isFundingConfiguredAccount &&
      (isEmptyDevnetTx ||
        isOptInNativeEthTx ||
        (decodedTransfer &&
          (numericChainId === PQ_DEMO_CHAIN_ID || hasConfiguredLivePqTarget))),
    );
    if (shouldRouteToPQ) {
      const { dbDevice, deviceCommonParams } = checkIsDefined(
        params.deviceParams,
      );
      if (dbDevice.deviceType && dbDevice.deviceType !== EDeviceType.Pro2) {
        throw new OneKeyLocalError(
          'PQ dual-sign demo is only supported on OneKey Pro 2 (Protocol V2 USB)',
        );
      }
      const { connectId = '', deviceId } = dbDevice;
      const expectedOwnerAddress = await this.vault.getAccountAddress();
      const customRpc = await this.backgroundApi?.serviceCustomRpc
        ?.getCustomRpcForNetwork?.(this.networkId)
        .catch(() => undefined);
      const isNativeTransfer = Boolean(isOptInNativeEthTx && !decodedTransfer);
      return executeEvmPQDualSignTransaction({
        sdk,
        connectId,
        deviceId,
        expectedOwnerAddress,
        accountPath: path,
        chainId: numericChainId,
        customRpcUrl:
          customRpc?.enabled && customRpc.rpc ? customRpc.rpc : undefined,
        tokenAddress: decodedTransfer ? pqEncodedTx.to : undefined,
        isNativeTransfer,
        recipientAddress:
          decodedTransfer?.recipient ??
          (isNativeTransfer ? pqEncodedTx.to : undefined),
        amount:
          decodedTransfer?.amount ??
          (isNativeTransfer ? pqEncodedTx.value || '0' : undefined),
        encodedTx: pqEncodedTx,
        settings: pqDemoSettings,
        deviceCommonParams,
      });
    }
    if (unsignedTx.revokeDelegation) {
      const { dbDevice, deviceCommonParams } = checkIsDefined(
        params.deviceParams,
      );
      const { connectId = '', deviceId } = dbDevice;
      const encodedTx = unsignedTx.encodedTx as IEncodedTxEvm;
      const { getHDPath } = await CoreSDKLoader();
      const { buildHardwareRevocation, finishHardwareRevocation } =
        await import('@onekeyhq/core/src/chains/evm/sdkEvm/revokeDelegation');
      const revocation = await buildHardwareRevocation(
        encodedTx,
        await this.vault.getAccountAddress(),
        chainId,
        getHDPath(path),
      );
      const result = await convertDeviceResponse(async () =>
        sdk.evmSignTransaction(connectId, deviceId, {
          path,
          transaction: revocation.hwTransaction,
          ...deviceCommonParams,
        }),
      );
      return finishHardwareRevocation(encodedTx, revocation, result);
    }
    return hardwareEvmSignTransaction({
      sdk,
      path,
      chainId: Number(chainId),
      unsignedTx,
      deviceParams: checkIsDefined(params.deviceParams),
    });
  }

  override signMessage(params: ISignMessageParams): Promise<ISignedMessagePro> {
    const { messages, deviceParams } = params;
    checkIsDefined(deviceParams);
    return Promise.all(
      messages.map(async (message: IUnsignedMessage) =>
        this.handleSignMessage({
          message: message as IUnsignedMessageEth,
          deviceParams,
        }),
      ),
    );
  }

  async handleSignMessage(params: {
    message: IUnsignedMessageEth;
    deviceParams: IDeviceSharedCallParams | undefined;
  }): Promise<string> {
    const { message, deviceParams } = params;
    if (!deviceParams) {
      throw new OneKeyLocalError('deviceParams is undefined');
    }
    const { dbDevice, deviceCommonParams } = deviceParams;
    const { connectId, deviceId } = dbDevice;

    const sdk = await this.getHardwareSDKInstance({
      connectId,
    });
    const path = await this.vault.getAccountPath();

    const chainId = Number(await this.getNetworkChainId());

    if (
      message.type === EMessageTypesEth.TYPED_DATA_V1 ||
      message.type === EMessageTypesEth.ETH_SIGN
    ) {
      throw new NotImplemented();
    }

    if (message.type === EMessageTypesEth.PERSONAL_SIGN) {
      let messageBuffer: Buffer;
      try {
        if (!hexUtils.isHexString(message.message))
          throw new OneKeyLocalError('not hex string');

        messageBuffer = Buffer.from(message.message.replace('0x', ''), 'hex');
      } catch (error) {
        messageBuffer = Buffer.from('');
      }

      let messageHex = message.message;
      if (messageBuffer.length === 0) {
        messageHex = Buffer.from(message.message, 'utf-8').toString('hex');
      }

      const res = await sdk.evmSignMessage(connectId, deviceId, {
        path,
        messageHex,
        chainId,
        ...deviceCommonParams,
      });

      if (!res.success) {
        throw convertDeviceError(res.payload);
      }

      return hexUtils.addHexPrefix(res?.payload?.signature || '');
    }

    if (
      message.type === EMessageTypesEth.TYPED_DATA_V3 ||
      message.type === EMessageTypesEth.TYPED_DATA_V4
    ) {
      const useV4 = message.type === EMessageTypesEth.TYPED_DATA_V4;
      const data = JSON.parse(message.message);
      const { domainHash, messageHash } = buildOneKeyEip712Hashes(data, useV4);

      const res = await sdk.evmSignTypedData(connectId, deviceId, {
        path,
        metamaskV4Compat: !!useV4,
        data,
        domainHash,
        messageHash,
        chainId,
        ...deviceCommonParams,
      });

      if (!res.success) {
        throw convertDeviceError(res.payload);
      }

      return hexUtils.addHexPrefix(res?.payload?.signature || '');
    }

    throw web3Errors.rpc.methodNotFound(
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions
      `Sign message method=${message.type} not found`,
    );
  }

  override hwSdkNetwork: IHwSdkNetwork = 'evm';

  override async buildHwAllNetworkPrepareAccountsParams(
    params: IBuildHwAllNetworkPrepareAccountsParams,
  ): Promise<AllNetworkAddressParams | undefined> {
    const chainId = await this.getNetworkChainId();

    return {
      network: this.hwSdkNetwork,
      path: params.path,
      showOnOneKey: false,
      chainName: chainId,
    };
  }

  override async prepareAccounts(
    params: IPrepareHardwareAccountsParams,
  ): Promise<IDBAccount[]> {
    const chainId = await this.getNetworkChainId();

    return this.basePrepareHdNormalAccounts(params, {
      buildAddressesInfo: async ({ usedIndexes }) => {
        const publicKeys = await this.baseGetDeviceAccountAddresses({
          params,
          usedIndexes,
          sdkGetAddressFn: async ({
            connectId,
            deviceId,
            template,
            coinName,
            showOnOnekeyFn,
          }) => {
            const buildFullPath = (p: { index: number }) =>
              accountUtils.buildPathFromTemplate({
                template,
                index: p.index,
              });

            const allNetworkAccounts = await this.getAllNetworkPrepareAccounts({
              params,
              usedIndexes,
              buildPath: buildFullPath,
              buildResultAccount: ({ account }) => ({
                path: account.path,
                address: account.payload?.address || '',
                __hwExtraInfo__: undefined,
              }),
              hwSdkNetwork: this.hwSdkNetwork,
            });
            if (allNetworkAccounts) {
              return allNetworkAccounts;
            }

            throw new OneKeyLocalError('use sdk allNetworkGetAddress instead');

            // const sdk = await this.getHardwareSDKInstance();

            // defaultLogger.account.accountCreatePerf.sdkEvmGetAddress();
            // const response = await sdk.evmGetAddress(connectId, deviceId, {
            //   ...params.deviceParams.deviceCommonParams, // passpharse params
            //   bundle: usedIndexes.map((index, arrIndex) => ({
            //     path: buildFullPath({
            //       index,
            //     }),
            //     /**
            //      * Search accounts not show detail at device.Only show on device when add accounts into wallet.
            //      */
            //     showOnOneKey: showOnOnekeyFn(arrIndex),
            //     chainId: Number(chainId),
            //   })),
            // });
            // defaultLogger.account.accountCreatePerf.sdkEvmGetAddressDone({
            //   deriveTypeLabel: params.deriveInfo?.label ?? '',
            //   indexes: usedIndexes,
            //   coinName,
            //   chainId,
            // });

            // return response;
          },
        });

        if (process.env.NODE_ENV !== 'production') {
          console.log('evm-buildAddressesInfo', publicKeys);
        }

        const ret: ICoreApiGetAddressItem[] = [];
        for (let i = 0; i < publicKeys.length; i += 1) {
          const item = publicKeys[i];
          const { path, address, __hwExtraInfo__ } = item;
          const { normalizedAddress } =
            await this.vault.validateAddress(address);
          const addressInfo: ICoreApiGetAddressItem = {
            address: normalizedAddress || address,
            path,
            publicKey: '', // TODO return pub from hardware?
            __hwExtraInfo__,
          };
          ret.push(addressInfo);
        }
        return ret;
      },
    });
  }
}
