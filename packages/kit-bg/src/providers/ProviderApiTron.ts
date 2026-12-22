import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';
import { isNil } from 'lodash';
import { TronWeb, utils as tronWebUtils } from 'tronweb';

import {
  backgroundClass,
  permissionRequired,
  providerApiMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { NotImplemented } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import { EMessageTypesTron } from '@onekeyhq/shared/types/message';
import type {
  IAccountToken,
  ITronWatchAssetParameter,
} from '@onekeyhq/shared/types/token';

import { getTronTxRefBlockState } from '../vaults/impls/tron/refBlockUtils';

import ProviderApiBase from './ProviderApiBase';

import type { IProviderBaseBackgroundNotifyInfo } from './ProviderApiBase';
import type {
  ITronBlockRef,
  ITronRefBlockState,
} from '../vaults/impls/tron/refBlockUtils';
import type {
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';
import type { Types } from 'tronweb';

// The nodes the DApp's injected tronWeb builds its transactions on. Nile is the
// wallet's TRON testnet.
const TRON_SCAN_REQUESTED_URL = {
  main: 'https://api.trongrid.io',
  nile: 'https://nile.trongrid.io',
};

export const TRON_SCAN_HOST_WHITE_LIST = [
  'tronscan.org',
  'tronscan.io',
  'shasta.tronscan.org',
];

@backgroundClass()
class ProviderApiTron extends ProviderApiBase {
  public providerName = IInjectedProviderNames.tron;

  async tron_chainId(request: IJsBridgeMessagePayload) {
    const networks =
      await this.backgroundApi.serviceDApp.getConnectedNetworks(request);
    if (!isNil(networks?.[0]?.chainId)) {
      return hexUtils.hexlify(Number(networks?.[0]?.chainId));
    }
  }

  notifyDappAccountsChanged(info: IProviderBaseBackgroundNotifyInfo): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'wallet_events_accountsChanged',
        params: await this.tron_accounts({ origin, scope: this.providerName }),
      };
      return result;
    };
    info.send(data, info.targetOrigin);
  }

  notifyDappChainChanged(info: IProviderBaseBackgroundNotifyInfo): void {
    const data = async ({ origin }: { origin: string }) => {
      const result = {
        method: 'wallet_events_nodesChanged',
        params: {
          nodes: await this.tron_nodes({
            origin,
            scope: this.providerName,
          }),
          chainId: await this.tron_chainId({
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
  async tron_getProviderState(request: IJsBridgeMessagePayload) {
    const [accounts, nodes] = await Promise.all([
      this.tron_accounts(request),
      this.tron_nodes(request),
    ]);
    return {
      accounts,
      nodes,
    };
  }

  @providerApiMethod()
  async tron_getNodeInfo(request: IJsBridgeMessagePayload) {
    const { fullHost } = await this.tron_nodes(request);
    const tronWeb = new TronWeb({ fullHost });
    return tronWeb.trx.getNodeInfo();
  }

  @providerApiMethod()
  async tron_accounts(request: IJsBridgeMessagePayload) {
    const accountsInfo =
      await this.backgroundApi.serviceDApp.dAppGetConnectedAccountsInfo(
        request,
      );
    if (!accountsInfo) {
      return Promise.resolve([]);
    }
    return Promise.resolve(accountsInfo.map((i) => i.account?.address));

    // TODO auto connect
    // if (
    //   request.origin &&
    //   TRON_SCAN_HOST_WHITE_LIST.includes(new URL(request.origin).host)
    // ) {
    //   const { accountAddress } = getActiveWalletAccount();
    //   this.backgroundApi.serviceDapp.saveConnectedAccounts({
    //     site: {
    //       origin: request.origin,
    //     },
    //     address: accountAddress,
    //     networkImpl: IMPL_TRON,
    //   });
    //   return Promise.resolve([accountAddress]);
    // }
    // return Promise.resolve([]);
  }

  async tron_nodes(request: IJsBridgeMessagePayload) {
    let url = '';

    const networks =
      await this.backgroundApi.serviceDApp.getConnectedNetworks(request);

    if (networks[0]) {
      url = networks[0].isTestnet
        ? TRON_SCAN_REQUESTED_URL.nile
        : TRON_SCAN_REQUESTED_URL.main;
    } else {
      url = TRON_SCAN_REQUESTED_URL.main;
    }

    return Promise.resolve({
      fullHost: url,
      fullNode: url,
      solidityNode: url,
      eventServer: url,
    });
  }

  @providerApiMethod()
  async tron_requestAccounts(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    console.log('ProviderTron.tron_requestAccounts', request);
    const accounts = await this.tron_accounts(request);
    if (accounts && accounts.length) {
      return accounts;
    }
    await this.backgroundApi.serviceDApp.openConnectionModal(request);
    return this.tron_accounts(request);
  }

  @permissionRequired()
  @providerApiMethod()
  async tron_signTransaction(
    request: IJsBridgeMessagePayload,
    transaction: any,
  ): Promise<Types.SignedTransaction> {
    defaultLogger.discovery.dapp.dappRequest({ request });

    // Guard against what-you-see-is-not-what-you-sign spoofing: a DApp may keep
    // the raw_data_hex/txID of one contract (e.g. unlimited approval) while
    // rewriting the raw_data JSON to look like a harmless TRX transfer. The
    // confirm UI renders from raw_data, but the signature is computed over txID,
    // so a mismatch lets the user approve something different from what they see.
    // txCheck re-serializes raw_data and verifies it matches raw_data_hex/txID
    // (the bytes actually signed). Reject before any confirm UI is shown.
    let isTxConsistent = false;
    try {
      isTxConsistent = tronWebUtils.transaction.txCheck(transaction);
    } catch {
      isTxConsistent = false;
    }
    if (!isTxConsistent) {
      throw web3Errors.rpc.invalidParams(
        'Tron transaction raw_data does not match raw_data_hex/txID',
      );
    }

    const { account, accountInfo: { networkId, accountId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];

    for (const contract of (transaction as Types.Transaction).raw_data
      .contract) {
      // A permission-based multisig owner can differ from the signing account.
      if (
        !(
          typeof contract.Permission_id === 'number' &&
          Number.isInteger(contract.Permission_id) &&
          contract.Permission_id > 0
        )
      ) {
        const value = contract.parameter.value as { owner_address?: string };
        this.assertAccountAddress(account, value.owner_address, (address) =>
          TronWeb.address.toHex(address).toLowerCase(),
        );
      }
    }

    await this._assertBuiltForConnectedNetwork({
      request,
      networkId: networkId ?? '',
      transaction: transaction as Types.Transaction,
    });

    const result =
      await this.backgroundApi.serviceDApp.openSignAndSendTransactionModal({
        request,
        encodedTx: transaction,
        accountId: accountId ?? '',
        networkId: networkId ?? '',
        signOnly: true,
      });

    return JSON.parse(result.rawTx) as Types.SignedTransaction;
  }

  // The confirm page names the connected network, while mainnet and the
  // testnets share keys and addresses: a transaction built on mainnet and
  // approved on a testnet connection is a valid mainnet transaction. So a
  // testnet connection signs nothing that references a mainnet block, and
  // nothing when it cannot tell. The other way round yields a signature no
  // chain of value accepts, so a mainnet connection is not made to wait on
  // the lookup.
  private async _assertBuiltForConnectedNetwork({
    request,
    networkId,
    transaction,
  }: {
    request: IJsBridgeMessagePayload;
    networkId: string;
    transaction: Types.Transaction;
  }) {
    const network = await this.backgroundApi.serviceNetwork.getNetwork({
      networkId,
    });
    if (!network.isTestnet) {
      return;
    }

    // Mainnet is asked, not the testnet: it is the chain the signature must
    // not be valid on, and the one whose nodes the wallet depends on anyway.
    let onMainnet: ITronRefBlockState | undefined;
    let onConnected: ITronRefBlockState | undefined;
    let lookupFailed: true | undefined;
    try {
      onMainnet = await this._getRefBlockState({
        networkId: getNetworkIdsMap().trx,
        transaction,
      });
      // A block the mainnet node cannot rule out is only cleared by being a
      // block of the connected testnet.
      if (onMainnet === 'unseen') {
        onConnected = await this._getRefBlockState({ networkId, transaction });
      }
    } catch {
      // A node that cannot be asked clears nothing.
      lookupFailed = true;
    }
    if (onMainnet === 'foreign' || onConnected === 'own') {
      return;
    }

    // The DApp is only told the request was refused: what each node said is
    // what tells a transaction of another network from a node that failed.
    // A node's error can repeat what it was sent, so only the fact is kept.
    defaultLogger.discovery.dapp.dappSignRefusedOnNetworkCheck({
      origin: request.origin,
      networkId,
      onMainnet,
      onConnected,
      lookupFailed,
    });
    if (onMainnet === 'own' || onMainnet === 'unreadable') {
      throw web3Errors.rpc.invalidParams(
        'Tron transaction was not built for the connected network',
      );
    }
    throw web3Errors.rpc.resourceUnavailable(
      'Unable to verify that the Tron transaction was built for the connected network',
    );
  }

  private async _getRefBlockState({
    networkId,
    transaction,
  }: {
    networkId: string;
    transaction: Types.Transaction;
  }): Promise<ITronRefBlockState> {
    const getBlock = async (
      height?: number,
    ): Promise<ITronBlockRef | undefined> => {
      const [block] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<{
          number?: string;
          hash?: string;
          timestamp?: string;
        } | null>({
          networkId,
          body: [
            {
              route: 'rpc',
              params: {
                method: 'eth_getBlockByNumber',
                params: [
                  height === undefined ? 'latest' : `0x${height.toString(16)}`,
                  false,
                ],
              },
            },
          ],
        });
      const number = parseInt(block?.number ?? '', 16);
      if (!block?.hash || !Number.isSafeInteger(number)) {
        return undefined;
      }
      return {
        number,
        id: hexUtils.stripHexPrefix(block.hash),
        timestamp: parseInt(block.timestamp ?? '', 16) * 1000,
      };
    };
    // How old a node's head is tells how far the node may lag. That is read
    // against the later of two clocks, as each can run late: the device's
    // when it is set wrong, the server time estimate when the device slept
    // since it was taken. Failing to get an estimate is not a failed lookup,
    // it leaves the head's age unknown.
    await systemTimeUtils.ensureFreshServerTime().catch(() => false);
    const serverNow = systemTimeUtils.getEstimatedServerTime();
    return getTronTxRefBlockState({
      encodedTx: transaction,
      getBlock,
      now:
        serverNow === undefined ? undefined : Math.max(serverNow, Date.now()),
    });
  }

  @permissionRequired()
  @providerApiMethod()
  async signMessageV1(
    _request: IJsBridgeMessagePayload,
    _message: string,
  ): Promise<string> {
    throw new NotImplemented();
  }

  @permissionRequired()
  @providerApiMethod()
  async signMessageV2(
    request: IJsBridgeMessagePayload,
    message: string,
    address?: string,
  ): Promise<string> {
    defaultLogger.discovery.dapp.dappRequest({ request });

    const { account, accountInfo: { networkId, accountId } = {} } = (
      await this.getAccountsInfo(request)
    )[0];
    if (address !== undefined) {
      this.assertAccountAddress(account, address, (value) =>
        TronWeb.address.toHex(value).toLowerCase(),
      );
    }

    const result = (await this.backgroundApi.serviceDApp.openSignMessageModal({
      request,
      unsignedMessage: {
        type: EMessageTypesTron.SIGN_MESSAGE_V2,
        message,
      },
      accountId: accountId ?? '',
      networkId: networkId ?? '',
    })) as string;

    return result;
  }

  @providerApiMethod()
  async wallet_watchAsset(
    request: IJsBridgeMessagePayload,
    params: ITronWatchAssetParameter,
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

  // TIP6963 Api
  @providerApiMethod()
  async eth_chainId(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this.tron_chainId(request);
  }

  @providerApiMethod()
  async eth_requestAccounts(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this.tron_requestAccounts(request);
  }

  @providerApiMethod()
  async wallet_accounts(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this.tron_accounts(request);
  }

  @providerApiMethod()
  async wallet_switchEthereumChain(
    request: IJsBridgeMessagePayload,
    { chainId: _chainId }: { chainId: string },
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    throw new NotImplemented();
  }

  @providerApiMethod()
  async personal_sign(
    request: IJsBridgeMessagePayload,
    message: string,
    address?: string,
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    const messageBuffer = hexUtils.stringToUtf8Bytes(message);
    const messageStr = Buffer.from(messageBuffer).toString('hex');
    return this.signMessageV2(request, messageStr, address);
  }

  @providerApiMethod()
  async eth_signTransaction(
    request: IJsBridgeMessagePayload,
    transaction: any,
  ) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    return this.tron_signTransaction(request, transaction);
  }

  // https://tronweb.network/docu/docs/API%20List/trx/multiSign
  @providerApiMethod()
  async eth_multiSign(request: IJsBridgeMessagePayload, _transaction: any) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    throw new NotImplemented();
  }

  // https://tronweb.network/docu/docs/API%20List/trx/signTypedData/
  @providerApiMethod()
  async eth_signTypedData(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });
    throw new NotImplemented();
  }

  @providerApiMethod()
  async wallet_disconnect(request: IJsBridgeMessagePayload) {
    defaultLogger.discovery.dapp.dappRequest({ request });

    const { origin } = request;
    if (!origin) {
      return;
    }
    await this.backgroundApi.serviceDApp.disconnectWebsite({
      origin,
      storageType: 'injectedProvider',
    });
  }
}

export default ProviderApiTron;
