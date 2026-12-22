import { omitBy } from 'lodash';
import { Linking } from 'react-native';

import { WALLET_TYPE_EXTERNAL } from '@onekeyhq/shared/src/consts/dbConsts';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  OneKeyError,
  OneKeyLocalError,
  OneKeyWalletConnectModalCloseError,
} from '@onekeyhq/shared/src/errors';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import {
  DAPP_SIDE_SINGLE_WALLET_MODE,
  WALLET_CONNECT_CLIENT_META,
  WALLET_CONNECT_LOGGER_LEVEL,
  WC_DAPP_SIDE_EVENTS_EVM,
  WC_DAPP_SIDE_METHODS_EVM,
  implToNamespaceMap,
} from '@onekeyhq/shared/src/walletConnect/constant';
import { getWalletConnectAttemptBaseline } from '@onekeyhq/shared/src/walletConnect/diagnostics';
import type { IWalletConnectDappConnectionProgress } from '@onekeyhq/shared/src/walletConnect/diagnostics';
import type {
  IWalletConnectConnectParams,
  IWalletConnectConnectToWalletParams,
  IWalletConnectEventSessionDeleteParams,
  IWalletConnectEventSessionEventParams,
  IWalletConnectEventSessionUpdateParams,
  IWalletConnectNamespaces,
  IWalletConnectSignClient,
} from '@onekeyhq/shared/src/walletConnect/types';
import {
  EWalletConnectNamespaceType,
  EWalletConnectSessionEvents,
} from '@onekeyhq/shared/src/walletConnect/types';

import externalWalletFactory from '../../connectors/externalWalletFactory';
import localDb from '../../dbs/local/localDb';

import walletConnectClient from './walletConnectClient';
import { dappSideWalletConnectDiagnostics } from './WalletConnectDiagnostics';

import type { WalletConnectDappSideProvider } from './WalletConnectDappSideProvider';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { IDBExternalAccount } from '../../dbs/local/types';

type IWalletConnectConnectAttempt = {
  attemptId: number;
  connectionAttemptsBeforeStart: number;
  connectionSuccessesBeforeStart: number;
  cancelError?: OneKeyWalletConnectModalCloseError;
  provider?: WalletConnectDappSideProvider;
  rejectCancellation?: (error: OneKeyWalletConnectModalCloseError) => void;
  uri?: string;
};

function isWalletConnectClockFailure(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? error.code : undefined;
  const message =
    'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
  if (code === 3000) {
    return /^JWT validation error: JWT Token is (?:not yet valid|expired)(?::|$)/.test(
      message,
    );
  }
  if (code === 6) return message.startsWith('Expired.');
  // SDK validation/rejection codes must keep their original failure reason.
  if (code !== undefined && code !== -99_999) return false;
  // Relay recovery can wrap a JWT failure in a code-less transport error or
  // an internal cancellation. Explicit user cancellation is excluded by caller.
  return (
    [
      'WalletConnect relay did not connect',
      'WalletConnect relay connection failed',
      'WalletConnect connection cancelled',
    ].includes(message) ||
    /^(?:Socket stalled when trying to connect to |Couldn't establish socket connection to the relay server: )wss:\/\//.test(
      message,
    ) ||
    message.startsWith('Expired.')
  );
}

// https://github.com/WalletConnect/walletconnect-test-wallet

/*
var p = await $$wc.createWalletConnectDappProvider()
console.log(p.session.peer.metadata);
console.log(p.session.namespaces.eip155.accounts);

// https://docs.walletconnect.com/advanced/providers/universal#provider-methods
*/

