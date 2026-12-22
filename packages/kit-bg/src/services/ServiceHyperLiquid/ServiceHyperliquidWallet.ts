/* eslint-disable max-classes-per-file */

import { errorCodes } from '@onekeyfe/cross-inpage-provider-errors';
import { ethers } from 'ethers';

import type {
  ICoreHyperLiquidAgentCredential,
  IUnsignedMessage,
} from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type {
  IWalletConnectEventSessionDeleteParams,
  IWalletConnectSignClient,
} from '@onekeyhq/shared/src/walletConnect/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import localDb from '../../dbs/local/localDb';
import { externalWalletDisconnectedAccountIdsAtom } from '../../states/jotai/atoms/account';
import { jotaiDefaultStore } from '../../states/jotai/utils/jotaiDefaultStore';
import ServiceBase from '../ServiceBase';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

const EXTERNAL_SIGN_TIMEOUT_MS = 120_000;
const WALLET_CONNECT_USER_DISCONNECTED = 6000;

type IHyperLiquidAgentCredentialInfo = Omit<
  ICoreHyperLiquidAgentCredential,
  'privateKey'
>;

interface IAbstractEthersV6Signer {
  signTypedData(
    domain: {
      name: string;
      version: string;
      chainId: number;
      verifyingContract: string;
    },
    types: {
      [key: string]: {
        name: string;
        type: string;
      }[];
    },
    value: Record<string, unknown>,
  ): Promise<string>;
  getAddress(): Promise<string>;
  provider: any;
}

export class WalletHyperliquidProxy implements IAbstractEthersV6Signer {
  private readonly agentAddress: string;

  private readonly agentName: ICoreHyperLiquidAgentCredential['agentName'];

  private readonly userAddress: string;

  constructor(
    {
      agentAddress,
      agentName,
      userAddress,
    }: Pick<
      IHyperLiquidAgentCredentialInfo,
      'agentAddress' | 'agentName' | 'userAddress'
    >,
    private readonly assertBeforeSign?: (signerAddress: string) => void,
  ) {
    this.agentAddress = agentAddress;
    this.agentName = agentName;
    this.userAddress = userAddress;
  }

  async signTypedData(
    domain: {
      name: string;
      version: string;
      chainId: number;
      verifyingContract: string;
    },
    types: {
      [key: string]: {
        name: string;
        type: string;
      }[];
    },
    value: Record<string, unknown>,
  ): Promise<string> {
    const credential = await localDb.getHyperLiquidAgentCredential({
      agentName: this.agentName,
      userAddress: this.userAddress,
    });
    if (!credential?.privateKey) {
      throw new OneKeyLocalError(
        'HyperLiquid agent credential is unavailable; unlock the app again',
      );
    }
    // Keep the raw private key and ethers wallet scoped to one signature. JS
    // strings cannot be reliably overwritten, but neither value is retained by
    // the long-lived Exchange Client after this method resolves.
    const wallet = new ethers.Wallet(credential.privateKey);
    // Fail closed if the fetched key does not derive the advertised agent
    // address: a stale proxy after re-approval or an inconsistent record must
    // never silently sign with a key that mismatches the agent identity this
    // proxy advertises, which would desync the exchange client.
    if (wallet.address.toLowerCase() !== this.agentAddress.toLowerCase()) {
      throw new OneKeyLocalError(
        'HyperLiquid agent credential does not match the active agent address; re-enable trading',
      );
    }
    this.assertBeforeSign?.(this.agentAddress);
    const signature = await wallet._signTypedData(domain, types, value);
    this.assertBeforeSign?.(this.agentAddress);
    return signature;
  }

  async getAddress(): Promise<IHex> {
    return this.agentAddress as IHex;
  }

  provider = null;
}

export class WalletHyperliquidOnekey implements IAbstractEthersV6Signer {
  accountId: string;

  backgroundApi: IBackgroundApi;

  private _tempSignature?: {
    value: Record<string, unknown>;
    signatureHex: string;
    signerAddress: string;
  };

