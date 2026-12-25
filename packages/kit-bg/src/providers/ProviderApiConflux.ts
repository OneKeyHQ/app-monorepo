/* eslint-disable camelcase */
import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import BigNumber from 'bignumber.js';

import { conflux } from '@onekeyhq/core/src/chains/cfx/sdkCfx';
import type { IEncodedTxCfx } from '@onekeyhq/core/src/chains/cfx/types';
import type ICfxVault from '@onekeyhq/kit-bg/src/vaults/impls/cfx/Vault';
import {
  backgroundClass,
  permissionRequired,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { IMPL_CFX } from '@onekeyhq/shared/src/engine/engineConsts';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  typedDataToJson,
  validateTypedSignMessageDataV3V4,
} from '@onekeyhq/shared/src/utils/messageUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { toBigIntHex } from '@onekeyhq/shared/src/utils/numberUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type {
  IAccountToken,
  IConfluxWatchAssetParameter,
} from '@onekeyhq/shared/types/token';

import { vaultFactory } from '../vaults/factory';

import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type {
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';

function normalizeSigningAddress(address: string) {
  const { hexAddress, netId } = conflux.address.decodeCfxAddress(address);
  return `${netId}:${hexAddress.toString('hex')}`;
}

@backgroundClass()
class ProviderApiConflux extends ProviderApiBase {
  public providerName = IInjectedProviderNames.conflux;

  async _getCfxVault(request: IJsBridgeMessagePayload) {
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      return null;
    }
    const { networkId, accountId } = accountsInfo[0].accountInfo ?? {};
    const vault = (await vaultFactory.getVault({
      networkId: networkId ?? '',
      accountId: accountId ?? '',
    })) as ICfxVault;
    return vault;
  }

  _getCurrentNetworkExtraInfo = memoizee(
    async (request: IJsBridgeMessagePayload) => {
      let networkInfo = {
        chainId: '0x405',
        networkVersion: '1029',
      };
      const vault = await this._getCfxVault(request);
      if (!vault) {
        return networkInfo;
      }
      const status = await (await vault.getClient()).getStatus();
      networkInfo = {
        chainId: toBigIntHex(new BigNumber(status.chainId)),
        networkVersion: new BigNumber(status.networkId).toFixed(),
      };
      return networkInfo;
    },
    {
      promise: true,
      max: 1,
    },
  );

  async _showSignMessageModal(
    request: IJsBridgeMessagePayload,
    unsignedMessage: any,
    address: unknown,
  ) {
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(account, address, normalizeSigningAddress);

    // CIP-23 typed data names the chain it is valid on, and the confirm page
    // names the connected one. A request for another chain is refused here,
    // before any confirm UI is shown; the confirm page runs the same check
    // again on approval.
    if (unsignedMessage?.type === EMessageTypesEth.TYPED_DATA_V4) {
      try {
        await validateTypedSignMessageDataV3V4(
          unsignedMessage,
          networkId ? networkUtils.getNetworkChainId({ networkId }) : undefined,
          IMPL_CFX,
        );
      } catch (e) {
        throw web3Errors.rpc.invalidParams((e as Error | undefined)?.message);
      }
    }

    return this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage,
      accountId: accountId ?? '',
      networkId: networkId ?? '',
    });
  }

  notifyDappAccountsChanged(info: IProviderBaseBackgroundNotifyInfo): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'wallet_events_accountsChanged',
        params: await this.cfx_accounts({ origin, scope: this.providerName }),
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  notifyDappChainChanged(info: IProviderBaseBackgroundNotifyInfo): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'wallet_events_chainChanged',
        params: {
          chainId: await this.cfx_chainId({ origin, scope: this.providerName }),
          networkId: await this.cfx_netVersion({
            origin,
            scope: this.providerName,
          }),
        },
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  public async rpcCall(request: IJsBridgeMessagePayload): Promise<any> {
    const { data } = request;
    const { accountInfo: { networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    const rpcRequest = data as IJsonRpcRequest;

    console.log(`${this.providerName} RpcCall=====>>>> : BgApi:`, request);

    const [result] = await this.backgroundApi.serviceDApp.proxyRPCCall({
      networkId: networkId ?? '',
      request: rpcRequest,
      origin: request.origin ?? '',
    });

    return result;
  }

  // ----------------------------------------------

  @providerApiMethod()
  async cfx_getProviderState(request: IJsBridgeMessagePayload) {
    const [chainId, networkId] = await Promise.all([
      this.cfx_chainId(request),
      this.cfx_netVersion(request),
    ]);
    return {
      chainId,
      networkId,
    };
  }

  @providerApiMethod()
  async cfx_accounts(request: IJsBridgeMessagePayload) {
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      return Promise.resolve([]);
    }
    return Promise.resolve(accountsInfo.map((i) => i.account?.address));
  }

  @providerApiMethod()
  async cfx_chainId(request: IJsBridgeMessagePayload) {
    const networkExtraInfo = await this._getCurrentNetworkExtraInfo(request);
    return networkExtraInfo.chainId;
  }

  @providerApiMethod()
  cfx_getMaxGasLimit() {
    // This rpc method is not standard
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  async cfx_getNextUsableNonce(
    request: IJsBridgeMessagePayload,
    ...params: any[]
  ) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return
    return this.rpcCall({
      ...request,
      data: {
        method: 'cfx_getNextNonce',
        params,
      },
    });
  }

  @providerApiMethod()
  async cfx_netVersion(request: IJsBridgeMessagePayload) {
    const networkExtraInfo = await this._getCurrentNetworkExtraInfo(request);
    return networkExtraInfo.networkVersion;
  }

  @providerApiMethod()
  async cfx_requestAccounts(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });

    const accounts = await this.cfx_accounts(request);
    if (accounts && accounts.length) {
      return accounts;
    }
    await this.backgroundApi.serviceDApp.openConnectionModal(request);
    return this.cfx_accounts(request);
  }

  @permissionRequired()
  @providerApiMethod()
  async cfx_sendTransaction(
    request: IJsBridgeMessagePayload,
    transaction: IEncodedTxCfx,
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });

    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(
      account,
      transaction.from,
      normalizeSigningAddress,
    );

    const gasPrice = new BigNumber(transaction.gasPrice ?? 0);

    if (gasPrice.isLessThan(conflux.CONST.MIN_GAS_PRICE)) {
      delete transaction.gasPrice;
    }

    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx: transaction,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
      });

    console.log('cfx_sendTransaction DONE', result, request, transaction);

    return result.txid;
  }

  @providerApiMethod()
  cfx_signTypedData_v4(request: IJsBridgeMessagePayload, ...messages: any[]) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this._showSignMessageModal(
      request,
      {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: typedDataToJson(messages[1]),
        payload: messages,
      },
      messages[0],
    );
  }

  @providerApiMethod()
  async net_version(request: IJsBridgeMessagePayload) {
    return this.cfx_netVersion(request);
  }

  @providerApiMethod()
  async personal_sign(request: IJsBridgeMessagePayload, ...messages: any[]) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const message = messages[0];

    return this._showSignMessageModal(
      request,
      {
        type: EMessageTypesEth.PERSONAL_SIGN,
        message,
        payload: messages,
      },
      messages[1],
    );
  }

  @providerApiMethod()
  cfx_sign(request: IJsBridgeMessagePayload, ...messages: any[]) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this._showSignMessageModal(
      request,
      {
        type: EMessageTypesEth.ETH_SIGN,
        message: messages[1],
        payload: messages,
      },
      messages[0],
    );
  }

  @providerApiMethod()
  wallet_addConfluxChain() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  wallet_getBalance(request: IJsBridgeMessagePayload, ...params: any[]) {
    return this.rpcCall({
      ...request,
      data: {
        method: 'cfx_getBalance',
        params,
      },
    });
  }

  @providerApiMethod()
  wallet_getBlockTime() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  wallet_getBlockchainExplorerUrl() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  async wallet_requestPermissions(request: IJsBridgeMessagePayload) {
    return this.cfx_requestAccounts(request);
  }

  @providerApiMethod()
  async wallet_sendTransaction(
    request: IJsBridgeMessagePayload,
    transaction: IEncodedTxCfx,
  ) {
    return this.cfx_sendTransaction(request, transaction);
  }

  @providerApiMethod()
  wallet_switchConfluxChain() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  wallet_switchEthereumChain() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  wallet_validateMnemonic() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  wallet_validatePrivateKey() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @providerApiMethod()
  async wallet_watchAsset(
    request: IJsBridgeMessagePayload,
    params: IConfluxWatchAssetParameter,
  ) {
    const {
      accountInfo: {
        walletId,
        accountId,
        networkId,
        indexedAccountId,
        deriveType,
      } = {},
    } = (await this.getAccountsInfo(request))[0];
    const contractAddress = params.options.address;
    if (!contractAddress) {
      throw web3Errors.rpc.invalidParams('contractAddress is required');
    }

    try {
      await this.backgroundApi.serviceDApp.openAddCustomTokenModal({
        request,
        token: {
          address: contractAddress,
        } as IAccountToken,
        walletId: walletId ?? '',
        isOthersWallet: accountUtils.isOthersWallet({
          walletId: walletId ?? '',
        }),
        indexedAccountId,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        deriveType: deriveType ?? 'default',
      });
      return true;
    } catch {
      return false;
    }
  }
}

export default ProviderApiConflux;
