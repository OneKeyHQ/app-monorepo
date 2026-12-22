import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import { Semaphore } from 'async-mutex';
import BigNumber from 'bignumber.js';
import * as ethUtils from 'ethereumjs-util';
import stringify from 'fast-json-stable-stringify';
import { get, isNil } from 'lodash';

import { hashMessage } from '@onekeyhq/core/src/chains/evm/message';
import { autoFixPersonalSignMessage } from '@onekeyhq/core/src/chains/evm/sdkEvm/signMessage';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IUnsignedMessageEth } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  permissionRequired,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { HYPER_LIQUID_ORIGIN } from '@onekeyhq/shared/src/consts/perp';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import type { OneKeyError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { isKeylessWebAutoConnectOriginAllowed } from '@onekeyhq/shared/src/keylessWallet/keylessWebUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EVM_SAFE_RPC_METHODS } from '@onekeyhq/shared/src/rpcCache/constants';
import { RpcCache } from '@onekeyhq/shared/src/rpcCache/RpcCache';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { check } from '@onekeyhq/shared/src/utils/assertUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import { validateTypedSignMessageDataV3V4 } from '@onekeyhq/shared/src/utils/messageUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { IHyperLiquidTypedDataApproveAgent } from '@onekeyhq/shared/types/hyperliquid';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type {
  IAccountToken,
  IEthWatchAssetParameter,
} from '@onekeyhq/shared/types/token';

import { perpsActiveAccountAtom } from '../states/jotai/atoms';

import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type {
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';

// The keyrings and the confirm page read typed data as a JSON string. A DApp may
// hand it over as an object too.
function toTypedDataJson(typedData: unknown) {
  return typeof typedData === 'string' ? typedData : JSON.stringify(typedData);
}

function normalizeSigningAddress(address: string) {
  return hexUtils.addHexPrefix(address.toLowerCase());
}

export type ISwitchEthereumChainParameter = {
  chainId: string;
  // networkId?: string; // not use?
};

export type IAddEthereumChainParameter = {
  chainId: string;
  blockExplorerUrls?: string[];
  chainName?: string;
  iconUrls?: string[];
  nativeCurrency?: {
    name: string;
    symbol: string;
    decimals: number;
  };
  rpcUrls?: string[];
};

function convertToEthereumChainResult(
  result: IServerNetwork | undefined | null,
) {
  return {
    id: result?.id,
    impl: result?.impl,
    symbol: result?.symbol,
    decimals: result?.decimals,
    logoURI: result?.logoURI,
    shortName: result?.shortname,
    shortCode: result?.shortcode,
    chainId: result?.chainId,
    networkVersion: undefined,
  };
}

// Validate a dApp-supplied keyless provider hint. Returns the typed enum
// value only when the origin is on the keyless allowlist (e.g. app.onekey.so)
// AND the value matches a known provider; otherwise undefined. Prevents
// arbitrary origins from force-opening the connect modal with a keyless
// preselect, and prevents downstream code from treating bogus strings as
// providers.
const KEYLESS_PROVIDER_VALUES: readonly string[] = Object.values(
  EOAuthSocialLoginProvider,
);

function parseKeylessProviderHint({
  value,
  origin,
}: {
  value: unknown;
  origin?: string;
}): EOAuthSocialLoginProvider | undefined {
  if (!value || !origin) return undefined;
  if (!isKeylessWebAutoConnectOriginAllowed(origin)) return undefined;
  if (typeof value !== 'string') return undefined;
  if (!KEYLESS_PROVIDER_VALUES.includes(value)) return undefined;
  return value as EOAuthSocialLoginProvider;
}

function prefixTxValueToHex(value: string) {
  if (value?.startsWith?.('0X') && value?.slice) {
    // eslint-disable-next-line no-param-reassign
    value = value.slice(2);
  }
  if (
    value &&
    value.startsWith &&
    !value.startsWith('0x') &&
    !value.startsWith('0X')
  ) {
    return `0x${value}`;
  }
  return value;
}

@backgroundClass()
class ProviderApiEthereum extends ProviderApiBase {
  public providerName = IInjectedProviderNames.ethereum;

  private semaphore = new Semaphore(1);

  private rpcSemaphore = new Semaphore(10);

  private _rpcCache?: RpcCache;

  // Map to duplicate concurrent requests with same parameters
  private _duplicateRequestsMap: Map<string, Promise<any>> = new Map();

  // return a mocked chainId in non-evm, as empty string may cause dapp error
  private _getNetworkMockInfo() {
    return {
      chainId: '0x736d17dc',
      networkVersion: '1936529372',
    };
  }

  private get rpcCache() {
    if (!this._rpcCache) {
      this._rpcCache = new RpcCache({
        maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
        impl: IMPL_EVM,
      });
    }
    return this._rpcCache;
  }

  public async notifyHyperliquidPerpConfigChanged(
    info: IProviderBaseBackgroundNotifyInfo,
    params: {
      hyperliquidBuilderAddress: string | undefined;
      hyperliquidMaxBuilderFee: number | undefined;
    },
  ) {
    info.send(
      {
        method: 'onekeyWalletEvents_builtInPerpConfigChanged',
        params: {
          hyperliquidBuilderAddress: params.hyperliquidBuilderAddress,
          hyperliquidMaxBuilderFee: params.hyperliquidMaxBuilderFee,
        },
      },
      // only notify to hyperliquid official dapp
      HYPER_LIQUID_ORIGIN,
    );
  }

  public override notifyDappAccountsChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'metamask_accountsChanged',
        params: await this.eth_accounts({ origin, scope: this.providerName }),
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  public override notifyDappChainChanged(
    info: IProviderBaseBackgroundNotifyInfo,
  ): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'metamask_chainChanged',
        params: {
          chainId: await this.eth_chainId({ origin, scope: this.providerName }),
          networkVersion: await this.net_version({
            origin,
            scope: this.providerName,
          }),
        },
      };

      return result;
    };

    info.send(data, info.targetOrigin);
    this.notifyNetworkChangedToDappSite(info.targetOrigin);
  }

  public async rpcCall(request: IJsBridgeMessagePayload): Promise<any> {
    const { data } = request;
    const rpcRequest = data as IJsonRpcRequest;
    const { method } = rpcRequest;

    const { accountInfo: { networkId, address } = {} } = (
      await this.getAccountsInfo(request)
    )[0];

    const { params } = rpcRequest;

    if (!EVM_SAFE_RPC_METHODS.includes(method)) {
      defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
      throw web3Errors.rpc.methodNotSupported();
    }

    if (!address || !networkId) {
      throw web3Errors.rpc.invalidParams('unauthorized');
    }

    // Check cache first
    const cache = this.rpcCache.get({
      address,
      networkId,
      data: { method, params },
    });

    if (cache) {
      console.log('ethRpc cache hit: ===> ', method);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return cache;
    }

    const requestKey = this.rpcCache.generateKey({
      address,
      networkId,
      data: { method, params },
    });

    // Check if there's a duplicate request in progress
    const duplicateRequest = this._duplicateRequestsMap.get(requestKey);
    if (duplicateRequest) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return duplicateRequest;
    }

    // Create a new promise for this request
    const promise = this.rpcSemaphore.runExclusive(async () => {
      try {
        const [result] = await this.backgroundApi.serviceDApp.proxyRPCCall({
          networkId: networkId ?? '',
          request: rpcRequest,
          origin: request.origin ?? '',
        });

        this.rpcCache.set({
          address,
          networkId,
          data: { method, params },
          value: result,
        });

        return result;
      } finally {
        // Remove from duplication map after completion
        this._duplicateRequestsMap.delete(requestKey);
      }
    });

    // Store the promise for duplication
    this._duplicateRequestsMap.set(requestKey, promise);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return promise;
  }

  @providerApiMethod()
  async eth_requestAccounts(
    request: IJsBridgeMessagePayload,
    params?: Record<string, unknown>,
  ) {
    const _requestOneKeyKeylessAccount = parseKeylessProviderHint({
      value: params?.requestOneKeyKeylessAccount,
      origin: request.origin,
    });

    this.tryFocusPendingApprovalWindow(request);

    return this.semaphore.runExclusive(async () => {
      const accounts = await this.eth_accounts(request);

      // Keyless provider hint path: web "Continue with Google/Apple" pressed.
      // Matching authorized account → silent reuse; mismatch or unauthorized
      // → force-open ConnectionModal with the keyless account preselected.
      // This makes the web button behave as a switch entry rather than
      // silently returning whatever was previously authorized.
      if (_requestOneKeyKeylessAccount && request.origin) {
        const isMatching = await this.backgroundApi.serviceDApp
          .isOriginAuthorizedKeylessProvider({
            origin: request.origin,
            provider: _requestOneKeyKeylessAccount,
            scope: request.scope,
          })
          .catch(() => false);
        if (isMatching && accounts && accounts.length) {
          return accounts;
        }
        await this.backgroundApi.serviceDApp.openConnectionModal(request, {
          preselectKeylessProvider: _requestOneKeyKeylessAccount,
        });
        void this._getConnectedNetworkName(request);
        return this.eth_accounts(request);
      }

      if (accounts && accounts.length) {
        return accounts;
      }
      await this.backgroundApi.serviceDApp.openConnectionModal(request);
      void this._getConnectedNetworkName(request);
      return this.eth_accounts(request);
    });
  }

  @providerApiMethod()
  async eth_coinbase(request: IJsBridgeMessagePayload): Promise<string | null> {
    const accounts = await this.eth_accounts(request);
    return accounts?.[0] || null;
  }

  @providerApiMethod()
  async eth_accounts(request: IJsBridgeMessagePayload): Promise<string[]> {
    console.log('eth_accounts', request.origin, request.data);
    if (!request.data) {
      // TODO maybe called by notifyDAppAccountsChanged
      // debugger;
    }
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      return Promise.resolve([]);
    }
    return Promise.resolve(
      accountsInfo.map((i) => i.account?.addressDetail.normalizedAddress),
    );
  }

  @providerApiMethod()
  async wallet_requestPermissions(
    request: IJsBridgeMessagePayload,
    _permissions: Record<string, unknown>,
  ) {
    const _requestOneKeyKeylessAccount = parseKeylessProviderHint({
      value: _permissions?.requestOneKeyKeylessAccount,
      origin: request.origin,
    });

    defaultLogger.discovery.dapp.dappRequest({ request });
    let accounts = await this.eth_accounts(request);

    // Mirror eth_requestAccounts: keyless provider hint routes to a
    // matching-or-modal decision so a "Continue with Google/Apple" button
    // routed via wallet_requestPermissions doesn't silently return whatever
    // non-keyless account was previously authorized.
    if (_requestOneKeyKeylessAccount && request.origin) {
      const isMatching = await this.backgroundApi.serviceDApp
        .isOriginAuthorizedKeylessProvider({
          origin: request.origin,
          provider: _requestOneKeyKeylessAccount,
          scope: request.scope,
        })
        .catch(() => false);
      if (!isMatching || !accounts.length) {
        await this.backgroundApi.serviceDApp.openConnectionModal(request, {
          preselectKeylessProvider: _requestOneKeyKeylessAccount,
        });
        accounts = await this.eth_accounts(request);
      }
    } else if (!accounts.length) {
      await this.backgroundApi.serviceDApp.openConnectionModal(request);
      accounts = await this.eth_accounts(request);
    }
    const chainId = await this.eth_chainId(request);

    const id = request.id?.toString() ?? generateUUID();
    const date = Date.now();
    const invoker = request.origin;

    const result = [
      {
        caveats: [
          {
            type: 'restrictReturnedAccounts',
            value: [accounts[0]],
          },
        ],
        date,
        id,
        invoker,
        parentCapability: 'eth_accounts',
      },
      {
        caveats: [
          {
            type: 'restrictNetworkSwitching',
            value: [chainId],
          },
        ],
        date,
        id,
        invoker,
        parentCapability: 'endowment:permitted-chains',
      },
    ];

    void this._getConnectedNetworkName(request);
    return result;
  }

  @providerApiMethod()
  async wallet_getPermissions(request: IJsBridgeMessagePayload) {
    const result = [
      {
        caveats: [],
        date: Date.now(),
        id: request.id?.toString(),
        invoker: request.origin as string,
        parentCapability: 'eth_accounts',
      },
    ];
    return Promise.resolve(result);
  }

  @providerApiMethod()
  async eth_chainId(request: IJsBridgeMessagePayload) {
    const networks =
      await this.backgroundApi.serviceDApp.getConnectedNetworks(request);
    if (!isNil(networks?.[0]?.chainId)) {
      return hexUtils.hexlify(Number(networks?.[0]?.chainId), {
        removeZeros: true,
      });
    }

    return this._getNetworkMockInfo().chainId;
  }

  @providerApiMethod()
  async net_version(request: IJsBridgeMessagePayload) {
    const networks =
      await this.backgroundApi.serviceDApp.getConnectedNetworks(request);
    if (!isNil(networks?.[0]?.chainId)) {
      return networks?.[0]?.chainId;
    }
    return this._getNetworkMockInfo().networkVersion;
  }

  @providerApiMethod()
  async metamask_getProviderState(request: IJsBridgeMessagePayload) {
    const [accounts, chainId, networkVersion, isUnlocked] = await Promise.all([
      this.eth_accounts(request),
      this.eth_chainId(request),
      this.net_version(request),
      this._getCurrentUnlockState(),
    ]);
    return {
      accounts,
      chainId,
      networkVersion,
      isUnlocked,
    };
  }

  @providerApiMethod()
  eth_signTransaction() {
    throw web3Errors.provider.unsupportedMethod();
  }

  @permissionRequired()
  @providerApiMethod()
  async eth_sendTransaction(
    request: IJsBridgeMessagePayload,
    transaction: IEncodedTxEvm,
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

    if (!isNil(transaction.value)) {
      transaction.value = prefixTxValueToHex(transaction.value);
    }

    const nonceBN = new BigNumber(transaction.nonce ?? 0);
    const gasPriceBN = new BigNumber(transaction.gasPrice ?? 0);

    // https://app.chainspot.io/
    // some dapp may send tx with incorrect nonce 0
    if (nonceBN.isNaN() || nonceBN.isLessThanOrEqualTo(0)) {
      delete transaction.nonce;
    }

    if (gasPriceBN.isNaN() || gasPriceBN.isLessThanOrEqualTo(0)) {
      delete transaction.gasPrice;
    }

    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx: transaction,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
      });

    console.log('eth_sendTransaction DONE', result, request, transaction);

    return result.txid;
  }

  @providerApiMethod()
  eth_subscribe(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  eth_unsubscribe(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_watchAsset(
    request: IJsBridgeMessagePayload,
    params: IEthWatchAssetParameter,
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

  @providerApiMethod()
  async eth_sign(request: IJsBridgeMessagePayload, ...messages: any[]) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(account, messages[0], normalizeSigningAddress);
    return this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage: {
        type: EMessageTypesEth.ETH_SIGN,
        message: messages[1],
        payload: messages,
      },
      accountId: accountId ?? '',
      networkId: networkId ?? '',
    });
  }

  // Provider API
  @providerApiMethod()
  async personal_sign(request: IJsBridgeMessagePayload, ...messages: any[]) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const {
      account,
      accountInfo: { accountId, networkId, address: accountAddress } = {},
    } = (await this.getAccountsInfo(request))[0];

    let message = messages[0] as string;
    let address = messages[1] as string;

    // An explicit address must not be reinterpreted as data by legacy argument handling.
    if (
      typeof address === 'string' &&
      hexUtils.isHexString(address.toLowerCase(), 20)
    ) {
      this.assertAccountAddress(account, address, normalizeSigningAddress);
    }

    // FIX: DYDX, KAVA evm use second param as message
    if (message?.toLowerCase() === accountAddress?.toLowerCase() && address) {
      [address, message] = messages;
    }
    this.assertAccountAddress(account, address, normalizeSigningAddress);
    message = autoFixPersonalSignMessage({ message });

    return this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage: {
        type: EMessageTypesEth.PERSONAL_SIGN,
        message,
        payload: [message, address],
      },
      networkId: networkId ?? '',
      accountId: accountId ?? '',
    });
  }

  @providerApiMethod()
  async personal_ecRecover(
    request: IJsBridgeMessagePayload,
    ...messages: string[]
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const [message, signature] = messages;
    if (
      typeof message === 'string' &&
      typeof signature === 'string' &&
      signature.length === 132
    ) {
      const result = await this._personalECRecover(
        { type: EMessageTypesEth.PERSONAL_SIGN, message },
        signature,
      );

      return result;
    }
    throw web3Errors.rpc.invalidParams(
      'personal_ecRecover requires a message and a 65 bytes signature.',
    );
  }

  @providerApiMethod()
  async metamask_logWeb3ShimUsage(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_registerOnboarding(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_scanQRCode(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_getCapabilities(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_sendCalls(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_getCallsStatus(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_showCallsStatus(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async wallet_getSnaps(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequestNotSupport({ request });
    throw web3Errors.rpc.methodNotSupported();
  }

  @providerApiMethod()
  async eth_signTypedData(
    request: IJsBridgeMessagePayload,
    ...messages: any[]
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];

    let message;
    let signingAddress = messages[1];
    if (messages.length && messages[0]) {
      message = messages[0] ?? null;
      if (
        await this._isValidAddress({
          networkId: networkId ?? '',
          address: message,
        })
      ) {
        signingAddress = message;
        message = messages[1] ?? null;
      }
    }

    this.assertAccountAddress(account, signingAddress, normalizeSigningAddress);

    let parsedData = message;
    if (typeof message === 'string') {
      try {
        parsedData = JSON.parse(message);
        // eslint-disable-next-line no-empty
      } catch {}
    }

    const { types, primaryType, domain } = parsedData ?? {};
    let ethMessageType = EMessageTypesEth.TYPED_DATA_V1;
    if (typeof parsedData === 'object' && (types || primaryType || domain)) {
      ethMessageType = EMessageTypesEth.TYPED_DATA_V4;
    }

    // Convert to a JSON string
    let messageStr = message;
    if (typeof message === 'object') {
      messageStr = JSON.stringify(message);
    }

    const unsignedMessage: IUnsignedMessageEth = {
      type: ethMessageType,
      message: messageStr,
      payload: messages,
    };
    if (ethMessageType === EMessageTypesEth.TYPED_DATA_V4) {
      await this._assertTypedDataForConnectedNetwork({
        unsignedMessage,
        networkId,
      });
    }

    return this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage,
      networkId: networkId ?? '',
      accountId: accountId ?? '',
    });
  }

  // EIP-712 typed data names the chain it is valid on, and the confirm page
  // names the connected one. A request for another chain is refused here,
  // before any confirm UI is shown; the confirm page runs the same check again
  // on approval.
  private async _assertTypedDataForConnectedNetwork({
    unsignedMessage,
    networkId,
  }: {
    unsignedMessage: IUnsignedMessageEth;
    networkId: string | undefined;
  }) {
    try {
      await validateTypedSignMessageDataV3V4(
        unsignedMessage,
        networkId ? networkUtils.getNetworkChainId({ networkId }) : undefined,
        IMPL_EVM,
      );
    } catch (e) {
      throw web3Errors.rpc.invalidParams((e as Error | undefined)?.message);
    }
  }

  @providerApiMethod()
  async eth_signTypedData_v1(
    request: IJsBridgeMessagePayload,
    ...messages: any[]
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    if (process.env.NODE_ENV !== 'production') {
      console.log('eth_signTypedData_v1', messages, request);
    }
    return this.eth_signTypedData(request, ...messages);
  }

  @providerApiMethod()
  async eth_signTypedData_v3(
    request: IJsBridgeMessagePayload,
    ...messages: any[]
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(account, messages[0], normalizeSigningAddress);
    if (process.env.NODE_ENV !== 'production') {
      console.log('eth_signTypedData_v3', messages, request);
    }
    const unsignedMessage: IUnsignedMessageEth = {
      type: EMessageTypesEth.TYPED_DATA_V3,
      message: toTypedDataJson(messages[1]),
      payload: messages,
    };
    await this._assertTypedDataForConnectedNetwork({
      unsignedMessage,
      networkId,
    });
    return this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage,
      networkId: networkId ?? '',
      accountId: accountId ?? '',
    });
  }

  @providerApiMethod()
  async eth_signTypedData_v4(
    request: IJsBridgeMessagePayload,
    ...messages: any[]
  ) {
    const isHyperLiquid = request.origin === HYPER_LIQUID_ORIGIN;
    let isHyperLiquidApproveAgentMessage = false;
    let hyperLiquidApproveAgentTypedData:
      | IHyperLiquidTypedDataApproveAgent
      | undefined;
    try {
      if (isHyperLiquid) {
        hyperLiquidApproveAgentTypedData = JSON.parse(
          messages?.[1],
        ) as IHyperLiquidTypedDataApproveAgent;
        isHyperLiquidApproveAgentMessage =
          hyperLiquidApproveAgentTypedData?.message?.type === 'approveAgent' &&
          hyperLiquidApproveAgentTypedData?.primaryType ===
            'HyperliquidTransaction:ApproveAgent';

        if (process.env.NODE_ENV !== 'production') {
          console.log(
            'hyperliquid——eth_signTypedData_v4',
            messages?.[0],
            hyperLiquidApproveAgentTypedData,
            isHyperLiquidApproveAgentMessage,
          );
        }
      }
    } catch (_e) {
      // eslint-disable-next-line no-empty
    }

    defaultLogger.discovery.dapp.dappRequest({ request });
    const { account, accountInfo: { accountId, networkId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    this.assertAccountAddress(account, messages[0], normalizeSigningAddress);
    if (process.env.NODE_ENV !== 'production') {
      console.log('eth_signTypedData_v4', messages, request);
    }
    const unsignedMessage: IUnsignedMessageEth = {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message: toTypedDataJson(messages[1]),
      payload: messages,
    };
    await this._assertTypedDataForConnectedNetwork({
      unsignedMessage,
      networkId,
    });
    const result = await this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage,
      networkId: networkId ?? '',
      accountId: accountId ?? '',
    });

    return result;
  }

  ensureHyperLiquidOrigin(request: IJsBridgeMessagePayload) {
    if (request.origin !== HYPER_LIQUID_ORIGIN) {
      throw web3Errors.rpc.invalidRequest(
        `Unsupported origin: ${request.origin ?? 'unknown origin'}.`,
      );
    }
    if (
      !(request?.data as { '$$isOneKeyBuiltInPerpRequest': boolean })
        ?.$$isOneKeyBuiltInPerpRequest
    ) {
      throw web3Errors.rpc.invalidRequest(
        `Should be called by OneKey built in hyperliquid`,
      );
    }
  }

  @providerApiMethod()
  async hl_clearUserBuilderFeeCache(request: IJsBridgeMessagePayload) {
    this.ensureHyperLiquidOrigin(request);
    this.backgroundApi.serviceWebviewPerp.clearUserApprovedMaxBuilderCache();
  }

  @providerApiMethod()
  async hl_getBuilderFeeConfig(request: IJsBridgeMessagePayload) {
    this.ensureHyperLiquidOrigin(request);
    return this.backgroundApi.serviceWebviewPerp.getBuilderFeeConfig();
  }

  @providerApiMethod()
  async hl_checkUserStatus(
    request: IJsBridgeMessagePayload,
    {
      userAddress,
      chainId,
      shouldApproveBuilderFee,
    }: {
      userAddress: string;
      chainId: string;
      shouldApproveBuilderFee: boolean;
    },
  ) {
    this.ensureHyperLiquidOrigin(request);

    try {
      const status =
        await this.backgroundApi.serviceWebviewPerp.approveBuilderFeeIfRequired(
          {
            request,
            userAddress,
            chainId,
            skipApproveAction: !shouldApproveBuilderFee,
          },
        );
      return status;
    } catch (e) {
      void this.backgroundApi.serviceApp.showToast({
        method: 'error',
        title: (e as OneKeyError)?.message || 'Unknown error (1937542)',
      });
      throw e;
    }
  }

  @providerApiMethod()
  async hl_logApiEvent(
    request: IJsBridgeMessagePayload,
    {
      apiPayload,
      userAddress,
      chainId,
      errorMessage,
    }: {
      apiPayload: {
        action: { type: string };
        nonce: number;
      };
      userAddress: string;
      chainId: string;
      errorMessage?: string;
    },
  ) {
    this.ensureHyperLiquidOrigin(request);

    if (apiPayload?.action?.type === 'order') {
      const activePerpsAccount = await perpsActiveAccountAtom.get();
      const orderAction = apiPayload.action as {
        type: 'order';
        builder?: {
          b: string;
          f: number;
        };
        grouping?: string;
        orders?: object[];
      };
      defaultLogger.perp.common.perpWebviewPlaceOrder({
        userAddress,
        chainId,
        builderAddress: orderAction?.builder?.b ?? '',
        builderFee: orderAction?.builder?.f ?? 0,
        grouping: orderAction?.grouping ?? '',
        orders: orderAction?.orders ?? [],
        nonce: apiPayload?.nonce,
        errorMessage: errorMessage ?? '',
        walletType: activePerpsAccount.walletType ?? 'unknown',
        status: errorMessage ? 'fail' : 'success',
        errorCode: errorMessage ? 'webview_order_error' : undefined,
      });
    }
  }

  /*
    {
      'method': 'wallet_addEthereumChain',
      'params': [
        {
          'chainId': '0x64',
          'chainName': 'Gnosis',
          'nativeCurrency': {
            'name': 'xDAI',
            'symbol': 'XDAI',
            'decimals': 18,
          },
          'rpcUrls': [
            'https://rpc.gnosischain.com',
            'wss://gnosis-rpc.publicnode.com',
          ],
          'blockExplorerUrls': ['https://gnosisscan.io'],
        },
        '0xca11fb665aba190ea0410c26b2729c2f4e116a6b',
      ],
    }
  */
  @providerApiMethod()
  async wallet_addEthereumChain(
    request: IJsBridgeMessagePayload,
    params: IAddEthereumChainParameter,
    address?: string,
    ...others: any[]
  ) {
    // some dapp will call methods many times, like https://beta.layer3.xyz/bounties/dca-into-mean

    // @ts-ignore
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    if (this._addEthereumChainMemo._has(request, params, address, ...others)) {
      /*
       code:-32002
       message:"Request of type 'wallet_addEthereumChain' already pending for origin https://beta.layer3.xyz. Please wait."
      */
      throw web3Errors.rpc.resourceUnavailable({
        message: `Request of type 'wallet_addEthereumChain' already pending for origin ${
          request?.origin || ''
        }. Please wait.`,
      });
    }

    // **** should await return
    await this._addEthereumChainMemo(request, params, address, ...others);

    // Metamask return null
    return null;
  }

  _addEthereumChainMemo = memoizee(
    async (
      request: IJsBridgeMessagePayload,
      params: IAddEthereumChainParameter,
      _address?: string,
      ..._others: any[]
    ) => {
      const networkId = `evm--${new BigNumber(params.chainId).toFixed()}`;
      const network = await this.backgroundApi.serviceNetwork.getNetworkSafe({
        networkId,
      });
      if (network) {
        const connectedAccount =
          await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
            request,
          );
        if (
          connectedAccount?.every(
            (account) => account.accountInfo?.networkId !== networkId,
          )
        ) {
          await this._switchEthereumChainMemo(request, {
            chainId: params.chainId,
          });
        }
        return convertToEthereumChainResult(network);
      }

      const result =
        await this.backgroundApi.serviceDApp.openAddCustomNetworkModal({
          request,
          params,
        });
      appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
        state: 'switching',
      });
      await timerUtils.wait(500);
      await this.wallet_switchEthereumChain(request, {
        chainId: params.chainId,
      });
      appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
        state: 'completed',
      });
      return convertToEthereumChainResult(result);
    },
    {
      max: 1,
      maxAge: 800,
      normalizer([request, params]: [
        IJsBridgeMessagePayload,
        ISwitchEthereumChainParameter,
      ]): string {
        const p = request?.data ?? [params];
        return stringify(p);
      },
    },
  );

  @providerApiMethod()
  async wallet_switchEthereumChain(
    request: IJsBridgeMessagePayload,
    params: ISwitchEthereumChainParameter,
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    // @ts-ignore
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    if (this._switchEthereumChainMemo._has(request, params)) {
      throw web3Errors.rpc.resourceUnavailable({
        message: `Request of type 'wallet_switchEthereumChain' already pending for origin ${
          request?.origin || ''
        }. Please wait.`,
      });
    }

    // some dapp will call methods many times, like https://beta.layer3.xyz/bounties/dca-into-mean
    // some dapp should wait this method response, like https://app.uniswap.org/#/swap
    // **** should await return
    await this._switchEthereumChainMemo(request, params);

    this.notifyNetworkChangedToDappSite(request.origin ?? '');
    setTimeout(() => {
      void this.backgroundApi.serviceDApp.notifyDAppChainChanged(
        request.origin ?? '',
      );
    }, 500);
    // Metamask return null
    return null;
  }

  /**
   * https://github.com/MetaMask/metamask-improvement-proposals/blob/main/MIPs/mip-2.md
   */
  @providerApiMethod()
  async wallet_revokePermissions(
    request: IJsBridgeMessagePayload,
    params: Record<string, unknown>,
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    if (get(params, 'eth_accounts', null) && request.origin) {
      await this.backgroundApi.serviceDApp.disconnectWebsite({
        origin: request.origin,
        storageType: 'injectedProvider',
      });
      return null;
    }

    throw web3Errors.rpc.invalidRequest('Unsupported permission type');
  }

  _switchEthereumChainMemo = memoizee(
    async (
      request: IJsBridgeMessagePayload,
      params: ISwitchEthereumChainParameter,
    ) => {
      const newNetworkId = `evm--${new BigNumber(params.chainId).toFixed()}`;
      const containsNetwork =
        await this.backgroundApi.serviceNetwork.containsNetwork({
          impls: [IMPL_EVM],
          networkId: newNetworkId,
        });
      if (!containsNetwork) {
        // https://uniswap-v3.scroll.io/#/swap required Error response
        throw web3Errors.provider.custom({
          code: 4902, // error code should be 4902 here
          message: `Unrecognized chain ID ${params.chainId}. Try adding the chain using wallet_addEthereumChain first.`,
        });
      }
      const accountsInfo =
        await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
          request,
        );
      if (!accountsInfo) {
        // if not found connected accounts, connect first
        await this.eth_requestAccounts(request);
      }

      const oldNetworkId = accountsInfo?.[0].accountInfo?.networkId;

      await this.backgroundApi.serviceDApp.switchConnectedNetwork({
        origin: request.origin ?? '',
        scope: request.scope ?? this.providerName,
        isWalletConnectRequest: request.isWalletConnectRequest,
        walletConnectTopic: request.isWalletConnectRequest
          ? (request.data as { walletConnectTopic?: string } | undefined)
              ?.walletConnectTopic
          : undefined,
        newNetworkId,
        oldNetworkId,
      });
    },
    {
      max: 1,
      maxAge: 800,
      normalizer([request, params]: [
        IJsBridgeMessagePayload,
        ISwitchEthereumChainParameter,
      ]): string {
        const p = request?.data ?? [params];
        return stringify(p);
      },
    },
  );

  _isValidAddress = async ({
    networkId,
    address,
  }: {
    networkId: string;
    address: string;
  }) => {
    try {
      const status = await this.backgroundApi.serviceValidator.validateAddress({
        networkId,
        address,
      });
      return status === 'valid';
    } catch {
      return false;
    }
  };

  _personalECRecover = async (
    message: {
      type: EMessageTypesEth;
      message: string;
    },
    signature: string,
  ) => {
    const messageHash = hashMessage({
      messageType: message.type,
      message: message.message,
    });
    const hashBuffer = ethUtils.toBuffer(messageHash);
    const sigBuffer = ethUtils.toBuffer(signature);
    check(hashBuffer.length === 32, 'Invalid message hash length');
    check(sigBuffer.length === 65, 'Invalid signature length');

    const [r, s, v] = [
      sigBuffer.subarray(0, 32),
      sigBuffer.subarray(32, 64),
      sigBuffer[64],
    ];
    const publicKey = ethUtils.ecrecover(hashBuffer, v, r, s);
    return ethUtils.addHexPrefix(
      ethUtils.pubToAddress(publicKey).toString('hex'),
    );
  };

  _getCurrentUnlockState = async () => Promise.resolve(true);
}

export default ProviderApiEthereum;