  constructor(
    accountId: string,
    backgroundApi: IBackgroundApi,
    readonly expectedUserAddress?: string,
    private readonly assertBeforeSign?: (signerAddress: string) => void,
    private readonly verifyAgentApproval?: (name: string) => Promise<void>,
  ) {
    this.accountId = accountId;
    this.backgroundApi = backgroundApi;
  }

  async signTypedData(
    domain: {
      name: string;
      version: string;
      chainId: number;
      verifyingContract: string;
    },
    types: {
      [key: string]: {
        name: string;
        type: string;
      }[];
    },
    value: Record<string, unknown>,
  ): Promise<string> {
    const primaryType = Object.keys(types)[0];
    const typedDataPayload = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        ...types,
      },
      primaryType,
      domain,
      message: value,
    };

    const account = await this.getSignerAccount();
    const { address } = account;
    this.assertBeforeSign?.(address);
    if (!address) {
      throw new OneKeyLocalError({
        message: `Failed to get address for account ${this.accountId}`,
      });
    }
    if (
      this.expectedUserAddress &&
      address.toLowerCase() !== this.expectedUserAddress.toLowerCase()
    ) {
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.active_trading_account_changed__msg,
        }),
      );
    }
    const unsignedMessage: IUnsignedMessage = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: JSON.stringify(typedDataPayload),
      payload: [address, JSON.stringify(typedDataPayload)],
    };

    const sign = () =>
      this.backgroundApi.serviceSend.signMessage({
        unsignedMessage,
        accountId: this.accountId,
        networkId: PERPS_NETWORK_ID,
        useNonBlockingKdf: true,
      });
    const result = accountUtils.isExternalAccount({ accountId: this.accountId })
      ? await this.signWithExternalWallet(sign, account)
      : await sign();

    if (!result || typeof result !== 'string') {
      throw new OneKeyLocalError({
        message: appLocale.intl.formatMessage({
          id: ETranslations.global_unknown_error,
        }),
      });
    }

    // A hardware prompt may outlive the selected account or signing mode.
    this.assertBeforeSign?.(address);
    const isAgentApproval =
      primaryType === 'HyperliquidTransaction:ApproveAgent';
    if (isAgentApproval && this.verifyAgentApproval) {
      await this.verifyAgentApproval(String(value.agentName ?? ''));
      this.assertBeforeSign?.(address);
    }
    this._tempSignature = isAgentApproval
      ? { value, signatureHex: result, signerAddress: address }
      : undefined;
    return result;
  }

  private async signWithExternalWallet(
    sign: () => Promise<string>,
    account: INetworkAccount,
  ) {
    const topic =
      'connectionInfo' in account
        ? account.connectionInfo?.walletConnect?.topic
        : undefined;
    const disconnected = () =>
      new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: topic
            ? ETranslations.feedback_walletconnect_session_disconnected
            : ETranslations.global_connet_error_try_again,
        }),
      );
    const timedOut = () =>
      new OneKeyLocalError(
        appLocale.intl.formatMessage({
          id: ETranslations.communication_timeout,
        }),
      );
    const interrupted = Promise.withResolvers<never>();
    const deadline = Date.now() + EXTERNAL_SIGN_TIMEOUT_MS;
    const timer = setTimeout(
      () => interrupted.reject(timedOut()),
      EXTERNAL_SIGN_TIMEOUT_MS,
    );
    let client: IWalletConnectSignClient | undefined;
    const isDisconnected = () => {
      const disconnectedAccounts = jotaiDefaultStore.get(
        externalWalletDisconnectedAccountIdsAtom.atom(),
      );
      return (
        disconnectedAccounts[this.accountId] ||
        (client && topic && !client.session.keys.includes(topic))
      );
    };
    const onDelete = (event: IWalletConnectEventSessionDeleteParams) => {
      if (event.topic === topic) interrupted.reject(disconnected());
    };
    const checkSession = () => {
      if (isDisconnected()) interrupted.reject(disconnected());
    };
    const unsubscribe =
      externalWalletDisconnectedAccountIdsAtom.sub(checkSession);
    try {
      if (isDisconnected()) throw disconnected();
      if (topic) {
        client = await Promise.race([
          this.backgroundApi.serviceWalletConnect.dappSide.getSharedClient(),
          interrupted.promise,
        ]);
        this.assertBeforeSign?.(account.address);
        if (isDisconnected()) throw disconnected();
        if (Date.now() >= deadline) throw timedOut();
        client.on('session_delete', onDelete);
        // Local disconnect removes the session without emitting session_delete.
        client.core.expirer.on('expirer_deleted', checkSession);
      }
      // Only the winning signature can reach the SDK's submit step.
      const signature = await Promise.race([sign(), interrupted.promise]);
      if (isDisconnected()) throw disconnected();
      // Native timers may have been suspended while the wallet was open.
      if (Date.now() >= deadline) throw timedOut();
      return signature;
    } catch (error) {
      // Providers may reject before the disconnect event reaches the app.
      const code = (error as { code?: number } | undefined)?.code;
      if (
        code === errorCodes.provider.disconnected ||
        (topic && code === WALLET_CONNECT_USER_DISCONNECTED)
      ) {
        throw disconnected();
      }
      if (code === errorCodes.provider.requestTimeout) throw timedOut();
      throw error;
    } finally {
      clearTimeout(timer);
      client?.off('session_delete', onDelete);
      client?.core.expirer.off('expirer_deleted', checkSession);
      unsubscribe();
    }
  }

  getTempSignatureAndClear() {
    const temp = this._tempSignature;
    this._tempSignature = undefined;
    return temp;
  }

  private getSignerAccount() {
    return this.backgroundApi.serviceAccount.getAccount({
      accountId: this.accountId,
      networkId: PERPS_NETWORK_ID,
    });
  }

  async getAddress(): Promise<string> {
    return (await this.getSignerAccount()).address;
  }

  provider = null;
}