export class WalletConnectDappSide {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    this.backgroundApi = backgroundApi;
  }

  backgroundApi: IBackgroundApi;

  sharedClient: IWalletConnectSignClient | undefined;

  async getSharedClient() {
    if (!this.sharedClient) {
      const client = await walletConnectClient.getDappSideClient();
      // Concurrent callers share SDK initialization; only one owns registration.
      if (this.sharedClient) return this.sharedClient;
      // TODO off event
      client.on(
        EWalletConnectSessionEvents.session_delete,
        this.handleSessionDelete,
      );
      client.on(
        EWalletConnectSessionEvents.session_update,
        this.handleSessionUpdate,
      );
      client.on(
        EWalletConnectSessionEvents.session_event,
        this.handleSessionEvent,
      );
      this.sharedClient = client;
    }
    return this.sharedClient;
  }

  handleSessionEvent = async (p: IWalletConnectEventSessionEventParams) => {
    console.log('***** session_event', p);
    await this.updateAccountByEvents({
      wcSessionTopic: p.topic,
      wcSessionEvent: p,
    });
  };

  handleSessionDelete = async (p: IWalletConnectEventSessionDeleteParams) => {
    console.log('***** session_delete', p);
    try {
      if (platformEnv.isWebDappMode) {
        console.log('remove account by topic', p.topic);
        await this.removeAccount({
          wcSessionTopic: p.topic,
        });
      } else {
        const { accounts } =
          await this.backgroundApi.serviceAccount.getWalletConnectDBAccounts({
            topic: p.topic,
          });
        await this.backgroundApi.serviceDappSide.markExternalAccountsDisconnected(
          {
            accountIds: accounts.map((account) => account.id),
          },
        );
      }
    } catch (error) {
      console.error(error);
    }
    this.backgroundApi.serviceDappSide?.clearWalletConnectConnectorCache?.({
      topic: p.topic,
    });
    await this.disconnectProvider({ topic: p.topic });
  };

  handleSessionUpdate = async (p: IWalletConnectEventSessionUpdateParams) => {
    // update accounts, networks
    console.log('***** session_update', {
      p,
    });
    // only handle matched topic
    await this.updateAccountByNamespaces({
      wcSessionTopic: p.topic,
      wcNamespaces: p.params.namespaces,
    });
  };

  async removeAccount({ wcSessionTopic }: { wcSessionTopic: string }) {
    const { accounts } =
      await this.backgroundApi.serviceAccount.getWalletConnectDBAccounts({
        topic: wcSessionTopic,
      });
    for (const account of accounts) {
      await this.backgroundApi.serviceAccount.removeAccount({ account });
    }
  }

  async updateAccountByNamespaces({
    wcSessionTopic,
    wcNamespaces,
  }: {
    wcSessionTopic: string;
    wcNamespaces: IWalletConnectNamespaces;
  }) {
    const { addressMap } =
      await this.backgroundApi.serviceWalletConnect.parseWalletSessionNamespace(
        {
          namespaces: wcNamespaces,
        },
      );
    const { accounts } =
      await this.backgroundApi.serviceAccount.getWalletConnectDBAccounts({
        topic: wcSessionTopic,
      });
    for (const account of accounts) {
      await localDb.updateExternalAccount({
        accountId: account.id,
        addressMap,
        // keep networkIds and createAtNetwork when update account namespace
      });
    }
    if (accounts.length > 0) {
      await this.backgroundApi.serviceDappSide?.clearExternalAccountsDisconnected?.(
        {
          accountIds: accounts.map((account) => account.id),
        },
      );
    }
    appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  }

  async updateAccountByEvents({
    wcSessionTopic,
    wcSessionEvent,
  }: {
    wcSessionTopic: string;
    wcSessionEvent: IWalletConnectEventSessionEventParams;
  }) {
    const eventName = wcSessionEvent?.params?.event?.name;
    const eventData = wcSessionEvent?.params?.event?.data;
    const wcChain = wcSessionEvent?.params?.chainId;

    let account: IDBExternalAccount | undefined;

    const wcChainInfo =
      await this.backgroundApi.serviceWalletConnect.getWcChainInfo(wcChain);

    if (wcChainInfo) {
      const accountId = accountUtils.buildExternalAccountId({
        wcSessionTopic,
        connectionInfo: undefined,
        networkId: wcChainInfo.networkId,
      });
      account = (await localDb.getAccount({
        accountId,
      })) as IDBExternalAccount;
    }

    if (!account || !wcChainInfo) {
      return;
    }

    if (wcChain.startsWith(`${EWalletConnectNamespaceType.evm}:`)) {
      const ctrl = await externalWalletFactory.getController({
        impl: IMPL_EVM,
      });
      await ctrl.handleWalletConnectEvents({
        eventName,
        eventData,
        wcChainInfo,
        account,
      });
    } else {
      // handle non-EVM
      throw new OneKeyLocalError(
        'WalletConnectEventSessionEvent only support EVM now',
      );
    }
  }

  async disconnectProvider({ topic }: { topic: string }) {
    if (!topic) return;

    const provider = await this.getOrCreateProvider({ topic });

    const destroy = async (p: WalletConnectDappSideProvider | undefined) => {
      try {
        await p?.disconnect();
      } catch (error) {
        console.error(error);
      }
      try {
        // @ts-ignore
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        await p?.cleanup();
      } catch (error) {
        console.error(error);
      }
      try {
        await p?.cleanupPendingPairings({ deletePairings: true });
      } catch (error) {
        console.error(error);
      }
      // TODO save all event on listener, and remove it on destroy
    };

    try {
      await destroy(provider);
    } catch (error) {
      console.error(error);
    }

    try {
      await destroy(this.providers[topic]);
    } catch (error) {
      console.error(error);
    }

    // remove provider cache
    delete this.providers[topic];
  }

  // TODO rename to providersCache
  providers: {
    [topic: string]: WalletConnectDappSideProvider;
  } = {};

  async getOrCreateProvider({
    topic,
    createNewTopic,
    updateDB,
  }: {
    topic: string | undefined;
    createNewTopic?: boolean;
    updateDB?: boolean; // set true if sign tx or connect new session
  }): Promise<WalletConnectDappSideProvider> {
    let provider: WalletConnectDappSideProvider | undefined;

    if (!topic && !createNewTopic) {
      throw new OneKeyLocalError('topic or createNewTopic is required');
    }
    if (createNewTopic) {
      // eslint-disable-next-line no-param-reassign
      topic = undefined;
    }

    if (
      topic &&
      this.providers[topic] &&
      this.providers[topic]?.session?.topic === topic
    ) {
      provider = this.providers[topic];
    }

    if (!provider) {
      const client = await this.getSharedClient();

      // loaded on demand: the provider module extends UniversalProvider and
      // must stay out of the background startup graph
      const { WalletConnectDappSideProvider } =
        await import('./WalletConnectDappSideProvider');
      provider = await WalletConnectDappSideProvider.initPro({
        ...walletConnectClient.sharedOptions,
        logger: WALLET_CONNECT_LOGGER_LEVEL,
        metadata: WALLET_CONNECT_CLIENT_META,
        client,
        // TODO client include storage, remove walletConnectStorage here
        // storage: walletConnectStorage.dappSideStorage,
        sessionTopic: topic,
        backgroundApi: this.backgroundApi,
      });
    }

    // sync walletconnect session data to db
    if (provider?.session && updateDB) {
      try {
        await this.updateAccountByNamespaces({
          wcSessionTopic: provider.session?.topic,
          wcNamespaces: provider.session?.namespaces,
        });
      } catch (error) {
        console.error(error);
      }
    }

    if (provider?.session?.topic) {
      this.providers[provider?.session?.topic] = provider;
    }

    if (
      topic &&
      provider?.session?.topic &&
      topic !== provider?.session?.topic
    ) {
      Object.entries(this.providers).forEach(([k, v]) => {
        console.error(
          'getOrCreateProvider ERROR: topic mismatched: ',
          k,
          v?.session?.topic,
        );
      });
      throw new OneKeyLocalError('getOrCreateProvider ERROR: topic mismatched');
    }

    return provider;
  }

  openNativeWalletAppByDeepLink({
    account,
    fallbackSdkSavedDeeplink,
    delay = 1000,
  }: {
    account: IDBExternalAccount;
    fallbackSdkSavedDeeplink?: { href: string; name: string };
    delay?: number; // wait provider.request() send done
  }) {
    console.log('call openWalletNativeAppByDeepLink');
    if (!platformEnv.isNative) {
      return;
    }
    return setTimeout(async () => {
      // TODO how to check this account is connected by deeplink redirect at same device,
      //      but not qrcode scan from another device
      // StorageUtil.setDeepLinkWallet()   StorageUtil.removeDeepLinkWallet()
      const redirect =
        account.connectionInfo?.walletConnect?.peerMeta?.redirect;
      const openApp = async (url: string | undefined) => {
        if (url && (await Linking.canOpenURL(url))) {
          await Linking.openURL(url);
          return true;
        }
        return false;
      };
      let r = await openApp(redirect?.universal);
      if (!r) {
        r = await openApp(redirect?.native);
      }
      if (!r) {
        r = await openApp(fallbackSdkSavedDeeplink?.href);
      }
    }, delay);
  }

  openModal({ uri, attemptId }: { uri: string; attemptId?: number }) {
    // emit event
    appEventBus.emit(EAppEventBusNames.WalletConnectOpenModal, {
      uri,
      attemptId,
    });
  }

  closeModal(params?: { attemptId?: number }) {
    // emit event; omitting attemptId means a wildcard close
    appEventBus.emit(EAppEventBusNames.WalletConnectCloseModal, params);
  }

  async activateSession({ topic }: { topic: string }) {
    // refresh account address from walletconnect session
    await this.getOrCreateProvider({ topic, updateDB: true });
  }

  lastConnectToWalletProvider: WalletConnectDappSideProvider | undefined;

  activeConnectAttempt: IWalletConnectConnectAttempt | undefined;

  getConnectionProgress(): IWalletConnectDappConnectionProgress {
    const snapshot = dappSideWalletConnectDiagnostics.getSnapshot();
    const active = this.activeConnectAttempt;
    const baseline =
      active?.connectionAttemptsBeforeStart ?? snapshot.connectionAttempts;
    return {
      attemptId: active?.attemptId,
      attempt: Math.max(0, snapshot.connectionAttempts - baseline),
      lastFailedAttempt: Math.max(
        0,
        snapshot.lastFailedConnectionAttempt - baseline,
      ),
      connected: snapshot.connected,
      connectedDuringAttempt: Boolean(
        active &&
        snapshot.connectionSuccesses > active.connectionSuccessesBeforeStart,
      ),
      snapshotFailed: snapshot.snapshotFailed,
      relayUrl: snapshot.relayUrl,
    };
  }

  async abortConnectPairing({ uri }: { uri: string }) {
    const attempt = this.activeConnectAttempt;
    if (!attempt) return false;

    const activeUri = attempt.uri || attempt.provider?.uri;
    if (uri && activeUri !== uri) return false;

    if (!attempt.cancelError) {
      attempt.cancelError = new OneKeyWalletConnectModalCloseError({
        autoToast: false,
      });
      attempt.rejectCancellation?.(attempt.cancelError);
    }

    this.closeModal({ attemptId: attempt.attemptId });
    try {
      // best-effort SDK-side cleanup; the attempt is already rejected above,
      // so a provider failure here must not reject the abort call itself
      await attempt.provider?.abortConnectPairing();
    } catch (error) {
      console.error('abortConnectPairing provider error: ', error);
    }
    return true;
  }

  connectToWalletGeneration = 0;

  async connectToWallet({ impl }: IWalletConnectConnectToWalletParams) {
    console.log('WalletConnectDappSide connectToWallet111');

    // Serialize the supersede transition: every call claims a generation
    // synchronously; after any await, only the latest generation may install
    // its attempt, so concurrent retries cannot leave two attempts running.
    this.connectToWalletGeneration += 1;
    const generation = this.connectToWalletGeneration;

    // Cancel any superseded attempt before replacing it, so its pending
    // connect() cannot re-emit display_uri or tear down this newer
    // attempt's modal when it finally settles.
    if (this.activeConnectAttempt) {
      try {
        await this.abortConnectPairing({ uri: '' });
      } catch (error) {
        console.error('abort superseded connect attempt error: ', error);
      }
    }
    if (generation !== this.connectToWalletGeneration) {
      // A newer connectToWallet call arrived while awaiting the abort;
      // yield to it instead of racing two live attempts.
      throw new OneKeyWalletConnectModalCloseError({ autoToast: false });
    }

    const initialConnection = dappSideWalletConnectDiagnostics.getSnapshot();
    const attempt: IWalletConnectConnectAttempt = {
      attemptId: generation,
      // Include an in-flight reconnect, but exclude previous interactions.
      connectionAttemptsBeforeStart:
        getWalletConnectAttemptBaseline(initialConnection),
      connectionSuccessesBeforeStart: initialConnection.connectionSuccesses,
    };
    this.activeConnectAttempt = attempt;
    this.closeModal();

    let provider: WalletConnectDappSideProvider | undefined;
    let displayUriHandler: ((uri: string) => Promise<void>) | undefined;
    let sessionDeleteHandler:
      | ((p: IWalletConnectEventSessionDeleteParams) => Promise<void>)
      | undefined;
    let canDiagnoseClockError = false;

    const detachProviderListeners = () => {
      if (provider && displayUriHandler) {
        provider.off(
          EWalletConnectSessionEvents.display_uri,
          displayUriHandler,
        );
      }
      if (provider && sessionDeleteHandler) {
        provider.off(
          EWalletConnectSessionEvents.session_delete,
          sessionDeleteHandler,
        );
      }
    };

    const throwIfCancelled = () => {
      if (attempt.cancelError) {
        throw attempt.cancelError;
      }
    };

    try {
      const chains =
        await this.backgroundApi.serviceWalletConnect.getAllChains();
      throwIfCancelled();

      // https://docs.walletconnect.com/advanced/multichain/chain-list
      // const allChains = chains.map((item) => item.wcChain);

      // const cosmosChains = chains
      //   .filter((item) => item.wcNamespace === EWalletConnectNamespaceType.cosmos)
      //   .map((item) => item.wcChain);

      // https://github.com/WalletConnect/web-examples/tree/main/advanced/wallets/react-wallet-v2/src/data
      // https://github.com/WalletConnect/web-examples/blob/main/advanced/dapps/react-dapp-v2/src/constants/default.ts#L6
      const evmChains = chains
        .filter((item) => item.wcNamespace === EWalletConnectNamespaceType.evm)
        .map((item) => item.wcChain);

      const evmMethods = WC_DAPP_SIDE_METHODS_EVM;
      const evmEvents = WC_DAPP_SIDE_EVENTS_EVM;

      const createNewProvider = async () =>
        this.getOrCreateProvider({
          // use undefined read last session as default
          topic: undefined,
          createNewTopic: true,
          updateDB: true,
        });

      canDiagnoseClockError = true;
      provider = await createNewProvider();
      throwIfCancelled();

      // disconnect previous session
      if (DAPP_SIDE_SINGLE_WALLET_MODE) {
        try {
          const { accounts } =
            await this.backgroundApi.serviceAccount.getWalletConnectDBAccounts({
              topic: undefined, // find all walletconnect accounts
            });
          throwIfCancelled();
          for (const account of accounts) {
            await this.backgroundApi.serviceAccount.removeAccount({ account });
            throwIfCancelled();
          }
        } catch (error) {
          throwIfCancelled();
          console.error(error);
        }
        provider = await createNewProvider();
        throwIfCancelled();
      }

      attempt.provider = provider;
      displayUriHandler = async (uri: string) => {
        // the pairing uri query carries the symKey, never log it
        console.log('uri', uri.split('?')[0]);
        if (attempt.cancelError) return;
        attempt.uri = uri;
        this.openModal({ uri, attemptId: attempt.attemptId });
      };

      sessionDeleteHandler = async (
        p: IWalletConnectEventSessionDeleteParams,
      ) => {
        this.closeModal();
        await this.handleSessionDelete(p);
      };

      // https://docs.walletconnect.com/advanced/providers/universal#events
      provider.once(EWalletConnectSessionEvents.display_uri, displayUriHandler);
      provider.once(
        EWalletConnectSessionEvents.session_delete,
        sessionDeleteHandler,
      );

      const connectParams: IWalletConnectConnectParams = {
        optionalNamespaces: {},
      };

      connectParams.optionalNamespaces = connectParams.optionalNamespaces || {};

      if (evmChains.length) {
        connectParams.optionalNamespaces[EWalletConnectNamespaceType.evm] = {
          methods: evmMethods,
          chains: evmChains,
          events: evmEvents,
        };
      }

      // if (cosmosChains.length) {
      //   // rainbow, metamask does not support non-evm network, will throw error
      //   connectParams.optionalNamespaces[EWalletConnectNamespaceType.cosmos] = {
      //     // https://github.com/WalletConnect/web-examples/blob/main/advanced/dapps/react-dapp-v2/src/constants/default.ts#L80
      //     methods: ['cosmos_signDirect', 'cosmos_signAmino'],
      //     chains: cosmosChains,
      //     // chains: ['cosmos:cosmoshub-4'],
      //     events: [],
      //   };
      // }

      if (impl) {
        const ns = implToNamespaceMap[impl];
        if (ns) {
          connectParams.optionalNamespaces = omitBy(
            connectParams.optionalNamespaces,
            (item, key) => key !== ns,
          );
        }
      }
      console.log('WalletConnectDappSide connectToWallet', connectParams);
      this.lastConnectToWalletProvider = provider;

      const cancellationPromise = new Promise<never>((_, reject) => {
        attempt.rejectCancellation = reject;
      });
      throwIfCancelled();
      // call connect() to create new session
      const connectPromise = provider.connect(connectParams);
      try {
        await Promise.race([connectPromise, cancellationPromise]);
      } catch (error) {
        if (attempt.cancelError && error === attempt.cancelError) {
          // connect() keeps running inside the SDK after cancellation; if the
          // wallet approves later, disconnect the session nobody consumes
          // instead of leaving it alive until the next cold start cleanup.
          const orphanProvider = provider;
          void connectPromise
            .then(async () => {
              const topic = orphanProvider?.session?.topic;
              if (topic) {
                await this.disconnectProvider({ topic });
              }
            })
            .catch(() => undefined);
        }
        throw error;
      }
      attempt.rejectCancellation = undefined;
      throwIfCancelled();
      if (!provider.session || !provider.isWalletConnect) {
        throw new OneKeyLocalError(
          'WalletConnect ERROR: Connect to wallet failed',
        );
      }
      canDiagnoseClockError = false;
      appEventBus.emit(EAppEventBusNames.WalletConnectConnectSuccess, {
        session: provider.session,
        attemptId: attempt.attemptId,
      });
      return provider.session;
    } catch (error) {
      detachProviderListeners();
      let connectionError = attempt.cancelError ?? error;
      if (
        canDiagnoseClockError &&
        !attempt.cancelError &&
        isWalletConnectClockFailure(error)
      ) {
        // Diagnose SDK failures only; successful pairings remain usable with
        // clock skew. Keep 20 seconds below the Relay's 120-second allowance.
        const timeCheckStartedAt = Date.now();
        const refreshed = await systemTimeUtils
          .refreshServerTime()
          .catch(() => false);
        const localTime = Date.now();
        const timeCheckDuration = localTime - timeCheckStartedAt;
        const serverTime = refreshed
          ? systemTimeUtils.getEstimatedServerTime()
          : undefined;
        // Cancellation or a newer attempt may take ownership during refresh.
        connectionError = attempt.cancelError ?? error;
        if (
          !attempt.cancelError &&
          this.activeConnectAttempt === attempt &&
          refreshed &&
          timeCheckDuration >= 0 &&
          timeCheckDuration <= 15_000 &&
          serverTime !== undefined &&
          Math.abs(localTime - serverTime) >= 100_000
        ) {
          connectionError = new OneKeyError({
            key: ETranslations.global_network_doctor_action_check_datetime,
            message: appLocale.intl.formatMessage({
              id: ETranslations.global_network_doctor_action_check_datetime,
            }),
          });
        }
      }
      console.error('connectToWallet error: ', connectionError);
      appEventBus.emit(EAppEventBusNames.WalletConnectConnectError, {
        error: errorUtils.toPlainErrorObject(connectionError),
        attemptId: attempt.attemptId,
      });
      throw connectionError;
    } finally {
      attempt.rejectCancellation = undefined;
      const isCurrentAttempt = this.activeConnectAttempt === attempt;
      if (isCurrentAttempt) {
        this.activeConnectAttempt = undefined;
      }
      if (this.lastConnectToWalletProvider === provider) {
        this.lastConnectToWalletProvider = undefined;
      }
      detachProviderListeners();
      // Only the attempt that still owns the modal may close it; a superseded
      // attempt settling late (e.g. proposal expiry minutes later) must not
      // tear down the newer attempt's modal and main-runtime payload store.
      if (isCurrentAttempt) {
        this.closeModal({ attemptId: attempt.attemptId });
      }
    }
  }

  async cleanupInactiveSessions() {
    const { accounts } =
      await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet({
        walletId: WALLET_TYPE_EXTERNAL,
      });
    const accountTopics: string[] = accounts
      .map(
        (item) =>
          (item as IDBExternalAccount | undefined)?.connectionInfo
            ?.walletConnect?.topic,
      )
      .filter(Boolean);

    const sessions = await walletConnectClient.getDappSideStorageSessions();
    // const sessions = await walletConnectStorage.dappSideStorage.getSessions();
    const sessionTopics: string[] = (sessions || [])
      .map((item) => item.topic)
      .filter(Boolean);

    // session exists, but account not exists: disconnect session
    const inactiveSessionTopics: string[] = sessionTopics.filter(
      (topic) => !accountTopics.includes(topic),
    );
    // account exists, but session not exists: do nothing, keep account exists
    const inactiveAccountTopics: string[] = accountTopics.filter(
      (topic) => !sessionTopics.includes(topic),
    );
    [...inactiveAccountTopics, ...inactiveSessionTopics].forEach((topic) =>
      this.handleSessionDelete({ id: 0, topic }),
    );
  }
}
