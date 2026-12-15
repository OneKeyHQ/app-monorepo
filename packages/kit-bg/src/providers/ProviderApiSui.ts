import { normalizeSuiAddress, toBase64 } from '@mysten/sui/utils';
import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import type { IEncodedTxSui } from '@onekeyhq/core/src/chains/sui/types';
import type IVaultSui from '@onekeyhq/kit-bg/src/vaults/impls/sui/Vault';
import {
  backgroundClass,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { EMessageTypesCommon } from '@onekeyhq/shared/types/message';
import type {
  IOneKeySuiSignAndExecuteTransactionInput,
  IOneKeySuiSignAndExecuteTransactionOutput,
  IOneKeySuiSignTransactionInput,
  IOneKeySuiSignTransactionOutput,
  ISignAndExecuteTransactionBlockInput,
  ISignMessageInput,
  ISignTransactionBlockInput,
  ISignTransactionBlockOutput,
  ISuiSignMessageOutput,
  ISuiTransactionBlockResponse,
} from '@onekeyhq/shared/types/ProviderApis/ProviderApiSui.type';

import { vaultFactory } from '../vaults/factory';
import { prepareSuiSignOnly } from '../vaults/impls/sui/sdkSui/utils';

import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

@backgroundClass()
class ProviderApiSui extends ProviderApiBase {
  public providerName = IInjectedProviderNames.sui;

  public override notifyDappAccountsChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ): void {
    const data = async ({ origin }: { origin: string }) => {
      const params = await this.sui_accounts({
        origin,
        scope: this.providerName,
      });

      const result = {
        method: 'wallet_events_accountChanged',
        params,
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  public override notifyDappChainChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ): void {
    const data = () => {
      const result = {
        method: 'wallet_events_networkChange',
        params: 'sui:mainnet',
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  public async rpcCall(): Promise<any> {
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async sui_accounts(
    request: IJsBridgeMessagePayload,
  ): Promise<{ address: string; publicKey: string } | null> {
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      return null;
    }
    const account = accountsInfo?.[0]?.account;
    return {
      address: account.address,
      publicKey: account.pub ?? '',
    };
  }

  // Provider API
  @providerApiMethod()
  public async hasPermissions(
    request: IJsBridgeMessagePayload,
  ): Promise<boolean> {
    return !!(await this.sui_accounts(request));
  }

  @providerApiMethod()
  async requestPermissions(request: IJsBridgeMessagePayload): Promise<boolean> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const account = await this.sui_accounts(request);
    if (account) {
      return true;
    }
    await this.backgroundApi.serviceDApp.openConnectionModal(request);
    return !!(await this.sui_accounts(request));
  }

  @providerApiMethod()
  public async getAccounts(
    request: IJsBridgeMessagePayload,
  ): Promise<{ address: string; publicKey: string }[]> {
    let account = await this.sui_accounts(request);

    if (account) {
      return [account];
    }

    await this.backgroundApi.serviceDApp.openConnectionModal(request);

    account = await this.sui_accounts(request);

    if (account) {
      return [account];
    }
    return [];
  }

  @providerApiMethod()
  public disconnect(request: IJsBridgeMessagePayload) {
    const { origin } = request;
    if (!origin) {
      return;
    }
    void this.backgroundApi.serviceDApp.disconnectWebsite({
      origin,
      storageType: request.isWalletConnectRequest
        ? 'walletConnect'
        : 'injectedProvider',
    });
  }

  @providerApiMethod()
  public getActiveChain() {
    return Promise.resolve('sui:mainnet');
  }

  @providerApiMethod()
  public async signAndExecuteTransactionBlock(
    request: IJsBridgeMessagePayload,
    params: Omit<ISignAndExecuteTransactionBlockInput, 'transactionBlock'>,
  ): Promise<ISuiTransactionBlockResponse> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId, address } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(
      account,
      params.account?.address,
      normalizeSuiAddress,
    );
    this.assertAccountAddress(account, address, normalizeSuiAddress);
    const encodedTx: IEncodedTxSui = {
      rawTx: params.blockSerialize,
      sender: address ?? '',
    };
    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
      });

    const vault = (await vaultFactory.getVault({
      accountId: accountId ?? '',
      networkId: networkId ?? '',
    })) as IVaultSui;

    const tx = await vault.waitPendingTransaction(result.txid, {
      ...params.options,
      showEffects: true,
    });

    if (!tx) throw new OneKeyLocalError('Transaction not found');

    return Promise.resolve(tx);
  }

  @providerApiMethod()
  public async signTransactionBlock(
    request: IJsBridgeMessagePayload,
    params: Omit<ISignTransactionBlockInput, 'transactionBlock'>,
  ): Promise<ISignTransactionBlockOutput> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId, address } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(
      account,
      params.account?.address,
      normalizeSuiAddress,
    );
    this.assertAccountAddress(account, address, normalizeSuiAddress);
    const encodedTx = await prepareSuiSignOnly(
      params.blockSerialize,
      address ?? '',
    );

    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        signOnly: true,
      });

    if (!result.signature) throw web3Errors.provider.unauthorized();

    return Promise.resolve({
      transactionBlockBytes: result.rawTx,
      signature: result.signature,
    });
  }

  @providerApiMethod()
  public async signMessage(
    request: IJsBridgeMessagePayload,
    params: ISignMessageInput,
  ): Promise<ISuiSignMessageOutput> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(
      account,
      params.account?.address,
      normalizeSuiAddress,
    );

    const result = (await this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      accountId: accountId ?? '',
      networkId: networkId ?? '',
      unsignedMessage: {
        type: EMessageTypesCommon.HEX_MESSAGE,
        message: params.messageSerialize,
        secure: true,
      },
    })) as string;

    return {
      messageBytes: bufferUtils.hexToText(params.messageSerialize, 'base64'),
      signature: result,
    };
  }

  @providerApiMethod()
  public async signPersonalMessage(
    request: IJsBridgeMessagePayload,
    params: ISignMessageInput,
  ): Promise<{
    bytes: string;
    signature: string;
  }> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const result = await this.signMessage(request, params);
    return {
      bytes: result.messageBytes,
      signature: result.signature,
    };
  }

  @providerApiMethod()
  public async signTransaction(
    request: IJsBridgeMessagePayload,
    params: IOneKeySuiSignTransactionInput,
  ): Promise<IOneKeySuiSignTransactionOutput> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId, address } = {} } = (
      await this.getAccountsInfo(request)
    )[0];

    this.assertAccountAddress(
      account,
      params.account?.address,
      normalizeSuiAddress,
    );
    this.assertAccountAddress(account, address, normalizeSuiAddress);

    const dAppAccount = params.account;
    if (
      dAppAccount?.address &&
      normalizeSuiAddress(address ?? '') !==
        normalizeSuiAddress(dAppAccount.address)
    ) {
      throw new OneKeyLocalError('Sender address mismatch');
    }

    const encodedTx = await prepareSuiSignOnly(
      params.transaction,
      address ?? '',
    );
    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        signOnly: true,
      });

    if (!result.signature) throw web3Errors.provider.unauthorized();

    return Promise.resolve({
      bytes: result.rawTx,
      signature: result.signature,
    });
  }

  @providerApiMethod()
  public async signAndExecuteTransaction(
    request: IJsBridgeMessagePayload,
    params: IOneKeySuiSignAndExecuteTransactionInput,
  ): Promise<IOneKeySuiSignAndExecuteTransactionOutput> {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId, address } = {} } = (
      await this.getAccountsInfo(request)
    )[0];

    this.assertAccountAddress(
      account,
      params.account?.address,
      normalizeSuiAddress,
    );
    this.assertAccountAddress(account, address, normalizeSuiAddress);

    const dAppAccount = params.account;
    if (
      dAppAccount?.address &&
      normalizeSuiAddress(address ?? '') !==
        normalizeSuiAddress(dAppAccount.address)
    ) {
      throw new OneKeyLocalError('Sender address mismatch');
    }

    const encodedTx: IEncodedTxSui = {
      rawTx: params.transaction,
      sender: address ?? '',
    };
    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
      });

    const vault = (await vaultFactory.getVault({
      accountId: accountId ?? '',
      networkId: networkId ?? '',
    })) as IVaultSui;

    const tx = await vault.waitPendingTransaction(result.txid, {
      showRawEffects: true,
      showEffects: false,
    });

    if (!tx) throw new OneKeyLocalError('Transaction not found');

    const rawEffectsBase64 = tx.rawEffects?.length
      ? toBase64(new Uint8Array(tx.rawEffects))
      : '';

    return Promise.resolve({
      digest: tx.digest,
      timestampMs: tx.timestampMs,
      checkpoint: tx.checkpoint,
      rawEffects: tx.rawEffects,
      bytes: result.rawTx,
      signature: result.signature ?? '',
      effects: rawEffectsBase64,
    });
  }
}

export default ProviderApiSui;