@backgroundClass()
export default class ServiceHyperliquidWallet extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: IBackgroundApi }) {
    super({ backgroundApi });
  }

  // TODO remove cache
  private onekeyWalletCache = new Map<string, WalletHyperliquidOnekey>();

  @backgroundMethod()
  async getProxyWallet(params: {
    assertBeforeSign?: (address: string) => void;
    agentCredential?: IHyperLiquidAgentCredentialInfo;
  }): Promise<{
    address: IHex;
    wallet: WalletHyperliquidProxy;
  }> {
    if (!params.agentCredential) {
      throw new OneKeyLocalError({
        message: `Failed to get agent credential`,
      });
    }
    const wallet = new WalletHyperliquidProxy(
      {
        agentAddress: params.agentCredential.agentAddress,
        agentName: params.agentCredential.agentName,
        userAddress: params.agentCredential.userAddress,
      },
      params.assertBeforeSign,
    );
    const address = await wallet.getAddress();
    return {
      address,
      wallet,
    };
  }

  @backgroundMethod()
  async getOnekeyWallet(params: {
    userAccountId: string;
    expectedUserAddress?: string;
    assertBeforeSign?: (signerAddress: string) => void;
    verifyAgentApproval?: (name: string) => Promise<void>;
  }): Promise<WalletHyperliquidOnekey> {
    const expectedUserAddress = params.expectedUserAddress?.toLowerCase();
    if (params.assertBeforeSign || params.verifyAgentApproval) {
      return new WalletHyperliquidOnekey(
        params.userAccountId,
        this.backgroundApi,
        expectedUserAddress,
        params.assertBeforeSign,
        params.verifyAgentApproval,
      );
    }
    let wallet = this.onekeyWalletCache.get(params.userAccountId);
    if (!wallet || wallet.expectedUserAddress !== expectedUserAddress) {
      wallet = new WalletHyperliquidOnekey(
        params.userAccountId,
        this.backgroundApi,
        expectedUserAddress,
      );
      this.onekeyWalletCache.set(params.userAccountId, wallet);
    }
    return wallet;
  }

  async dispose(): Promise<void> {
    this.onekeyWalletCache.clear();
  }
}
