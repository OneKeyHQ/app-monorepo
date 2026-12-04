import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import { Semaphore } from 'async-mutex';
import { debounce, isEqual, pick } from 'lodash';

import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedMessage,
} from '@onekeyhq/core/src/types';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  getNetworkImplsFromDappScope,
  getScopeFromImpl,
} from '@onekeyhq/shared/src/background/backgroundUtils';
import type { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { HYPER_LIQUID_ORIGIN } from '@onekeyhq/shared/src/consts/perp';
import {
  IMPL_BTC,
  IMPL_EVM,
  IMPL_TBTC,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { parseRPCResponse } from '@onekeyhq/shared/src/request/utils';
import {
  EDAppConnectionModal,
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import accountSelectorUtils from '@onekeyhq/shared/src/utils/accountSelectorUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { ensureSerializable } from '@onekeyhq/shared/src/utils/assertUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import extUtils from '@onekeyhq/shared/src/utils/extUtils';
import { assertNoHardwareCloudSyncSigningRequest } from '@onekeyhq/shared/src/utils/hardwareCloudSyncGuards';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { buildModalRouteParams } from '@onekeyhq/shared/src/utils/routeUtils';
import { sidePanelState } from '@onekeyhq/shared/src/utils/sidePanelUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import { implToNamespaceMap } from '@onekeyhq/shared/src/walletConnect/constant';
import type { IDappSourceInfo, IServerNetwork } from '@onekeyhq/shared/types';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import {
  EAlignPrimaryAccountMode,
  type IConnectedAccountInfo,
  type IConnectionAccountInfo,
  type IConnectionItem,
  type IConnectionItemWithStorageType,
  type IConnectionStorageType,
  type IGetDAppAccountInfoParams,
} from '@onekeyhq/shared/types/dappConnection';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IDeriveContextHashKeyringParams } from '@onekeyhq/shared/types/ProviderApis/ProviderApiBtc.type';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import {
  areAccountSelectorActiveSelectionsEqual,
  getAccountSelectorLatestSelectionIntent,
  getAccountSelectorWriteIntentEpoch,
  recordAccountSelectorSelectionIntent,
  runAccountSelectorPersistenceExclusive,
} from '../dbs/simple/entity/accountSelectorPersistenceGuard';
import { providerApiLoaders } from '../providers/backgroundProviders';
import {
  devSettingsPersistAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { vaultFactory } from '../vaults/factory';

import ServiceBase from './ServiceBase';

import type { IBackgroundApiWebembedCallMessage } from '../apis/IBackgroundApi';
import type { IDBAccount } from '../dbs/local/types';
import type { IAccountSelectorPersistenceLockToken } from '../dbs/simple/entity/accountSelectorPersistenceGuard';
import type { IAccountSelectorSelectedAccount } from '../dbs/simple/entity/SimpleDbEntityAccountSelector';
import type ProviderApiEthereum from '../providers/ProviderApiEthereum';
import type { IAddEthereumChainParameter } from '../providers/ProviderApiEthereum';
import type ProviderApiPrivate from '../providers/ProviderApiPrivate';
import type { IAccountDeriveTypes, ITransferInfo } from '../vaults/types';
import type {
  IInjectedProviderNamesStrings,
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';
import type { Verify } from '@walletconnect/types';

// 4901 = Chain Disconnected analog for unsupported networks.
function canonicalizeBtcNetworkId(
  networkId: string,
): IDeriveContextHashKeyringParams['canonicalNetworkName'] {
  switch (networkId) {
    case 'btc--0':
      return 'bitcoin-mainnet';
    case 'tbtc--0':
      return 'bitcoin-testnet';
    case 'tbtc--1':
      return 'bitcoin-signet';
    default:
      throw web3Errors.provider.custom({
        code: 4901,
        message: `deriveContextHash is not supported on this network: ${networkId}`,
      });
  }
}

function getQueryDAppAccountParams(params: IGetDAppAccountInfoParams) {
  const { scope, isWalletConnectRequest, options = {} } = params;

  if (isWalletConnectRequest && !params.walletConnectTopic) {
    throw web3Errors.provider.unauthorized('WalletConnect topic is required');
  }

  const storageType: IConnectionStorageType = isWalletConnectRequest
    ? 'walletConnect'
    : 'injectedProvider';
  let networkImpls: string[] | undefined = [];
  if (options.networkImpl) {
    networkImpls = [options.networkImpl];
  } else if (scope) {
    networkImpls = getNetworkImplsFromDappScope(scope);
  }

  if (!networkImpls) {
    throw new OneKeyLocalError('networkImpl not found');
  }
  return {
    storageType,
    networkImpls,
  };
}

type IHomeAccountApprovalAlignment = {
  expectedSelectedAccount: IAccountSelectorSelectedAccount;
  previousSelectedAccount: IAccountSelectorSelectedAccount | undefined;
  selectedAccount: IAccountSelectorSelectedAccount;
  writeIntentEpoch: number;
};

@backgroundClass()
class ServiceDApp extends ServiceBase {
  private semaphore = new Semaphore(1);

  private existingWindowId: number | null | undefined = null;

  // Origin of the request the pending approval window belongs to; focusing is
  // restricted to same-origin repeats so DApp B's connect click never surfaces
  // DApp A's approval window.
  private existingWindowOrigin: string | null = null;

  private isAlignPrimaryAccountProcessing = false;

  // Temporary store for sensitive clipboard text to avoid logging through
  // openModal's params pipeline (logger + console.log serialize all params)
  private clipboardTextStore = new Map<string, string>();

  // Keeps appName/context out of route params + openModal logs (mirrors clipboardTextStore).
  private deriveContextHashStore = new Map<
    string,
    {
      accountId: string;
      networkId: string;
      walletId: string;
      address: string;
      appName: string;
      context: string;
      createdAt: number;
    }
  >();

  private static readonly DERIVE_CONTEXT_HASH_TTL_MS = 5 * 60 * 1000;

  private static readonly CONNECTION_APPROVAL_INVALIDATION_TTL_MS =
    // ServicePromise scans its 30-minute TTL on a 30-minute interval, so a
    // newly-created callback can remain observable for almost 60 minutes.
    timerUtils.getTimeDurationMs({ minute: 65 });

  private invalidatedConnectionApprovalIds = new Set<string>();

  private connectionApprovalInvalidationTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  public async openModal({
    request,
    screens = [],
    params = {},
    fullScreen,
    inConfirmSheet,
  }: {
    request: IJsBridgeMessagePayload;
    screens: any[];
    params?: any;
    fullScreen?: boolean;
    // iPhone: the confirmation's own floating sheet instead of the modal.
    inConfirmSheet?: boolean;
  }) {
    defaultLogger.discovery.dapp.dappOpenModal({
      request,
      screens,
      params,
    });
    // Try to open an existing window anyway in the extension
    this.tryOpenExistingExtensionWindow({ origin: request.origin });

    return this.semaphore.runExclusive(async () => {
      try {
        return await new Promise((resolve, reject) => {
          if (!request.origin) {
            throw new OneKeyLocalError('origin is required');
          }
          if (!request.scope) {
            throw new OneKeyLocalError('scope is required');
          }
          const id = this.backgroundApi.servicePromise.createCallback({
            resolve,
            reject,
          });
          let rootRoute: ERootRoutes = fullScreen
            ? ERootRoutes.iOSFullScreen
            : ERootRoutes.Modal;
          if (inConfirmSheet) {
            rootRoute = ERootRoutes.ConfirmSheet;
          } else if (
            platformEnv.isNativeIOS &&
            screens[0] === EModalRoutes.DAppConnectionModal &&
            screens[1] ===
              EDAppConnectionModal.WalletConnectSessionProposalModal
          ) {
            rootRoute = ERootRoutes.WalletConnectApproval;
          }
          const routeNames = [rootRoute, ...screens];
          // WalletConnectRequestProxy stuffs the SDK's verifyContext into
          // request.data so that no extra plumbing through each chain
          // provider is needed; hoist it back out so the modal sees it as a
          // first-class field instead of digging through the RPC data.
          const walletConnectData = request.isWalletConnectRequest
            ? (request.data as
                | {
                    walletConnectVerifyContext?: Verify.Context;
                    walletConnectDisplayOrigin?: string;
                    walletConnectTopic?: string;
                  }
                | undefined)
            : undefined;
          const $sourceInfo: IDappSourceInfo = {
            id,
            origin: request.origin,
            displayOrigin: request.isWalletConnectRequest
              ? (walletConnectData?.walletConnectDisplayOrigin ?? '')
              : undefined,
            hostname: uriUtils.getHostNameFromUrl({ url: request.origin }),
            scope: request.scope,
            data: request.data as any,
            isWalletConnectRequest: !!request.isWalletConnectRequest,
            walletConnectTopic: walletConnectData?.walletConnectTopic,
            walletConnectVerifyContext:
              walletConnectData?.walletConnectVerifyContext,
          };

          this.existingWindowOrigin = request.origin;

          const routeParams = {
            // stringify required, nested object not working with Ext route linking
            query: JSON.stringify(
              {
                $sourceInfo,
                ...params,
                _$t: Date.now(),
              },
              (key, value) =>
                // eslint-disable-next-line @typescript-eslint/no-unsafe-return
                typeof value === 'bigint' ? value.toString() : value,
            ),
          };

          const modalParams = buildModalRouteParams({
            screens: routeNames,
            routeParams,
          });

          ensureSerializable(modalParams);

          void this._openModalByRouteParamsDebounced({
            routeNames,
            routeParams,
            modalParams,
            // Without this the request can never settle when the push itself
            // fails (chrome.windows.create rejected, or openSidePanel throwing
            // because the panel closed inside the debounce window). The
            // debounced call returns undefined to this caller and invokes on a
            // later timer, so its rejection is unreachable from here — the
            // callback has to be handed down. Left unsettled, `finally` never
            // runs and existingWindowOrigin stays set, which now also gates
            // user-visible update UI.
            //
            // Goes through servicePromise rather than the raw `reject` so the
            // registration is removed too; rejecting the promise directly would
            // settle the caller but leave the entry dangling until the
            // 30-minute expiry sweep re-rejects an already-settled promise.
            onError: (error) => {
              void this.backgroundApi.servicePromise.rejectCallback({
                id,
                error,
              });
            },
          });
        });
      } finally {
        this.existingWindowId = null;
        this.existingWindowOrigin = null;
      }
    });
  }

  _openModalByRouteParams = async ({
    modalParams,
    routeParams,
    routeNames,
    onError,
  }: {
    routeNames: any[];
    routeParams: { query: string };
    modalParams: { screen: any; params: any };
    onError?: (error: unknown) => void;
  }) => {
    try {
      await this._doOpenModalByRouteParams({
        modalParams,
        routeParams,
        routeNames,
      });
    } catch (error) {
      // Surface the failure to the waiting request instead of leaving it (and
      // the pending-approval bookkeeping) hanging until the 30-minute sweep.
      if (onError) {
        onError(error);
        return;
      }
      throw error;
    }
  };

  _doOpenModalByRouteParams = async ({
    modalParams,
    routeParams,
    routeNames,
  }: {
    routeNames: any[];
    routeParams: { query: string };
    modalParams: { screen: any; params: any };
  }) => {
    if (platformEnv.isExtension) {
      if (sidePanelState.isOpen || platformEnv.isExtensionUiSidePanel) {
        await extUtils.openSidePanel({
          routes: routeNames,
          params: routeParams,
          modalParams,
        });
      } else {
        // check packages/kit/src/routes/config/getStateFromPath.ext.ts for Ext hash route
        const extensionWindow = await extUtils.openStandaloneWindow({
          routes: routeNames,
          params: routeParams,
        });
        this.existingWindowId = extensionWindow.id;
      }
    } else if (appGlobals.$navigationRef?.current) {
      if (
        platformEnv.isNative &&
        (routeNames[0] === ERootRoutes.Modal ||
          routeNames[0] === ERootRoutes.iOSFullScreen ||
          routeNames[0] === ERootRoutes.WalletConnectApproval) &&
        routeNames[1] === EModalRoutes.DAppConnectionModal &&
        routeNames[2] === EDAppConnectionModal.WalletConnectSessionProposalModal
      ) {
        // Progress dismissal is best-effort. A ready
        // navigation ref must not depend on the background relay's React
        // effect having mounted.
        void Promise.resolve()
          .then(() =>
            appEventBus.emit(
              EAppEventBusNames.WalletConnectCloseConnectionProgress,
              undefined,
            ),
          )
          .catch(() => undefined);
      }
      const doOpenModal = () => {
        const navigation = appGlobals.$navigationRef.current;
        // A request in a confirmation sheet gets a sheet of its own: navigating would reuse the sheet on top, such as
        // the wallet's own confirmation, and push the site's request into it.
        if (modalParams.screen === ERootRoutes.ConfirmSheet) {
          navigation?.dispatch({
            type: 'PUSH',
            payload: { name: modalParams.screen, params: modalParams.params },
          });
          return;
        }
        navigation?.navigate(modalParams.screen, modalParams.params);
      };
      console.log('modalParams: ', modalParams);
      // TODO remove timeout after dapp request queue implemented.
      doOpenModal();
    } else {
      // Relay to the main runtime when navigation belongs to another JS heap.
      appEventBus.emit(EAppEventBusNames.NavigateModalFromBackgroundThread, {
        screen: modalParams.screen,
        params: modalParams.params,
      });
    }
  };

  _openModalByRouteParamsDebounced = debounce(
    this._openModalByRouteParams,
    800,
    {
      leading: false,
      trailing: true,
    },
  );

  // True from the moment a DApp approval is queued — set before the debounced
  // modal push and cleared when the request settles — so it already reads true
  // in the window before the modal actually appears.
  @backgroundMethod()
  async hasPendingDappRequest(): Promise<boolean> {
    return !!this.existingWindowOrigin;
  }

  // Public so provider APIs that queue connect requests on their own
  // semaphore (e.g. eth_requestAccounts) can surface the pending approval
  // window before the queued call ever reaches openModal. Focusing requires
  // the caller's origin to own the pending window — surfacing DApp A's
  // approval window on DApp B's connect click invites approving the wrong
  // origin; cross-origin requests just stay queued until their own modal
  // window is created.
  tryOpenExistingExtensionWindow({ origin }: { origin?: string | null } = {}) {
    if (
      platformEnv.isExtension &&
      this.existingWindowId &&
      origin &&
      origin === this.existingWindowOrigin
    ) {
      extUtils.focusExistWindow({ windowId: this.existingWindowId });
    }
  }

  @backgroundMethod()
  async openConnectionModal(
    request: IJsBridgeMessagePayload,
    params?: Record<string, any>,
  ) {
    const result = await this.openModal({
      request,
      screens: [
        EModalRoutes.DAppConnectionModal,
        EDAppConnectionModal.ConnectionModal,
      ],
      params,
      fullScreen: true,
    });

    return result;
  }

  @backgroundMethod()
  async openRiskWhiteListModal(request: IJsBridgeMessagePayload) {
    const result = await this.openModal({
      request,
      screens: [
        EModalRoutes.DAppConnectionModal,
        EDAppConnectionModal.RiskWhiteListModal,
      ],
      params: {
        url: request.origin,
      },
      fullScreen: false,
    });
    return result;
  }

  @backgroundMethod()
  async openClipboardPermissionModal(
    request: IJsBridgeMessagePayload,
    clipboardType: 'read' | 'write',
    textToWrite?: string,
  ) {
    // Store sensitive text in memory map instead of passing through
    // openModal params, which get logged by dappOpenModal logger and console.log
    let textNonce: string | undefined;
    if (textToWrite !== undefined) {
      textNonce = generateUUID();
      this.clipboardTextStore.set(textNonce, textToWrite);
    }

    try {
      const result = await this.openModal({
        request,
        screens: [
          EModalRoutes.DAppConnectionModal,
          EDAppConnectionModal.ClipboardPermissionModal,
        ],
        params: {
          clipboardType,
          ...(textNonce ? { textNonce } : {}),
        },
        fullScreen: false,
      });
      return result;
    } finally {
      if (textNonce) {
        this.clipboardTextStore.delete(textNonce);
      }
    }
  }

  @backgroundMethod()
  async getClipboardTextToWrite(nonce: string) {
    return this.clipboardTextStore.get(nonce);
  }

  private sweepExpiredDeriveContextHashEntries(now: number) {
    const ttl = ServiceDApp.DERIVE_CONTEXT_HASH_TTL_MS;
    for (const [k, v] of this.deriveContextHashStore) {
      if (v.createdAt + ttl < now) {
        this.deriveContextHashStore.delete(k);
      }
    }
  }

  @backgroundMethod()
  async stageDeriveContextHashRequest(payload: {
    accountId: string;
    networkId: string;
    walletId: string;
    address: string;
    appName: string;
    context: string;
  }): Promise<string> {
    const now = Date.now();
    this.sweepExpiredDeriveContextHashEntries(now);
    const nonce = generateUUID();
    this.deriveContextHashStore.set(nonce, { ...payload, createdAt: now });
    return nonce;
  }

  private peekDeriveContextHashInternal(nonce: string) {
    const entry = this.deriveContextHashStore.get(nonce);
    if (!entry) return null;
    if (entry.createdAt + ServiceDApp.DERIVE_CONTEXT_HASH_TTL_MS < Date.now()) {
      this.deriveContextHashStore.delete(nonce);
      return null;
    }
    return entry;
  }

  // Display-only: the renderer cannot influence which (accountId, networkId)
  // executeDeriveContextHash signs against — those stay pinned in the staged
  // entry. Exposing accountId here just lets the modal render the standard
  // network/account selector components instead of a raw address string.
  @backgroundMethod()
  async peekDeriveContextHashRequest(nonce: string) {
    const entry = this.peekDeriveContextHashInternal(nonce);
    if (!entry) return null;
    return {
      appName: entry.appName,
      context: entry.context,
      address: entry.address,
      networkId: entry.networkId,
      accountId: entry.accountId,
    };
  }

  @backgroundMethod()
  async completeDeriveContextHashRequest(nonce: string) {
    this.deriveContextHashStore.delete(nonce);
  }

  @backgroundMethod()
  async openDeriveContextHashModal({
    request,
    nonce,
  }: {
    request: IJsBridgeMessagePayload;
    nonce: string;
  }): Promise<string> {
    return this.openModal({
      request,
      screens: [
        EModalRoutes.DAppConnectionModal,
        EDAppConnectionModal.DeriveContextHashModal,
      ],
      params: { nonce },
      fullScreen: !platformEnv.isNativeIOS,
    }) as Promise<string>;
  }

  @backgroundMethod()
  async executeDeriveContextHash({
    nonce,
  }: {
    nonce: string;
  }): Promise<string> {
    const entry = this.peekDeriveContextHashInternal(nonce);
    if (!entry) {
      throw web3Errors.provider.custom({
        code: -32_000,
        message:
          'deriveContextHash request expired, please retry from the site',
      });
    }
    const { accountId, networkId, appName, context } = entry;

    const canonicalNetworkName = canonicalizeBtcNetworkId(networkId);

    const vault = await vaultFactory.getVault({ networkId, accountId });
    const account = await vault.getAccount();
    const connectedPubkey = account.pub;
    if (!connectedPubkey) {
      throw new OneKeyLocalError(
        'Connected BTC account is missing a public key',
      );
    }

    // Password-prompt cancel throws PasswordPromptDialogCancel; the modal
    // treats it as a sub-prompt cancel and leaves the staged entry for retry.
    const { password, deviceParams } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
      });

    const derive = () =>
      vault.keyring.deriveContextHash({
        password,
        deviceParams,
        appName,
        canonicalNetworkName,
        connectedPubkey,
        context,
      });
    let result: string | undefined;
    if (deviceParams) {
      // Keep the secret out of the processing wrapper's completion log.
      await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
        async () => {
          result = await derive();
        },
        {
          deviceParams,
          debugMethodName: 'serviceDApp.executeDeriveContextHash',
        },
      );
    } else {
      result = await derive();
    }
    if (result === undefined) {
      throw new OneKeyLocalError('Context hash derivation returned no result');
    }

    // Consume only on success so the user can retry after a derivation error.
    await this.completeDeriveContextHashRequest(nonce);
    return result;
  }

  // The new confirm page opens in its own sheet on iPhone and Android, behind the dev setting for now. Android tablets
  // keep the modal: the main runtime moves the request back (navigateModalFromBackground), as only it can tell them.
  async shouldOpenInConfirmSheet() {
    const hasConfirmSheet =
      (platformEnv.isNativeIOS && !platformEnv.isNativeIOSPad) ||
      platformEnv.isNativeAndroid;
    if (!hasConfirmSheet) {
      return false;
    }
    const devSettings = await devSettingsPersistAtom.get();
    return Boolean(
      devSettings.enabled && devSettings.settings?.newConfirmLayout,
    );
  }

  @backgroundMethod()
  async openSignMessageModal({
    request,
    unsignedMessage,
    accountId,
    networkId,
    walletInternalSign,
    skipBackupCheck,
  }: {
    request: IJsBridgeMessagePayload;
    unsignedMessage: IUnsignedMessage;
    accountId: string;
    networkId: string;
    walletInternalSign?: boolean;
    skipBackupCheck?: boolean;
  }) {
    if (!accountId || !networkId) {
      throw new OneKeyLocalError('accountId and networkId required');
    }
    if (networkUtils.isBTCNetwork(networkId) && 'message' in unsignedMessage)
      assertNoHardwareCloudSyncSigningRequest(unsignedMessage.message);
    return this.openModal({
      request,
      screens: [
        EModalRoutes.SignatureConfirmModal,
        EModalSignatureConfirmRoutes.MessageConfirmFromDApp,
      ],
      params: {
        unsignedMessage,
        accountId,
        networkId,
        walletInternalSign,
        skipBackupCheck,
      },
      fullScreen: !platformEnv.isNativeIOS,
      inConfirmSheet: await this.shouldOpenInConfirmSheet(),
    });
  }

  @backgroundMethod()
  async openSignAndSendTransactionModal({
    request,
    encodedTx,
    accountId,
    networkId,
    transfersInfo,
    signOnly,
  }: {
    request: IJsBridgeMessagePayload;
    encodedTx: IEncodedTx;
    accountId: string;
    networkId: string;
    transfersInfo?: ITransferInfo[];
    signOnly?: boolean;
  }): Promise<ISignedTxPro> {
    return this.openModal({
      request,
      screens: [
        EModalRoutes.SignatureConfirmModal,
        EModalSignatureConfirmRoutes.TxConfirmFromDApp,
      ],
      params: {
        encodedTx,
        transfersInfo,
        accountId,
        networkId,
        signOnly,
      },
      fullScreen: true,
      inConfirmSheet: await this.shouldOpenInConfirmSheet(),
    }) as Promise<ISignedTxPro>;
  }

  @backgroundMethod()
  async openBatchTxConfirmModal({
    request,
    accountId,
    networkId,
    batchId,
  }: {
    request: IJsBridgeMessagePayload;
    accountId: string;
    networkId: string;
    batchId: string;
  }): Promise<string[]> {
    return this.openModal({
      request,
      screens: [
        EModalRoutes.SignatureConfirmModal,
        EModalSignatureConfirmRoutes.BatchTxConfirmFromDApp,
      ],
      params: {
        accountId,
        networkId,
        batchId,
      },
      fullScreen: true,
      // On a phone with the new layout, in the confirm sheet as a site's other requests (T2.10).
      inConfirmSheet: await this.shouldOpenInConfirmSheet(),
    }) as Promise<string[]>;
  }

  @backgroundMethod()
  async openAddCustomNetworkModal({
    request,
    params,
  }: {
    request: IJsBridgeMessagePayload;
    params: IAddEthereumChainParameter;
  }): Promise<IServerNetwork> {
    return this.openModal({
      request,
      screens: [
        EModalRoutes.DAppConnectionModal,
        EDAppConnectionModal.AddCustomNetworkModal,
      ],
      params: {
        networkInfo: params,
      },
      fullScreen: true,
    }) as Promise<IServerNetwork>;
  }

  @backgroundMethod()
  async openAddCustomTokenModal({
    request,
    ...params
  }: {
    request: IJsBridgeMessagePayload;
    token?: IAccountToken;
    walletId: string;
    isOthersWallet?: boolean;
    indexedAccountId?: string;
    accountId: string;
    networkId: string;
    deriveType: IAccountDeriveTypes;
    onSuccess?: () => void;
  }) {
    return this.openModal({
      request,
      screens: [
        EModalRoutes.DAppConnectionModal,
        EDAppConnectionModal.AddCustomTokenModal,
      ],
      params: {
        ...params,
      },
      fullScreen: true,
    }) as Promise<IServerNetwork>;
  }

  // connection allowance
  @backgroundMethod()
  async getAccountSelectorNum(params: IGetDAppAccountInfoParams) {
    const { storageType, networkImpls } = getQueryDAppAccountParams(params);
    return this.backgroundApi.simpleDb.dappConnection.getAccountSelectorNum(
      params.origin,
      networkImpls,
      storageType,
      params.walletConnectTopic,
    );
  }

  @backgroundMethod()
  async saveConnectionSession({
    origin,
    displayOrigin,
    accountsInfo,
    storageType,
    walletConnectTopic,
  }: {
    origin: string;
    displayOrigin?: string;
    accountsInfo: IConnectionAccountInfo[];
    storageType: IConnectionStorageType;
    walletConnectTopic?: string;
  }) {
    if (storageType === 'walletConnect' && !walletConnectTopic) {
      throw new OneKeyLocalError('walletConnectTopic is required');
    }
    const { simpleDb, serviceDiscovery } = this.backgroundApi;
    const iconOrigin =
      storageType === 'walletConnect' ? (displayOrigin ?? '') : origin;
    await simpleDb.dappConnection.upsertConnection({
      origin,
      displayOrigin,
      accountsInfo,
      imageURL: iconOrigin
        ? await serviceDiscovery.buildWebsiteIconUrl(iconOrigin, 128)
        : '',
      storageType,
      walletConnectTopic,
    });
    appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined);
    await this.backgroundApi.serviceSignature.addConnectedSite({
      url: origin,
      items: accountsInfo.map((i) => ({
        networkId: i.networkId ?? '',
        address: i.address,
      })),
    });
    if (storageType === 'walletConnect') return;
    void this.syncDappAccountIfPrimaryMode({ origin });
    // If alignPrimaryAccountMode is AlwaysUsePrimaryAccount,
    // we need to notify the dapp accounts changed after connected
    setTimeout(() => {
      void this.notifyDAppAccountsChangedAfterConnected({ origin });
    }, 300);
  }

  @backgroundMethod()
  async recordConnectionSelectionIntent({
    accountSelectorNum,
    origin,
    selectedAccount,
  }: {
    accountSelectorNum: number;
    origin: string;
    selectedAccount: IAccountSelectorSelectedAccount;
  }) {
    return recordAccountSelectorSelectionIntent(
      {
        sceneName: EAccountSelectorSceneName.discover,
        sceneUrl: origin,
        num: accountSelectorNum,
      },
      selectedAccount,
    );
  }

  private async isConnectionApprovalAccountAvailable(
    accountInfo: IConnectionAccountInfo,
  ) {
    if (!accountInfo.networkId) {
      return false;
    }
    try {
      const account = await this.backgroundApi.serviceAccount.getAccount({
        accountId: accountInfo.accountId,
        networkId: accountInfo.networkId,
      });
      const addressMatches = networkUtils.isEvmNetwork({
        networkId: accountInfo.networkId,
      })
        ? account.address.toLowerCase() === accountInfo.address.toLowerCase()
        : account.address === accountInfo.address;
      return account.id === accountInfo.accountId && addressMatches;
    } catch {
      return false;
    }
  }

  @backgroundMethod()
  async approveConnectionSession({
    accountInfo,
    accountSelectorNum,
    approvalId,
    expectedSelectedAccount,
    mode,
    origin,
    preselectKeylessProvider,
    requestId,
  }: {
    accountInfo: IConnectionAccountInfo;
    accountSelectorNum: number;
    approvalId: string;
    expectedSelectedAccount: IAccountSelectorSelectedAccount;
    mode: 'save' | 'update';
    origin: string;
    preselectKeylessProvider?: EOAuthSocialLoginProvider;
    requestId: number | string;
  }): Promise<{
    approved: boolean;
    reason?: 'request-settled' | 'selection-changed';
  }> {
    const persistenceScope = {
      sceneName: EAccountSelectorSceneName.discover,
      sceneUrl: origin,
      num: accountSelectorNum,
    };
    const homeWriteIntentEpoch = getAccountSelectorWriteIntentEpoch({
      sceneName: EAccountSelectorSceneName.home,
      num: 0,
    });
    // Capture before the first await: an account-changing intent arriving while
    // the icon request is pending belongs to this approval's cancellation window.
    if (!getAccountSelectorLatestSelectionIntent(persistenceScope)) {
      // Establish an identity baseline before the first await, even if the
      // renderer's first autosave has not reached background yet.
      recordAccountSelectorSelectionIntent(
        persistenceScope,
        expectedSelectedAccount,
      );
    }
    const approvalEpoch = getAccountSelectorWriteIntentEpoch(persistenceScope);
    const matchesLatestSelectionIntent = () => {
      const latestSelectionIntent =
        getAccountSelectorLatestSelectionIntent(persistenceScope);
      return (
        !latestSelectionIntent ||
        areAccountSelectorActiveSelectionsEqual(
          latestSelectionIntent,
          expectedSelectedAccount,
        )
      );
    };
    const isApprovalCurrent = () =>
      getAccountSelectorWriteIntentEpoch(persistenceScope) === approvalEpoch &&
      matchesLatestSelectionIntent() &&
      !this.invalidatedConnectionApprovalIds.has(approvalId) &&
      this.backgroundApi.servicePromise.hasCallback(requestId);
    let approvalResult: {
      approved: boolean;
      reason?: 'request-settled' | 'selection-changed';
    };
    try {
      const imageURL =
        mode === 'save'
          ? await this.backgroundApi.serviceDiscovery.buildWebsiteIconUrl(
              origin,
              128,
            )
          : undefined;
      approvalResult = await runAccountSelectorPersistenceExclusive(
        async (lockToken) => {
          // Discover selections are intentionally ephemeral. The renderer's
          // click snapshot establishes the initial intent; any later selector
          // save intent or account observation invalidates it in background.
          if (!isApprovalCurrent()) {
            return {
              approved: false,
              reason: 'selection-changed' as const,
            };
          }

          let homeAccountAlignment: IHomeAccountApprovalAlignment | undefined;
          const restoreHomeAccountAlignment = async () => {
            if (!homeAccountAlignment) {
              return;
            }
            await this.backgroundApi.simpleDb.accountSelector.restoreSelectedAccountIfCurrent(
              {
                expectedSelectedAccount: homeAccountAlignment.selectedAccount,
                expectedWriteIntentEpoch: homeAccountAlignment.writeIntentEpoch,
                previousSelectedAccount:
                  homeAccountAlignment.previousSelectedAccount,
                sceneName: EAccountSelectorSceneName.home,
                num: 0,
              },
              lockToken,
            );
            void this.setIsAlignPrimaryAccountProcessing({
              processing: false,
            });
          };
          const transaction = await this.backgroundApi.simpleDb.dappConnection
            .commitConnectionApproval({
              accountInfo,
              accountSelectorNum,
              afterPublish: () => {
                if (!isApprovalCurrent()) {
                  return false;
                }
                return this.backgroundApi.servicePromise.resolveCallbackSync({
                  id: requestId,
                  data: accountInfo,
                });
              },
              beforePublish: async (connectedAccountInfos) => {
                if (
                  !isApprovalCurrent() ||
                  !(await this.isConnectionApprovalAccountAvailable(
                    accountInfo,
                  ))
                ) {
                  return false;
                }
                const finalizeApproval = async () => {
                  if (!isApprovalCurrent()) {
                    return false;
                  }
                  const accountAvailable =
                    await this.isConnectionApprovalAccountAvailable(
                      accountInfo,
                    );
                  // Drain cancellation messages that reached the background
                  // while the final account lookup was in flight. After this
                  // task boundary, the guard, cache publish, and callback
                  // resolution run without another asynchronous gap.
                  await new Promise<void>((resolve) => {
                    setTimeout(resolve, 0);
                  });
                  return accountAvailable && isApprovalCurrent();
                };
                if (mode === 'save' || preselectKeylessProvider) {
                  return this.syncDappAccountIfPrimaryModeInternal({
                    accountSelectorPersistenceLockToken: lockToken,
                    connectedAccountInfos,
                    expectedHomeWriteIntentEpoch: homeWriteIntentEpoch,
                    finalizeApproval,
                    onHomeSelectionPersisted: (alignment) => {
                      homeAccountAlignment = alignment;
                    },
                    origin,
                    shouldContinue: isApprovalCurrent,
                  });
                }
                return finalizeApproval();
              },
              imageURL,
              mode,
              origin,
              shouldCommit: isApprovalCurrent,
              storageType: 'injectedProvider',
            })
            .catch(async (error: unknown) => {
              await restoreHomeAccountAlignment();
              throw error;
            });
          if (!transaction.committed) {
            await restoreHomeAccountAlignment();
            return {
              approved: false,
              reason: this.backgroundApi.servicePromise.hasCallback(requestId)
                ? ('selection-changed' as const)
                : ('request-settled' as const),
            };
          }
          if (homeAccountAlignment) {
            try {
              appEventBus.emit(EAppEventBusNames.SyncDappAccountToHomeAccount, {
                expectedSelectedAccount:
                  homeAccountAlignment.expectedSelectedAccount,
                selectedAccount: homeAccountAlignment.selectedAccount,
              });
            } catch {
              // Persistence succeeded; event delivery remains best-effort.
            }
            setTimeout(() => {
              void this.setIsAlignPrimaryAccountProcessing({
                processing: false,
              });
            }, 200);
          }
          return { approved: true };
        },
      );
    } finally {
      const invalidationTimer =
        this.connectionApprovalInvalidationTimers.get(approvalId);
      if (invalidationTimer) {
        clearTimeout(invalidationTimer);
        this.connectionApprovalInvalidationTimers.delete(approvalId);
      }
      this.invalidatedConnectionApprovalIds.delete(approvalId);
    }

    if (!approvalResult.approved) {
      return approvalResult;
    }
    if (mode === 'save') {
      try {
        appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined);
      } catch {
        // Approval is already resolved; observer failures cannot change it.
      }
      setTimeout(() => {
        void this.notifyDAppAccountsChangedAfterConnected({ origin }).catch(
          () => undefined,
        );
      }, 300);
    }
    void this.backgroundApi.serviceSignature
      .addConnectedSite({
        url: origin,
        items: [
          {
            networkId: accountInfo.networkId ?? '',
            address: accountInfo.address,
          },
        ],
      })
      .catch(() => undefined);
    return approvalResult;
  }

  @backgroundMethod()
  async invalidateConnectionApproval({ approvalId }: { approvalId: string }) {
    this.invalidatedConnectionApprovalIds.add(approvalId);
    const previousTimer =
      this.connectionApprovalInvalidationTimers.get(approvalId);
    if (previousTimer) {
      clearTimeout(previousTimer);
    }
    const timer = setTimeout(() => {
      this.invalidatedConnectionApprovalIds.delete(approvalId);
      this.connectionApprovalInvalidationTimers.delete(approvalId);
    }, ServiceDApp.CONNECTION_APPROVAL_INVALIDATION_TTL_MS);
    this.connectionApprovalInvalidationTimers.set(approvalId, timer);
  }

  @backgroundMethod()
  async updateConnectionSession(params: {
    origin: string;
    walletConnectTopic?: string;
    accountSelectorNum: number;
    updatedAccountInfo: IConnectionAccountInfo;
    storageType: IConnectionStorageType;
  }) {
    const {
      origin,
      walletConnectTopic,
      accountSelectorNum,
      updatedAccountInfo,
      storageType,
    } = params;
    if (storageType === 'walletConnect') {
      await this.updateWalletConnectSession(params);
    }
    await this.backgroundApi.simpleDb.dappConnection.updateConnectionAccountInfo(
      {
        origin,
        accountSelectorNum,
        updatedAccountInfo,
        storageType,
        walletConnectTopic,
      },
    );
    await this.backgroundApi.serviceSignature.addConnectedSite({
      url: origin,
      items: [
        {
          networkId: updatedAccountInfo.networkId ?? '',
          address: updatedAccountInfo.address,
        },
      ],
    });
  }

  @backgroundMethod()
  async updateWalletConnectSession({
    walletConnectTopic,
    accountSelectorNum,
    updatedAccountInfo,
  }: {
    origin: string;
    walletConnectTopic?: string;
    accountSelectorNum: number;
    updatedAccountInfo: IConnectionAccountInfo;
    storageType: IConnectionStorageType;
  }) {
    if (!walletConnectTopic) {
      throw new OneKeyLocalError('WalletConnect topic is required');
    }
    const connectionItem =
      await this.backgroundApi.simpleDb.dappConnection.getWalletConnectConnection(
        walletConnectTopic,
      );
    if (connectionItem && connectionItem.walletConnectTopic) {
      const updatedConnectionMap = {
        ...connectionItem.connectionMap,
        [accountSelectorNum]: updatedAccountInfo,
      };
      console.log('===>updatedConnectionMap: ', updatedConnectionMap);
      await this.backgroundApi.serviceWalletConnect.updateNamespaceAndSession(
        connectionItem.walletConnectTopic,
        Object.values(updatedConnectionMap),
      );
    }
  }

  @backgroundMethod()
  async disconnectWebsite({
    origin,
    storageType,
    walletConnectTopic,
    beforeConnect = false,
    entry,
  }: {
    origin: string;
    storageType: IConnectionStorageType;
    walletConnectTopic?: string;
    beforeConnect?: boolean;
    entry?: 'Browser' | 'SettingModal' | 'ExtPanel' | 'ExtFloatingTrigger';
  }) {
    const { simpleDb, serviceWalletConnect } = this.backgroundApi;
    // disconnect walletConnect
    if (storageType === 'walletConnect') {
      if (!walletConnectTopic) {
        throw new OneKeyLocalError('WalletConnect topic is required');
      }
      try {
        await serviceWalletConnect.walletConnectDisconnect(walletConnectTopic);
      } catch (e) {
        // The SDK may already have removed the session after a peer delete.
        console.error('wallet connect disconnect error: ', e);
      }
    }
    await simpleDb.dappConnection.deleteConnection(
      origin,
      storageType,
      walletConnectTopic,
    );
    appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined);
    if (!beforeConnect && storageType === 'injectedProvider') {
      await this.backgroundApi.serviceDApp.notifyDAppAccountsChanged(origin);
    }
    if (entry) {
      defaultLogger.discovery.dapp.disconnect({
        dappDomain: origin,
        disconnectType:
          storageType === 'walletConnect' ? 'WalletConnect' : 'Injected',
        disconnectFrom: entry,
      });
    }
  }

  @backgroundMethod()
  async disconnectAllWebsites() {
    await this.backgroundApi.serviceWalletConnect.disconnectAllSessions();
    await this.backgroundApi.simpleDb.dappConnection.clearRawData();
    appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined);
  }

  @backgroundMethod()
  async notifyDAppAccountsChangedAfterConnected({
    origin,
  }: {
    origin: string;
  }) {
    const currentSettings = await settingsPersistAtom.get();
    if (
      currentSettings.alignPrimaryAccountMode !==
      EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
    ) {
      return;
    }
    void this.notifyDAppAccountsChanged(origin);
  }

  @backgroundMethod()
  async getConnectedAccountsInfo({
    origin,
    scope,
    isWalletConnectRequest,
    walletConnectTopic,
    options,
  }: IGetDAppAccountInfoParams) {
    const { storageType, networkImpls } = getQueryDAppAccountParams({
      origin,
      scope,
      isWalletConnectRequest,
      walletConnectTopic,
      options,
    });
    const shouldAlignPrimaryAccount = await this.shouldAlignPrimaryAccount({
      origin,
      storageType,
    });
    const allAccountsInfo = [];
    for (const networkImpl of networkImpls) {
      const accountsInfo =
        await this.backgroundApi.simpleDb.dappConnection.findAccountsInfoByOriginAndScope(
          origin,
          storageType,
          networkImpl,
          walletConnectTopic,
        );
      if (Array.isArray(accountsInfo) && accountsInfo.length) {
        if (shouldAlignPrimaryAccount) {
          const accountInfo = await this.alignPrimaryAccountToHomeAccount({
            origin,
            connectedAccountInfo: accountsInfo[0],
            storageType: isWalletConnectRequest
              ? 'walletConnect'
              : 'injectedProvider',
          });
          if (accountInfo) {
            allAccountsInfo.push(accountInfo);
          }
        } else {
          allAccountsInfo.push(...accountsInfo);
        }
      }
    }
    if (!allAccountsInfo.length) {
      return null;
    }

    return allAccountsInfo;
  }

  @backgroundMethod()
  async getConnectedAccounts(params: IGetDAppAccountInfoParams) {
    const accountsInfo = await this.getConnectedAccountsInfo(params);
    if (!accountsInfo) return null;
    const result = await Promise.all(
      accountsInfo.map(async (accountInfo) => {
        const { accountId, networkId } = accountInfo;
        try {
          const account = await this.backgroundApi.serviceAccount.getAccount({
            accountId,
            networkId: networkId || '',
          });
          return {
            account,
            accountInfo,
          };
        } catch (e) {
          console.error('getConnectedAccounts', e);
          return null;
        }
      }),
    );
    const finalAccountsInfo = result.filter(Boolean);
    if (finalAccountsInfo.length !== accountsInfo.length) {
      console.log('getConnectedAccounts: ===> some accounts not found');
      return null;
    }
    return finalAccountsInfo;
  }

  @backgroundMethod()
  async dAppGetConnectedAccountsInfo(
    request: IJsBridgeMessagePayload,
  ): Promise<IConnectedAccountInfo[] | null> {
    if (!request.origin) {
      throw web3Errors.provider.unauthorized('origin is required');
    }
    const accountsInfo = await this.getConnectedAccounts({
      origin: request.origin ?? '',
      scope: request.scope,
      isWalletConnectRequest: request.isWalletConnectRequest,
      walletConnectTopic: request.isWalletConnectRequest
        ? (request.data as { walletConnectTopic?: string } | undefined)
            ?.walletConnectTopic
        : undefined,
    });
    if (
      !accountsInfo ||
      (Array.isArray(accountsInfo) && !accountsInfo.length)
    ) {
      return null;
    }
    return accountsInfo;
  }

  @backgroundMethod()
  async findInjectedAccountByOrigin(origin: string) {
    const result =
      await this.backgroundApi.simpleDb.dappConnection.findInjectedAccountsInfoByOrigin(
        origin,
      );
    if (!result) {
      return null;
    }
    return Promise.all(
      result.map(async (accountInfo) => {
        const impls = networkUtils.isBTCNetwork(accountInfo.networkId)
          ? [IMPL_BTC, IMPL_TBTC]
          : [accountInfo.networkImpl];
        const { networkIds } =
          await this.backgroundApi.serviceNetwork.getNetworkIdsByImpls({
            impls,
          });
        return { ...accountInfo, availableNetworkIds: networkIds };
      }),
    );
  }

  @backgroundMethod()
  async isOriginAuthorizedKeylessProvider({
    origin,
    provider,
    scope,
  }: {
    origin: string;
    provider: EOAuthSocialLoginProvider;
    scope?: IInjectedProviderNamesStrings;
  }): Promise<boolean> {
    // Fetch in parallel — the two reads are independent and this function
    // runs inside the provider semaphore, so cutting one RTT keeps the
    // hot path snappier for keyless-aware dApps.
    const [connected, keyless] = await Promise.all([
      this.findInjectedAccountByOrigin(origin),
      this.backgroundApi.serviceAccount.getKeylessWallet(),
    ]);
    if (!connected?.length) return false;
    // Scope-filter so a Solana/Cosmos keyless authorization doesn't satisfy
    // an EVM eth_requestAccounts (origin-only lookup returns ALL scopes).
    // If a scope was provided but doesn't resolve to known impls, fail
    // closed rather than widening to all-scopes (an unknown scope must not
    // satisfy a request it can't be matched against).
    let candidates = connected;
    if (scope) {
      const impls = getNetworkImplsFromDappScope(scope);
      if (!impls?.length) return false;
      candidates = connected.filter((c) => impls.includes(c.networkImpl));
    }
    // Iterate (not connected[0]) — accountSelectorNum ordering is not
    // semantically meaningful; the keyless entry can sit at any index.
    const hasKeylessAuth = candidates.some(
      (c) =>
        c.walletId && accountUtils.isKeylessWallet({ walletId: c.walletId }),
    );
    if (!hasKeylessAuth) return false;
    return keyless?.keylessDetailsInfo?.keylessProvider === provider;
  }

  @backgroundMethod()
  async getAllConnectedList(): Promise<IConnectionItemWithStorageType[]> {
    const { simpleDb, serviceWalletConnect } = this.backgroundApi;
    const rawData = await simpleDb.dappConnection.getRawData();
    const injectedProviders: IConnectionItemWithStorageType[] = rawData?.data
      ?.injectedProvider
      ? Object.values(rawData.data.injectedProvider).map((i) => ({
          ...i,
          storageType: 'injectedProvider',
        }))
      : [];

    const activeSessions = await serviceWalletConnect.getActiveSessions();
    const activeSessionTopics = new Set(Object.keys(activeSessions ?? {}));

    let walletConnects: IConnectionItemWithStorageType[] = [];
    if (rawData?.data?.walletConnect) {
      await this.disconnectInactiveSessions(
        rawData.data.walletConnect,
        activeSessionTopics,
      );
      // Re-filter walletConnects to only retain active sessions
      walletConnects = Object.entries(rawData.data.walletConnect)
        .filter(([, value]) =>
          activeSessionTopics.has(value.walletConnectTopic ?? ''),
        )
        .map(([, value]) => ({ ...value, storageType: 'walletConnect' }));
    }

    // Combine all connected lists and build availableNetworksMap
    const allConnectedList = [...injectedProviders, ...walletConnects];
    for (const item of allConnectedList) {
      const networksMap: Record<string, { networkIds: string[] }> = {};
      for (const [num, accountInfo] of Object.entries(item.connectionMap)) {
        // build walletconnect networkIds
        if (item.walletConnectTopic) {
          const namespace =
            implToNamespaceMap[
              accountInfo.networkImpl as keyof typeof implToNamespaceMap
            ];
          const namespaces = activeSessions?.[item.walletConnectTopic ?? ''];
          if (namespaces) {
            const { requiredNamespaces, optionalNamespaces } = namespaces;
            const networkIds =
              await this.backgroundApi.serviceWalletConnect.getAvailableNetworkIdsForNamespace(
                requiredNamespaces,
                optionalNamespaces,
                namespace,
              );
            networksMap[num] = { networkIds };
          }
        } else {
          // build injected provider networkIds
          const { networkIds } =
            await this.backgroundApi.serviceNetwork.getNetworkIdsByImpls({
              impls: [accountInfo.networkImpl],
            });
          networksMap[num] = { networkIds };
        }
      }
      item.availableNetworksMap = networksMap;
    }
    const sortedList = allConnectedList.toSorted((a, b) => {
      const aTime = a.updatedAt ?? 0;
      const bTime = b.updatedAt ?? 0;
      return bTime - aTime;
    });
    return sortedList;
  }

  async disconnectInactiveSessions(
    walletConnectData: Record<string, IConnectionItem>,
    activeSessionTopics: Set<string>,
  ) {
    const disconnectPromises = Object.entries(walletConnectData)
      .filter(
        ([, value]) =>
          value.walletConnectTopic &&
          !activeSessionTopics.has(value.walletConnectTopic),
      )
      .map(([key, value]) =>
        this.disconnectWebsite({
          origin: value.origin,
          storageType: 'walletConnect',
          walletConnectTopic: value.walletConnectTopic,
        }).catch((error) =>
          console.error(`Failed to disconnect ${key}:`, error),
        ),
      );

    try {
      await Promise.all(disconnectPromises);
    } catch {
      // Errors have been individually handled in each disconnect operation, no further action is required here.
    }
  }

  @backgroundMethod()
  async getConnectedNetworks(request: IJsBridgeMessagePayload) {
    const accountsInfo = await this.getConnectedAccountsInfo({
      origin: request.origin ?? '',
      scope: request.scope,
      isWalletConnectRequest: request.isWalletConnectRequest,
      walletConnectTopic: request.isWalletConnectRequest
        ? (request.data as { walletConnectTopic?: string } | undefined)
            ?.walletConnectTopic
        : undefined,
    });
    if (!accountsInfo) {
      // console.log('getConnectedNetworks: ===> Network not found');
      return [];
    }
    const networkIds = accountsInfo.map(
      (accountInfo) => accountInfo.networkId || '',
    );
    const { networks } =
      await this.backgroundApi.serviceNetwork.getNetworksByIds({ networkIds });
    return networks;
  }

  @backgroundMethod()
  async switchConnectedNetwork(
    params: IGetDAppAccountInfoParams & {
      oldNetworkId?: string;
      newNetworkId: string;
    },
  ) {
    const { newNetworkId, oldNetworkId } = params;
    const containsNetwork =
      await this.backgroundApi.serviceNetwork.containsNetwork({
        networkId: newNetworkId,
      });
    if (!containsNetwork) {
      throw new OneKeyLocalError('Network not found');
    }
    const { shouldSwitchNetwork, isDifferentNetworkImpl } =
      await this.getSwitchNetworkInfo(params);
    if (!shouldSwitchNetwork) {
      return;
    }

    if (oldNetworkId) {
      await this.backgroundApi.serviceNetwork.updateRecentNetwork({
        networkId: oldNetworkId,
      });
    }

    const { storageType, networkImpls } = getQueryDAppAccountParams(params);
    const accountSelectorNum =
      await this.backgroundApi.simpleDb.dappConnection.getAccountSelectorNum(
        params.origin,
        networkImpls,
        storageType,
        params.walletConnectTopic,
      );
    const map =
      await this.backgroundApi.simpleDb.dappConnection.getAccountSelectorMap({
        sceneUrl: params.walletConnectTopic
          ? accountSelectorUtils.buildWalletConnectSceneUrl({
              topic: params.walletConnectTopic,
            })
          : params.origin,
      });
    const existSelectedAccount = map?.[accountSelectorNum];
    let updatedAccountInfo: IConnectionAccountInfo | null = null;
    if (existSelectedAccount) {
      const { selectedAccount, activeAccount } =
        await this.backgroundApi.serviceAccountSelector.buildActiveAccountInfoFromSelectedAccount(
          {
            selectedAccount: {
              ...existSelectedAccount,
              networkId: newNetworkId,
            },
          },
        );

      if (!activeAccount.account) {
        throw new OneKeyLocalError('Switch network failed, account not found');
      }

      updatedAccountInfo = {
        ...selectedAccount,
        accountId: activeAccount?.account.id,
        address: activeAccount?.account.address,
        networkImpl: activeAccount?.account.impl,
      };
    }
    const network = await this.backgroundApi.serviceNetwork.getNetwork({
      networkId: newNetworkId,
    });
    // update account info if network impl is different, tbtc !== btc
    if (isDifferentNetworkImpl && updatedAccountInfo) {
      await this.backgroundApi.simpleDb.dappConnection.updateConnectionAccountInfo(
        {
          origin: params.origin,
          accountSelectorNum,
          updatedAccountInfo,
          storageType,
          walletConnectTopic: params.walletConnectTopic,
        },
      );
    } else {
      await this.backgroundApi.simpleDb.dappConnection.updateNetworkId(
        params.origin,
        network.impl,
        newNetworkId,
        storageType,
        params.walletConnectTopic,
      );
    }

    setTimeout(() => {
      appEventBus.emit(EAppEventBusNames.DAppNetworkUpdate, {
        networkId: newNetworkId,
        sceneName: EAccountSelectorSceneName.discover,
        sceneUrl: params.walletConnectTopic
          ? accountSelectorUtils.buildWalletConnectSceneUrl({
              topic: params.walletConnectTopic,
            })
          : params.origin,
        num: accountSelectorNum,
      });
    }, 200);
  }

  @backgroundMethod()
  async getSwitchNetworkInfo(
    params: IGetDAppAccountInfoParams & {
      newNetworkId: string;
      oldNetworkId?: string;
    },
  ) {
    const { newNetworkId, oldNetworkId } = params;
    const accountsInfo = await this.getConnectedAccountsInfo(params);
    let shouldSwitchNetwork = false;
    let isDifferentNetworkImpl = false;
    if (
      !accountsInfo ||
      (Array.isArray(accountsInfo) && !accountsInfo.length)
    ) {
      return {
        shouldSwitchNetwork,
        isDifferentNetworkImpl,
      };
    }
    const newNetwork = await this.backgroundApi.serviceNetwork.getNetwork({
      networkId: newNetworkId,
    });
    for (const accountInfo of accountsInfo) {
      if (oldNetworkId) {
        // tbtc !== btc
        if (oldNetworkId === accountInfo.networkId) {
          shouldSwitchNetwork = accountInfo.networkId !== newNetworkId;
          isDifferentNetworkImpl = accountInfo.networkImpl !== newNetwork.impl;
        }
      } else if (accountInfo.networkId !== newNetworkId) {
        shouldSwitchNetwork = true;
      }
    }
    return {
      shouldSwitchNetwork,
      isDifferentNetworkImpl,
    };
  }

  @backgroundMethod()
  async getInjectProviderConnectedList() {
    const rawData =
      await this.backgroundApi.simpleDb.dappConnection.getRawData();
    if (!rawData?.data.injectedProvider) {
      return [];
    }
    return Object.values(rawData.data.injectedProvider);
  }

  // ext MV3: the background service worker can be evicted and restarted while a
  // dapp tab stays alive. On restart `backgroundApi.providers` is reset to just
  // `$private` (per-chain ProviderApis are lazy-loaded on demand), so a
  // wallet-initiated notifyDAppAccountsChanged/notifyDAppChainChanged could miss
  // a chain whose provider hasn't been re-loaded yet. Warm up the providers of
  // already-connected chains so notifications can reach them without waiting for
  // the dapp's next inbound RPC. Loading is deduped by providerApiLoadingCache,
  // so this never double-constructs against concurrent dapp traffic.
  @backgroundMethod()
  async warmupConnectedDappProviders() {
    const connectedList = await this.getInjectProviderConnectedList();
    const connectedImpls = new Set<string>();
    for (const item of connectedList) {
      Object.keys(item.networkImplMap ?? {}).forEach((impl) =>
        connectedImpls.add(impl),
      );
    }
    const scopesToWarmup = new Set<IInjectedProviderNames>();
    connectedImpls.forEach((impl) => {
      getScopeFromImpl({ impl }).forEach((scope) => {
        if (providerApiLoaders[scope as IInjectedProviderNames]) {
          scopesToWarmup.add(scope as IInjectedProviderNames);
        }
      });
    });
    await Promise.all(
      Array.from(scopesToWarmup).map((scope) =>
        this.backgroundApi.getProviderApi(scope).catch(() => undefined),
      ),
    );
  }

  @backgroundMethod()
  async removeDappConnectionAfterWalletRemove(params: { walletId: string }) {
    return this.backgroundApi.simpleDb.dappConnection.removeWallet(params);
  }

  @backgroundMethod()
  async removeDappConnectionAfterAccountRemove(params: {
    accountId?: string;
    indexedAccountId?: string;
  }) {
    return this.backgroundApi.simpleDb.dappConnection.removeAccount(params);
  }

  // notification
  @backgroundMethod()
  async notifyDAppAccountsChanged(targetOrigin: string) {
    // Only providers already loaded (a dapp has used that chain) need notifying;
    // un-loaded chains have no connected dapp session to update.
    Object.values(this.backgroundApi.providers).forEach((provider) => {
      if (!provider) {
        return;
      }
      provider.notifyDappAccountsChanged({
        send: this.backgroundApi.sendForProvider(provider.providerName),
        targetOrigin,
      });
    });
    return Promise.resolve();
  }

  @backgroundMethod()
  async notifyDAppChainChanged(targetOrigin: string) {
    Object.values(this.backgroundApi.providers).forEach((provider) => {
      if (!provider) {
        return;
      }
      try {
        provider.notifyDappChainChanged({
          send: this.backgroundApi.sendForProvider(provider.providerName),
          targetOrigin,
        });
      } catch {
        // ignore error
      }
    });
    return Promise.resolve();
  }

  @backgroundMethod()
  async notifyDAppAccountAndChainChangedWithCache({
    targetOrigin,
  }: {
    targetOrigin: string;
  }) {
    const skipNotifySites: Record<string, boolean> = {
      'https://wallet.keplr.app': true,
    };
    if (skipNotifySites[targetOrigin]) {
      return;
    }
    return this._notifyDAppAccountAndChainChangedWithCache(targetOrigin);
  }

  _notifyDAppAccountAndChainChangedWithCache = memoizee(
    async (targetOrigin: string) => {
      void this.notifyDAppAccountsChanged(targetOrigin);
      void this.notifyDAppChainChanged(targetOrigin);
    },
    {
      promise: true,
      // useDAppNotifyChanges has 800ms throttle delay, while PrivateProvider calls after 200ms when page loads
      // therefore we need a longer cache time here
      maxAge: timerUtils.getTimeDurationMs({ seconds: 2 }),
    },
  );

  @backgroundMethod()
  async notifyChainSwitchUIToDappSite(params: {
    targetOrigin: string;
    getNetworkName: ({ origin }: { origin: string }) => Promise<string>;
  }) {
    const privateProvider = this.backgroundApi.providers
      .$private as ProviderApiPrivate;
    void privateProvider.notifyDappSiteOfNetworkChange(
      {
        send: this.backgroundApi.sendForProvider('$private'),
        targetOrigin: params.targetOrigin,
      },
      {
        getNetworkName: params.getNetworkName,
      },
    );
  }

  @backgroundMethod()
  async notifyHyperliquidPerpConfigChanged(params: {
    hyperliquidBuilderAddress: string | undefined;
    hyperliquidMaxBuilderFee: number | undefined;
  }) {
    // use ethereum provider to send message to dapp
    const ethereumProvider = (await this.backgroundApi.getProviderApi(
      IInjectedProviderNames.ethereum,
    )) as ProviderApiEthereum;
    await ethereumProvider.notifyHyperliquidPerpConfigChanged(
      {
        // use ethereum provider to send message to dapp
        send: this.backgroundApi.sendForProvider('ethereum'),
        // only notify to hyperliquid official dapp
        targetOrigin: HYPER_LIQUID_ORIGIN,
      },
      params,
    );
  }

  // Follow home account changed to switch dApp connection account
  @backgroundMethod()
  async isSupportSwitchDAppConnectionAccount(params: {
    origin: string;
    accountId?: string;
    networkId?: string;
    indexedAccountId?: string;
    isOthersWallet?: boolean;
    deriveType: IAccountDeriveTypes | undefined;
  }) {
    const { origin, accountId, indexedAccountId, networkId, isOthersWallet } =
      params;

    const deriveType = params.deriveType;

    const connectedAccountsInfo =
      await this.findInjectedAccountByOrigin(origin);
    if (
      !connectedAccountsInfo ||
      !connectedAccountsInfo.length ||
      connectedAccountsInfo.length > 1
    ) {
      return { supportSwitchConnectionAccount: false, accountExist: false };
    }

    const connectedAccountInfo = connectedAccountsInfo[0];
    if (accountId && connectedAccountInfo.accountId === accountId) {
      return { supportSwitchConnectionAccount: false, accountExist: true };
    }
    const connectedAccount = await this.backgroundApi.serviceAccount.getAccount(
      {
        accountId: connectedAccountInfo.accountId,
        networkId: connectedAccountInfo.networkId ?? '',
      },
    );
    if (isOthersWallet && accountId && networkId) {
      const otherAccount = await this.backgroundApi.serviceAccount.getAccount({
        accountId,
        networkId,
      });
      // If networkId is same or both are evm, support switch
      if (
        (connectedAccount.impl === IMPL_EVM &&
          otherAccount.impl === IMPL_EVM) ||
        connectedAccountInfo.networkId === networkId
      ) {
        return { supportSwitchConnectionAccount: true, accountExist: true };
      }

      return { supportSwitchConnectionAccount: false, accountExist: true };
    }
    if (!indexedAccountId) {
      return { supportSwitchConnectionAccount: false, accountExist: false };
    }

    try {
      const usedDeriveType = networkUtils.isBTCNetwork(
        connectedAccountInfo.networkId,
      )
        ? connectedAccountInfo.deriveType
        : deriveType;
      let networkAccount: INetworkAccount | undefined;

      if (usedDeriveType) {
        networkAccount =
          await this.backgroundApi.serviceAccount.getNetworkAccount({
            accountId: undefined,
            indexedAccountId,
            networkId: connectedAccountInfo.networkId ?? '',
            deriveType: usedDeriveType,
          });
      }

      if (connectedAccount.id === networkAccount?.id) {
        return {
          supportSwitchConnectionAccount: false,
          accountExist: !!networkAccount?.id,
        };
      }
      return {
        supportSwitchConnectionAccount: true,
        accountExist: !!networkAccount?.id,
      };
    } catch {
      return { supportSwitchConnectionAccount: true, accountExist: false };
    }
  }

  @backgroundMethod()
  async getDappConnectNetworkAccount(params: {
    origin: string;
    accountId?: string;
    networkId?: string;
    indexedAccountId?: string;
    isOthersWallet?: boolean;
    deriveType: IAccountDeriveTypes;
  }): Promise<INetworkAccount | null> {
    const {
      origin,
      accountId,
      indexedAccountId,
      networkId,
      isOthersWallet,
      deriveType,
    } = params;
    const connectedAccountsInfo =
      await this.findInjectedAccountByOrigin(origin);
    if (
      !connectedAccountsInfo ||
      !connectedAccountsInfo.length ||
      connectedAccountsInfo.length > 1
    ) {
      return null;
    }

    const connectedAccountInfo = connectedAccountsInfo[0];
    if (isOthersWallet && accountId && networkId) {
      try {
        const otherAccount = await this.backgroundApi.serviceAccount.getAccount(
          {
            accountId,
            networkId,
          },
        );
        return otherAccount;
      } catch {
        return null;
      }
    }

    if (!indexedAccountId) {
      return null;
    }

    try {
      const usedDeriveType = networkUtils.isBTCNetwork(
        connectedAccountInfo.networkId,
      )
        ? connectedAccountInfo.deriveType
        : deriveType;
      let networkAccount: INetworkAccount | null = null;
      if (usedDeriveType) {
        networkAccount =
          await this.backgroundApi.serviceAccount.getNetworkAccount({
            accountId: undefined,
            indexedAccountId,
            networkId: connectedAccountInfo.networkId ?? '',
            deriveType: usedDeriveType,
          });
      }
      return networkAccount;
    } catch {
      return null;
    }
  }

  @backgroundMethod()
  async proxyRPCCall<T>({
    networkId,
    request,
    skipParseResponse,
    origin,
  }: {
    networkId: string;
    request: IJsonRpcRequest;
    skipParseResponse?: boolean;
    origin: string;
  }) {
    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId,
      });
    if (isCustomNetwork) {
      const vault = await vaultFactory.getChainOnlyVault({
        networkId,
      });
      const result = await vault.proxyJsonRPCCall(request);
      return [result];
    }
    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    const results = await client.post<{
      data: {
        data: {
          id: number | string;
          jsonrpc: string;
          result: T;
        }[];
      };
    }>('/wallet/v1/proxy/network', {
      networkId,
      body: [
        {
          route: 'rpc',
          params: request.id ? request : { ...request, id: 0 },
        },
      ],
      origin,
    });

    const data = results.data.data.data;

    return data.map((item) =>
      skipParseResponse ? item : parseRPCResponse(item),
    );
  }

  @backgroundMethod()
  isWebEmbedApiReady() {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    const ready = privateProvider?.getWebEmbedApiReadyState().ready;
    defaultLogger.app.webembed.privateProviderStatus({
      init: Boolean(privateProvider),
      isWebEmbedApiReady: ready,
    });
    return Promise.resolve(ready);
  }

  @backgroundMethod()
  reserveWebEmbedRequest(requestId: string) {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return Promise.resolve(
      privateProvider?.reserveWebEmbedRequest(requestId) ?? { ready: false },
    );
  }

  @backgroundMethod()
  activateWebEmbedMount(params: {
    mountId: string;
    mountSequence: number;
    requestId?: string;
  }) {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return Promise.resolve(
      privateProvider?.activateWebEmbedMount(params) ?? false,
    );
  }

  @backgroundMethod()
  deactivateWebEmbedMount(mountId: string) {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    privateProvider?.deactivateWebEmbedMount(mountId);
    return Promise.resolve();
  }

  @backgroundMethod()
  getWebEmbedApiReadyState() {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return Promise.resolve(
      privateProvider?.getWebEmbedApiReadyState() ?? { ready: false },
    );
  }

  // Legacy hosts may reset readiness when no owned API mount is active.
  @backgroundMethod()
  markWebEmbedApiNotReady() {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return privateProvider?.setWebEmbedApiNotReady() ?? Promise.resolve();
  }

  @backgroundMethod()
  callWebEmbedApiProxy(data: IBackgroundApiWebembedCallMessage) {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return privateProvider?.callWebEmbedApiProxy(data);
  }

  @backgroundMethod()
  async getLastFocusUrl() {
    const privateProvider = this.backgroundApi.providers.$private as
      | ProviderApiPrivate
      | undefined;
    return privateProvider?.getLastFocusUrl();
  }

  @backgroundMethod()
  async isSameConnectedAccount(params: {
    homeAccountSelectorInfo: IAccountSelectorSelectedAccount | undefined;
    connectedAccountInfo: IConnectionAccountInfo;
  }) {
    const { homeAccountSelectorInfo, connectedAccountInfo } = params;
    if (!homeAccountSelectorInfo) {
      return false;
    }
    const isOtherWallet = accountUtils.isOthersWallet({
      walletId: homeAccountSelectorInfo?.walletId ?? '',
    });
    const isSameAccount = isOtherWallet
      ? connectedAccountInfo.othersWalletAccountId &&
        connectedAccountInfo.othersWalletAccountId ===
          homeAccountSelectorInfo?.othersWalletAccountId
      : connectedAccountInfo.walletId === homeAccountSelectorInfo?.walletId &&
        connectedAccountInfo.indexedAccountId ===
          homeAccountSelectorInfo?.indexedAccountId &&
        // BTC account do not need to check deriveType
        (networkUtils.isBTCNetwork(connectedAccountInfo.networkId) ||
          connectedAccountInfo.deriveType ===
            homeAccountSelectorInfo?.deriveType);

    return isSameAccount;
  }

  @backgroundMethod()
  async alignPrimaryAccountToHomeAccount({
    origin,
    connectedAccountInfo,
    storageType,
  }: {
    origin: string;
    connectedAccountInfo: IConnectionAccountInfo;
    storageType: IConnectionStorageType;
  }) {
    const currentSettings = await settingsPersistAtom.get();
    if (
      currentSettings.alignPrimaryAccountMode !==
      EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
    ) {
      return connectedAccountInfo;
    }

    if (this.isAlignPrimaryAccountProcessing) {
      console.log(
        'skip sync, isAlignPrimaryAccountProcessing: ',
        this.isAlignPrimaryAccountProcessing,
      );
      return connectedAccountInfo;
    }

    const { simpleDb, serviceAccount, serviceNetwork } = this.backgroundApi;
    // 1. get home account
    const homeAccountSelectorInfo =
      await simpleDb.accountSelector.getSelectedAccount({
        sceneName: EAccountSelectorSceneName.home,
        num: 0,
      });
    const isOtherWallet = accountUtils.isOthersWallet({
      walletId: homeAccountSelectorInfo?.walletId ?? '',
    });

    // 2. compare
    const isSameAccount = await this.isSameConnectedAccount({
      homeAccountSelectorInfo,
      connectedAccountInfo,
    });

    if (isSameAccount) {
      return connectedAccountInfo;
    }

    // 3. build primary account
    let networkAccountWithHomeAccountSelectorInfo: INetworkAccount;
    const globalDeriveType = await serviceNetwork.getGlobalDeriveTypeOfNetwork({
      networkId: connectedAccountInfo.networkId ?? '',
    });
    const deriveType =
      (networkUtils.isBTCNetwork(connectedAccountInfo.networkId)
        ? connectedAccountInfo.deriveType
        : (globalDeriveType ?? homeAccountSelectorInfo?.deriveType)) ??
      'default';
    try {
      networkAccountWithHomeAccountSelectorInfo =
        await serviceAccount.getNetworkAccount({
          indexedAccountId: isOtherWallet
            ? undefined
            : homeAccountSelectorInfo?.indexedAccountId,
          networkId: connectedAccountInfo.networkId ?? '',
          deriveType,
          accountId: isOtherWallet
            ? homeAccountSelectorInfo?.othersWalletAccountId
            : undefined,
        });
    } catch (_e) {
      // void this.disconnectWebsite({
      //   origin,
      //   storageType,
      // });
      // console.log(`Build dApp Account Error: `, e);
      // If build account error, use the previous account
      return connectedAccountInfo;
    }

    // 4. merge account info
    const newConnectedAccountInfo: IConnectionAccountInfo = {
      num: connectedAccountInfo.num,
      accountId: networkAccountWithHomeAccountSelectorInfo?.id,
      address: networkAccountWithHomeAccountSelectorInfo?.address,
      networkId: connectedAccountInfo.networkId,
      networkImpl: connectedAccountInfo.networkImpl,
      deriveType,
      walletId: homeAccountSelectorInfo?.walletId ?? '',
      indexedAccountId: homeAccountSelectorInfo?.indexedAccountId ?? '',
      othersWalletAccountId:
        homeAccountSelectorInfo?.othersWalletAccountId ?? '',
      focusedWallet: homeAccountSelectorInfo?.focusedWallet ?? '',
    };

    // 5. if new account is the same as the original account, return the original account
    if (
      this.isConnectionAccountInfoEqual(
        connectedAccountInfo,
        newConnectedAccountInfo,
      )
    ) {
      return connectedAccountInfo;
    }

    // 6. if different, update dapp connection account
    await this.updateConnectionSession({
      accountSelectorNum: connectedAccountInfo.num ?? 0,
      origin,
      updatedAccountInfo: newConnectedAccountInfo,
      storageType,
    });

    void this.emitSwitchNetworkEvents();

    return newConnectedAccountInfo;
  }

  private isConnectionAccountInfoEqual(
    a: Partial<IConnectionAccountInfo>,
    b: Partial<IConnectionAccountInfo>,
  ): boolean {
    const keys = [
      'num',
      'accountId',
      'address',
      'networkId',
      'networkImpl',
      'deriveType',
      'walletId',
      'indexedAccountId',
      'othersWalletAccountId',
      'focusedWallet',
    ] as const;
    return isEqual(pick(a, keys), pick(b, keys));
  }

  private emitSwitchNetworkEvents() {
    appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
      state: 'switching',
    });

    setTimeout(() => {
      appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
        state: 'completed',
      });
    }, 20);
  }

  @backgroundMethod()
  async shouldAlignPrimaryAccount({
    origin,
    storageType,
  }: {
    origin: string;
    storageType: IConnectionStorageType;
  }) {
    if (storageType === 'walletConnect') {
      return false;
    }

    const currentSettings = await settingsPersistAtom.get();
    if (
      currentSettings.alignPrimaryAccountMode !==
      EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
    ) {
      return false;
    }

    const connectedAccounts = await this.findInjectedAccountByOrigin(origin);
    if (Array.isArray(connectedAccounts) && connectedAccounts.length === 1) {
      return true;
    }
    return false;
  }

  @backgroundMethod()
  async setIsAlignPrimaryAccountProcessing({
    processing,
  }: {
    processing: boolean;
  }) {
    console.log('setIsAlignPrimaryAccountProcessing: ', processing);
    this.isAlignPrimaryAccountProcessing = processing;
  }

  @backgroundMethod()
  async syncDappAccountIfPrimaryMode({ origin }: { origin: string }) {
    await this.syncDappAccountIfPrimaryModeInternal({ origin });
  }

  private async syncDappAccountIfPrimaryModeInternal({
    accountSelectorPersistenceLockToken,
    connectedAccountInfos,
    expectedHomeWriteIntentEpoch,
    finalizeApproval,
    onHomeSelectionPersisted,
    origin,
    shouldContinue,
  }: {
    accountSelectorPersistenceLockToken?: IAccountSelectorPersistenceLockToken;
    connectedAccountInfos?: IConnectionAccountInfo[];
    expectedHomeWriteIntentEpoch?: number;
    finalizeApproval?: () => Promise<boolean>;
    onHomeSelectionPersisted?: (
      alignment: IHomeAccountApprovalAlignment,
    ) => void;
    origin: string;
    shouldContinue?: () => boolean;
  }): Promise<boolean> {
    const homeWriteIntentEpochAtRequest =
      expectedHomeWriteIntentEpoch ??
      getAccountSelectorWriteIntentEpoch({
        sceneName: EAccountSelectorSceneName.home,
        num: 0,
      });
    const runFinalizeApproval = async () => {
      if (shouldContinue && !shouldContinue()) {
        return false;
      }
      return finalizeApproval ? finalizeApproval() : true;
    };
    const currentSettings = await settingsPersistAtom.get();
    if (
      currentSettings.alignPrimaryAccountMode !==
      EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
    ) {
      return runFinalizeApproval();
    }
    void this.setIsAlignPrimaryAccountProcessing({
      processing: true,
    });
    try {
      const connectedAccount =
        connectedAccountInfos ??
        (await this.findInjectedAccountByOrigin(origin));

      const { simpleDb } = this.backgroundApi;
      const homeSelectedAccount =
        await simpleDb.accountSelector.getSelectedAccount({
          sceneName: EAccountSelectorSceneName.home,
          num: 0,
        });
      const expectedHomeSelectedAccount = homeSelectedAccount ?? {
        deriveType: undefined,
        focusedWallet: undefined,
        indexedAccountId: undefined,
        networkId: undefined,
        othersWalletAccountId: undefined,
        walletId: undefined,
      };
      const newSelectedAccount =
        await this.buildHomeSelectedAccountByDappAccount({
          dAppAccountInfos: connectedAccount,
          homeSelectedAccount: expectedHomeSelectedAccount,
        });
      if (newSelectedAccount && (!shouldContinue || shouldContinue())) {
        let saveResult: { persisted: boolean };
        if (shouldContinue) {
          saveResult =
            await simpleDb.accountSelector.saveSelectedAccountIfCurrent(
              {
                beforePublish: finalizeApproval
                  ? runFinalizeApproval
                  : undefined,
                expectedWriteIntentEpoch: homeWriteIntentEpochAtRequest,
                sceneName: EAccountSelectorSceneName.home,
                num: 0,
                selectedAccount: newSelectedAccount,
                shouldCommit: shouldContinue,
              },
              accountSelectorPersistenceLockToken,
            );
        } else {
          saveResult =
            await simpleDb.accountSelector.saveSelectedAccountIfWriteIntentCurrent(
              {
                expectedWriteIntentEpoch: homeWriteIntentEpochAtRequest,
                sceneName: EAccountSelectorSceneName.home,
                num: 0,
                selectedAccount: newSelectedAccount,
              },
              accountSelectorPersistenceLockToken,
            );
        }
        if (!saveResult.persisted) {
          void this.setIsAlignPrimaryAccountProcessing({
            processing: false,
          });
          return false;
        }
        if (onHomeSelectionPersisted) {
          onHomeSelectionPersisted({
            expectedSelectedAccount: expectedHomeSelectedAccount,
            previousSelectedAccount: homeSelectedAccount,
            selectedAccount: newSelectedAccount,
            writeIntentEpoch: homeWriteIntentEpochAtRequest,
          });
        } else {
          try {
            appEventBus.emit(EAppEventBusNames.SyncDappAccountToHomeAccount, {
              expectedSelectedAccount: expectedHomeSelectedAccount,
              selectedAccount: newSelectedAccount,
            });
          } catch {
            // Persistence succeeded; event delivery remains best-effort.
          }
          // force reset processing to false after 200ms
          setTimeout(() => {
            void this.setIsAlignPrimaryAccountProcessing({
              processing: false,
            });
          }, 200);
        }
        return true;
      }
      void this.setIsAlignPrimaryAccountProcessing({
        processing: false,
      });
      return runFinalizeApproval();
    } catch (error) {
      void this.setIsAlignPrimaryAccountProcessing({
        processing: false,
      });
      throw error;
    }
  }

  @backgroundMethod()
  async buildHomeSelectedAccountByDappAccount({
    dAppAccountInfos,
    homeSelectedAccount,
  }: {
    dAppAccountInfos: IConnectionAccountInfo[] | null;
    homeSelectedAccount?: IAccountSelectorSelectedAccount;
  }) {
    if (!Array.isArray(dAppAccountInfos) || dAppAccountInfos.length !== 1) {
      return null;
    }
    const { serviceAccount, simpleDb } = this.backgroundApi;
    const dAppAccount = dAppAccountInfos[0];
    const {
      indexedAccountId,
      accountId,
      networkId,
      walletId,
      focusedWallet,
      deriveType,
    } = dAppAccount;
    let newSelectedAccount: IAccountSelectorSelectedAccount;
    const homeAccountSelectorInfo =
      homeSelectedAccount ??
      (await simpleDb.accountSelector.getSelectedAccount({
        sceneName: EAccountSelectorSceneName.home,
        num: 0,
      }));
    const isOtherWallet = accountUtils.isOthersAccount({
      accountId,
    });

    if (isOtherWallet) {
      const homeAccountIsOtherWallet = accountUtils.isOthersWallet({
        walletId: homeAccountSelectorInfo?.walletId ?? '',
      });
      let homeAccount: IDBAccount | undefined;
      if (homeAccountIsOtherWallet) {
        homeAccount = await serviceAccount.getDBAccountSafe({
          accountId: homeAccountSelectorInfo?.othersWalletAccountId ?? '',
        });
      }
      const isCompatibleNetwork = homeAccount
        ? accountUtils.isAccountCompatibleWithNetwork({
            account: homeAccount,
            networkId: networkId ?? '',
          })
        : false;
      let autoChangeToAccountMatchedNetwork = false;
      if (!isCompatibleNetwork) {
        autoChangeToAccountMatchedNetwork = true;
      }
      newSelectedAccount = {
        indexedAccountId: undefined,
        othersWalletAccountId: accountId,
        networkId: autoChangeToAccountMatchedNetwork
          ? networkId
          : (homeAccountSelectorInfo?.networkId ?? ''),
        walletId,
        focusedWallet,
        deriveType,
      };
    } else {
      newSelectedAccount = {
        indexedAccountId,
        othersWalletAccountId: undefined,
        networkId: homeAccountSelectorInfo?.networkId ?? networkId ?? '',
        walletId,
        focusedWallet,
        deriveType,
      };
    }
    return newSelectedAccount;
  }

  @backgroundMethod()
  async getAlignPrimaryAccountProcessing() {
    return this.isAlignPrimaryAccountProcessing;
  }
}

export default ServiceDApp;
