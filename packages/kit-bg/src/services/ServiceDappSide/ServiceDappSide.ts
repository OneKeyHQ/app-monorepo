import type { ISignedMessagePro, ISignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type {
  IConnectToWalletOptions,
  IExternalConnectWalletResult,
  IExternalConnectionInfo,
  IExternalConnector,
  IExternalWalletInfo,
} from '@onekeyhq/shared/types/externalWallet.types';

import externalWalletFactory from '../../connectors/externalWalletFactory';
import { externalWalletDisconnectedAccountIdsAtom } from '../../states/jotai/atoms/account';
import ServiceBase from '../ServiceBase';

import type { IDBAccount, IDBExternalAccount } from '../../dbs/local/types';
import type {
  ISignMessageParams,
  ISignTransactionParams,
} from '../../vaults/types';

// TODO rename to ServiceExternalWallet
type IListAllExternalWalletsResult = {
  wallets: {
    [impl: string]: IExternalWalletInfo[];
  };
};

function getExternalEvmUserAddresses(account: IDBExternalAccount): string[] {
  const addressValues = [
    ...Object.values(account.connectedAddresses ?? {}),
    account.address,
  ];
  return Array.from(
    new Set(
      addressValues
        .flatMap((value) => value?.split(',') ?? [])
        .map((address) => address.trim())
        .filter(Boolean),
    ),
  );
}

@backgroundClass()
class ServiceDappSide extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  async listAllWallets({
    impls,
  }: {
    impls: string[];
  }): Promise<IListAllExternalWalletsResult> {
    const result: IListAllExternalWalletsResult = {
      wallets: {},
    };
    // only web can list injected wallets by browser extension
    if (!platformEnv.isWeb) {
      return result;
    }
    for (const impl of impls) {
      const ctrl = await externalWalletFactory.getController({ impl });
      const { wallets } = await ctrl.listWallets();
      result.wallets[impl] = wallets;
    }
    return result;
  }

  @backgroundMethod()
  // @toastIfError() // use Dialog show loading or error
  async connectExternalWallet({
    connectionInfo,
    connectToWalletOptions,
  }: {
    connectionInfo: IExternalConnectionInfo;
    connectToWalletOptions?: IConnectToWalletOptions;
  }): Promise<IExternalConnectWalletResult> {
    const ctrl = await externalWalletFactory.getController({
      connectionInfo,
    });
    const { connector } = await this.getConnectorCached({
      connectionInfo,
      newConnection: true,
      connectToWalletOptions,
    });
    const connectResult = await ctrl.connectWallet({
      connector,
      connectToWalletOptions,
    });
    // reassign connectionInfo from connectResult to connector
    connector.connectionInfo =
      connectResult.connectionInfo || connector.connectionInfo;

    this.saveConnectorCache({
      connectionInfo: connectResult.connectionInfo,
      connector,
    });
    return connectResult;
  }

  disconnectingAccountIds = new Set<string>();

  private readonly disconnectListeners = new Set<(id: string) => void>();

  // Web DApp removes accounts without marking them disconnected in the atom.
  onAccountDisconnect(accountId: string, onDisconnect: () => void) {
    const listener = (id: string) => {
      if (id === accountId) onDisconnect();
    };
    this.disconnectListeners.add(listener);
    if (this.disconnectingAccountIds.has(accountId)) onDisconnect();
    return () => this.disconnectListeners.delete(listener);
  }

  async markExternalAccountsDisconnected({
    accountIds,
  }: {
    accountIds: string[];
  }) {
    const validIds = accountIds.filter(Boolean);
    if (!validIds.length) {
      return;
    }
    await externalWalletDisconnectedAccountIdsAtom.set((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of validIds) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }

  async clearExternalAccountsDisconnected({
    accountIds,
  }: {
    accountIds: string[];
  }) {
    const validIds = accountIds.filter(Boolean);
    if (!validIds.length) {
      return;
    }
    await externalWalletDisconnectedAccountIdsAtom.set((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of validIds) {
        if (next[id]) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }

  clearWalletConnectConnectorCache({ topic }: { topic: string }) {
    if (!topic) {
      return;
    }
    delete this.connectorCache[`walletconnect@${topic}`];
  }

  async disconnectExternalWallet({
    account,
    accountId,
    skipRemoveAccount = false,
  }: {
    account: IDBAccount | undefined;
    accountId?: string | undefined;
    skipRemoveAccount?: boolean;
  }) {
    const resolvedAccountId = account?.id || accountId || '';
    if (!resolvedAccountId) {
      return;
    }
    // Guard against re-entrancy between removeAccount and disconnectExternalWallet.
    if (this.disconnectingAccountIds.has(resolvedAccountId)) {
      return;
    }
    this.disconnectingAccountIds.add(resolvedAccountId);
    try {
      this.disconnectListeners.forEach((notify) => notify(resolvedAccountId));
      // eslint-disable-next-line no-param-reassign
      account =
        account ||
        (await this.backgroundApi.serviceAccount.getDBAccount({
          accountId: resolvedAccountId,
        }));
      if (!account) {
        await this.clearExternalAccountsDisconnected({
          accountIds: [resolvedAccountId],
        });
        return;
      }
      const externalAccount = account as IDBExternalAccount;

      const connectionInfo = externalAccount.connectionInfo;

      if (connectionInfo) {
        let shouldDestroyConnector = true;
        if (connectionInfo.walletConnect) {
          const topic = connectionInfo.walletConnect.topic;
          const { accounts } =
            await this.backgroundApi.serviceAccount.getWalletConnectDBAccounts({
              topic,
            });
          // only destroy connector when no other accounts using the same topic
          if (accounts?.length > 0) {
            shouldDestroyConnector = false;
          }
        }
        if (shouldDestroyConnector) {
          try {
            await this.destroyConnector({ connectionInfo });
          } catch (_error) {
            //
          }
        }
      }

      if (platformEnv.isWebDappMode) {
        await this.backgroundApi.serviceAccount.removeHyperLiquidAgentCredentialsByUserAddresses(
          {
            userAddresses: getExternalEvmUserAddresses(externalAccount),
          },
        );
        await this.clearExternalAccountsDisconnected({
          accountIds: [externalAccount.id],
        });
        if (!skipRemoveAccount) {
          await this.backgroundApi.serviceAccount.removeAccount({
            account: externalAccount,
          });
        }
      } else if (skipRemoveAccount) {
        await this.clearExternalAccountsDisconnected({
          accountIds: [externalAccount.id],
        });
      } else {
        await this.markExternalAccountsDisconnected({
          accountIds: [externalAccount.id],
        });
      }
    } finally {
      this.disconnectingAccountIds.delete(resolvedAccountId);
    }
  }

  connectorCache: {
    [cachedKey: string]: {
      connector: IExternalConnector;
    };
  } = {};

  @backgroundMethod()
  async activateConnector({
    connectionInfo,
  }: {
    connectionInfo: IExternalConnectionInfo;
  }) {
    await this.getConnectorCached({ connectionInfo });
  }

  buildConnectorCacheKey({
    connectionInfo,
  }: {
    connectionInfo: IExternalConnectionInfo;
  }) {
    let cachedKey = '';
    let accountId: string | undefined;
    if (connectionInfo.walletConnect?.topic) {
      cachedKey = `walletconnect@${connectionInfo.walletConnect.topic}`;
    } else {
      accountId = accountUtils.buildExternalAccountId({
        wcSessionTopic: undefined,
        connectionInfo,
      });
      cachedKey = accountId;
    }
    return {
      cachedKey,
      accountId,
    };
  }

  async getConnectorCached({
    connectionInfo,
    newConnection,
    connectToWalletOptions,
  }: {
    connectionInfo: IExternalConnectionInfo;
    newConnection?: boolean;
    connectToWalletOptions?: IConnectToWalletOptions;
  }) {
    let accountId: string | undefined = '';
    let cachedKey = '';

    if (newConnection && connectionInfo.walletConnect?.isNewConnection) {
      accountId = '';
      cachedKey = '';
    } else {
      ({ accountId, cachedKey } = this.buildConnectorCacheKey({
        connectionInfo,
      }));
    }

    let currentConnector: IExternalConnector | undefined =
      this.connectorCache[cachedKey]?.connector;

    if (currentConnector && newConnection) {
      if (!connectToWalletOptions?.skipDisconnectConnector) {
        // disconnect first to off events if create new connection
        await currentConnector.disconnect();
      }
      await this.destroyConnector({ connectionInfo, connectToWalletOptions });
      currentConnector = undefined;
    }

    if (!currentConnector) {
      currentConnector = await this.initConnector({
        connectionInfo,
        accountId,
        cachedKey,
        newConnection,
      });
    }

    return {
      connector: currentConnector,
    };
  }

  async initConnector({
    connectionInfo,
    accountId,
    cachedKey,
    newConnection,
  }: {
    connectionInfo: IExternalConnectionInfo;
    accountId: string | undefined;
    cachedKey: string;
    newConnection?: boolean;
  }) {
    const ctrl = await externalWalletFactory.getController({
      connectionInfo,
    });
    const { connector } = await ctrl.createConnector({
      connectionInfo,
    });
    ctrl.addEventListeners({ connector, accountId });
    if (!newConnection) {
      await connector.connect({ isReconnecting: true }); // should call connect() with isReconnecting=true to make event emitter working
    }
    if (cachedKey) {
      this.connectorCache[cachedKey] = { connector };
    }
    return connector;
  }

  saveConnectorCache({
    connectionInfo,
    connector,
  }: {
    connectionInfo: IExternalConnectionInfo;
    connector: IExternalConnector;
  }) {
    const { cachedKey } = this.buildConnectorCacheKey({
      connectionInfo,
    });
    this.connectorCache[cachedKey] = { connector };
  }

  async destroyConnector({
    connectionInfo,
    connectToWalletOptions,
  }: {
    connectionInfo: IExternalConnectionInfo;
    connectToWalletOptions?: IConnectToWalletOptions;
  }) {
    const ctrl = await externalWalletFactory.getController({
      connectionInfo,
    });
    const { connector } = await this.getConnectorCached({
      connectionInfo,
      connectToWalletOptions,
    });
    const { accountId, cachedKey } = this.buildConnectorCacheKey({
      connectionInfo,
    });
    ctrl.removeEventListeners({ connector, accountId });
    if (!connectToWalletOptions?.skipDisconnectConnector) {
      await connector.disconnect();
    }
    delete this.connectorCache[cachedKey];
  }

  @backgroundMethod()
  async syncAccountFromPeerWallet({
    accountId,
    networkId,
  }: {
    accountId: string;
    networkId: string;
  }) {
    const account = (await this.backgroundApi.serviceAccount.getDBAccount({
      accountId,
    })) as IDBExternalAccount;
    const { connector, ctrl } =
      await this.getExternalAccountControllerAndConnector({
        account,
      });
    await ctrl.syncAccountFromPeerWallet({
      account,
      networkId,
      connector,
    });
  }

  async getExternalAccountControllerAndConnector({
    account,
  }: {
    account: IDBExternalAccount;
  }) {
    const connectionInfo = account.connectionInfo;
    if (!connectionInfo) {
      throw new OneKeyLocalError(
        'sendTransaction ERROR: connectionInfo not found',
      );
    }
    const ctrl = await externalWalletFactory.getController({
      connectionInfo,
    });
    const { connector } = await this.getConnectorCached({
      connectionInfo,
      // newConnection // TODO open newConnection if wallet is disconnected
    });
    return { ctrl, connector };
  }

  async normalizeError<T>(fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (error) {
      const errorInfo = error as
        | {
            code: number;
            name: string;
            details: string;
          }
        | undefined;
      if (
        errorInfo &&
        errorInfo.code === 4001 &&
        errorInfo.name === 'UserRejectedRequestError' &&
        errorInfo.details
      ) {
        // convert viem Error to plainError; keep the code so callers can tell a
        // user rejection from an uncertain send failure
        throw new OneKeyLocalError({
          message: errorInfo.details,
          code: errorInfo.code,
        });
      }
      throw error;
    }
  }

  async sendTransaction({
    account,
    networkId,
    params,
  }: {
    account: IDBExternalAccount;
    networkId: string;
    params: ISignTransactionParams;
  }): Promise<ISignedTxPro> {
    return this.normalizeError(async () => {
      const { connector, ctrl } =
        await this.getExternalAccountControllerAndConnector({
          account,
        });

      await ctrl.checkNetworkOrAddressMatched({
        networkId,
        account,
        connector,
      });

      const result = await ctrl.sendTransaction({
        account,
        networkId,
        params,
        connector,
      });

      return result;
    });
  }

  async signMessage({
    account,
    networkId,
    params,
  }: {
    networkId: string;
    account: IDBExternalAccount;
    params: ISignMessageParams;
  }): Promise<ISignedMessagePro> {
    return this.normalizeError(async () => {
      const { connector, ctrl } =
        await this.getExternalAccountControllerAndConnector({
          account,
        });

      await ctrl.checkNetworkOrAddressMatched({
        networkId,
        account,
        connector,
      });

      const result = await ctrl.signMessage({
        account,
        networkId,
        params,
        connector,
      });

      return result;
    });
  }
}

export default ServiceDappSide;
