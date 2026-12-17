import { debounce } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ISignedMessageDecodeFailure } from '@onekeyhq/shared/src/logger/scopes/signatureRecord/scenes/normal';
import { isEip712TypedDataMethod } from '@onekeyhq/shared/src/utils/eip712Utils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type {
  IBaseSignedMessageContentType,
  IConnectedSite,
  ICreateSignedMessageParams,
  ICreateSignedTransactionParams,
  ISignatureItemQueryParams,
  ISignedMessage,
  ISignedTransaction,
} from '@onekeyhq/shared/types/signatureRecord';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';
import { EDecodedTxActionType } from '@onekeyhq/shared/types/tx';

import localDb from '../dbs/local/localDb';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';

import ServiceBase from './ServiceBase';

import type { IDBSignedMessage } from '../dbs/local/types';

type ISignMessageHistoryParams = Pick<
  ICreateSignedMessageParams,
  'networkId' | 'message' | 'signingContext'
> & {
  accountId: string;
  sourceInfo?: IDappSourceInfo;
};

const SIGNED_MESSAGE_CONTEXT_VERSION = 2;
const TYPED_DATA_SCOPE_CONTEXT_VERSION = 3;

type ISignatureStore =
  | ELocalDBStoreNames.SignedMessage
  | ELocalDBStoreNames.SignedTransaction
  | ELocalDBStoreNames.ConnectedSite;

// One active search per history tab in the background runtime. Keep only
// ordered IDs, never the messages, transaction JSON or enriched records.
async function findSignatureIds(
  name: ISignatureStore,
  networkId?: string,
  address?: string,
) {
  const { records } = await localDb.getAllRecords({ name });
  const ids = records
    .filter((item) => {
      if ('networkIds' in item) {
        return (
          (!networkId || item.networkIds.includes(networkId)) &&
          (!address ||
            item.addresses.some((value) =>
              value.toLowerCase().includes(address),
            ))
        );
      }
      return (
        (!networkId || item.networkId === networkId) &&
        (!address || item.address.toLowerCase().includes(address))
      );
    })
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .map((item) => item.id);
  return { ids, count: records.length };
}
const signatureIndexes = new Map<
  ISignatureStore,
  {
    networkId?: string;
    address?: string;
    lookup: ReturnType<typeof findSignatureIds>;
  }
>();

async function getSignaturePage<T extends ISignatureStore>(
  name: T,
  params: ISignatureItemQueryParams = {},
) {
  const { limit, offset = 0 } = params;
  const networkId =
    params.networkId !== getNetworkIdsMap().onekeyall
      ? params.networkId
      : undefined;
  const address = params.address?.toLowerCase();
  if (!networkId && !address) {
    return (await localDb.getAllRecords({ name, limit, offset })).records;
  }

  let index = signatureIndexes.get(name);
  if (
    index &&
    offset > 0 &&
    index.networkId === networkId &&
    index.address === address
  ) {
    // Count also covers writes made outside this service.
    const { count } = await localDb.getRecordsCount({ name });
    if (
      count !== (await index.lookup).count ||
      signatureIndexes.get(name) !== index
    )
      index = undefined;
  } else {
    index = undefined;
  }
  if (!index) {
    const lookup = findSignatureIds(name, networkId, address);
    index = { networkId, address, lookup };
    signatureIndexes.set(name, index);
    void lookup.catch(() => {
      if (signatureIndexes.get(name)?.lookup === lookup)
        signatureIndexes.delete(name);
    });
  }
  const { ids } = await index.lookup;
  const { afterId } = params;
  let start = offset;
  if (afterId !== undefined && ids[offset - 1] !== afterId) {
    const anchor = ids.indexOf(afterId);
    // A clear removed the anchor. Never append an unrelated new history.
    if (anchor < 0) return [];
    start = anchor + 1;
  }
  const page = ids.slice(
    start,
    limit === undefined ? undefined : start + limit,
  );
  if (!page.length) return [];
  // Both Realm and IndexedDB return records in requested ID order.
  const { records } = await localDb.getRecordsByIds({ name, ids: page });
  return records.filter((item) => item !== null && item !== undefined);
}

function signedMessageContextFallback(reason: ISignedMessageDecodeFailure) {
  defaultLogger.signatureRecord.normal.failToDecodeSignedMessageContext(reason);
  return { contentType: 'text' } as const;
}

function readSignedMessageContentType(
  contentType: string,
): Pick<ISignedMessage, 'contentType' | 'signingContext'> {
  if (contentType === 'json' || contentType === 'text') {
    return { contentType };
  }
  let value: unknown;
  try {
    value = JSON.parse(contentType);
  } catch {
    return signedMessageContextFallback('invalid_json');
  }
  if (!Array.isArray(value) || typeof value[0] !== 'number') {
    return signedMessageContextFallback('invalid_structure');
  }
  // V1's optional fourth slot stored the effective SpaceSwap payload.
  const [version, type, method, signedPayload, scope] = value as unknown[];
  const hasScope = version === TYPED_DATA_SCOPE_CONTEXT_VERSION;
  if (
    version !== 1 &&
    version !== SIGNED_MESSAGE_CONTEXT_VERSION &&
    !hasScope
  ) {
    return signedMessageContextFallback('unsupported_version');
  }
  if (value.length < 3 || value.length > (hasScope ? 5 : 4)) {
    return signedMessageContextFallback('invalid_structure');
  }
  if (
    (type !== 'json' && type !== 'text') ||
    typeof method !== 'string' ||
    !method ||
    (signedPayload !== undefined &&
      signedPayload !== null &&
      typeof signedPayload !== 'string')
  ) {
    return signedMessageContextFallback('invalid_field_type');
  }
  const typedDataScope =
    hasScope && scope === 'domain_only' && isEip712TypedDataMethod(method)
      ? scope
      : undefined;
  if (hasScope && !typedDataScope) {
    defaultLogger.signatureRecord.normal.failToDecodeSignedMessageContext(
      'invalid_field_type',
    );
  }
  return {
    contentType: type,
    signingContext: {
      method,
      ...(typeof signedPayload === 'string' && { signedPayload }),
      ...(typedDataScope && { typedDataScope }),
    },
  };
}

@backgroundClass()
class ServiceSignature extends ServiceBase {
  private debouncedAddConnectedSite:
    | ((url: string, networkIds: string[], addresses: string[]) => void)
    | null = null;

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  public async addSignedMessage(params: ICreateSignedMessageParams) {
    const { signingContext, ...record } = params;
    try {
      // Version the existing string slot. The message column stays verbatim.
      await localDb.addSignedMessage({
        ...record,
        contentType: signingContext
          ? JSON.stringify([
              signingContext.typedDataScope
                ? TYPED_DATA_SCOPE_CONTEXT_VERSION
                : SIGNED_MESSAGE_CONTEXT_VERSION,
              record.contentType,
              signingContext.method,
              signingContext.signedPayload,
              ...(signingContext.typedDataScope
                ? [signingContext.typedDataScope]
                : []),
            ])
          : record.contentType,
      });
    } catch {
      defaultLogger.signatureRecord.normal.failToCreateSignedMessage();
    } finally {
      signatureIndexes.delete(ELocalDBStoreNames.SignedMessage);
    }
  }

  @backgroundMethod()
  public async getSignedMessages(
    params?: ISignatureItemQueryParams,
  ): Promise<ISignedMessage[]> {
    const records = await getSignaturePage(
      ELocalDBStoreNames.SignedMessage,
      params,
    );
    const promises = records.map(
      async ({ contentType, ...item }: IDBSignedMessage) => {
        const network = await this.backgroundApi.serviceNetwork.getNetwork({
          networkId: item.networkId,
        });
        return {
          ...item,
          ...readSignedMessageContentType(contentType),
          network,
        };
      },
    );
    return Promise.all(promises);
  }

  @backgroundMethod()
  public async addSignedTransaction(params: ICreateSignedTransactionParams) {
    try {
      await localDb.addSignedTransaction(params);
    } catch (e: unknown) {
      const errMsg = (e as Error).message;
      defaultLogger.signatureRecord.normal.failToCreateSignedTransaction({
        params,
        error: errMsg,
      });
      console.error(errMsg);
    } finally {
      signatureIndexes.delete(ELocalDBStoreNames.SignedTransaction);
    }
  }

  @backgroundMethod()
  public async getSignedTransactions(
    params?: ISignatureItemQueryParams,
  ): Promise<ISignedTransaction[]> {
    const records = await getSignaturePage(
      ELocalDBStoreNames.SignedTransaction,
      params,
    );
    const promises = records.map(async (item) => {
      const { dataStringify, ...rest } = item;
      const data = JSON.parse(dataStringify) as ISignedTransaction['data'];
      const network = await this.backgroundApi.serviceNetwork.getNetwork({
        networkId: item.networkId,
      });
      const vaultSettings =
        await this.backgroundApi.serviceNetwork.getVaultSettings({
          networkId: network.id,
        });
      return {
        ...rest,
        data,
        network,
        vaultSettings,
      };
    });
    return Promise.all(promises);
  }

  @backgroundMethod()
  public async addConnectedSite(params: {
    url: string;
    items: { networkId: string; address: string }[];
  }) {
    const { url, items } = params;
    const networkIds = items.map((item) => item.networkId);
    const addresses = items.map((item) => item.address);

    // Lazy initialization of the debounced function
    if (!this.debouncedAddConnectedSite) {
      this.debouncedAddConnectedSite = debounce(
        this._addConnectedSiteToDb.bind(this),
        500,
      );
    }

    // Avoid repeated calls to dApp or UI hooks
    this.debouncedAddConnectedSite(url, networkIds, addresses);
  }

  private async _addConnectedSiteToDb(
    url: string,
    networkIds: string[],
    addresses: string[],
  ) {
    try {
      await localDb.addConnectedSite({ url, networkIds, addresses });
    } catch (e) {
      const errMsg = (e as Error).message;
      defaultLogger.signatureRecord.normal.failToAddConnectedSite({
        params: { url, networkIds, addresses },
        error: errMsg,
      });
      console.error(errMsg);
    } finally {
      signatureIndexes.delete(ELocalDBStoreNames.ConnectedSite);
    }
  }

  @backgroundMethod()
  public async getFirstConnectedSites() {
    const { records } = await localDb.getAllRecords({
      name: ELocalDBStoreNames.ConnectedSite,
    });
    return records?.[0];
  }

  @backgroundMethod()
  public async getAllConnectedSites(query?: {
    limit?: number;
    offset?: number;
  }) {
    const { records } = await localDb.getAllRecords({
      name: ELocalDBStoreNames.ConnectedSite,
      limit: query?.limit,
      offset: query?.offset,
    });
    return records;
  }

  @backgroundMethod()
  public async getAllConnectedSitesCount() {
    return localDb.getRecordsCount({
      name: ELocalDBStoreNames.ConnectedSite,
    });
  }

  @backgroundMethod()
  public async getConnectedSites(
    params?: ISignatureItemQueryParams,
  ): Promise<IConnectedSite[]> {
    const records = await getSignaturePage(
      ELocalDBStoreNames.ConnectedSite,
      params,
    );
    const data = records.map(async (item) => {
      const { url, networkIds } = item;
      const logo =
        await this.backgroundApi.serviceDiscovery.buildWebsiteIconUrl(url);
      const networks = await Promise.all(
        networkIds.map((o) =>
          this.backgroundApi.serviceNetwork.getNetwork({
            networkId: o,
          }),
        ),
      );
      return { ...item, logo, networks } as IConnectedSite;
    });
    return Promise.all(data);
  }

  private async addSignedTransactionFromSend(
    data: ISendTxOnSuccessData,
    sourceInfo?: IDappSourceInfo,
  ) {
    const { signedTx, decodedTx } = data;
    const actions = decodedTx.actions;
    const networkId = decodedTx.networkId;
    const address = decodedTx.signer;
    const swapInfo = signedTx.swapInfo;
    const stakingInfo = signedTx.stakingInfo;
    let title = 'OneKey Wallet';
    if (sourceInfo?.origin) {
      title = uriUtils.getHostNameFromUrl({ url: sourceInfo?.origin });
    } else if (swapInfo) {
      const providerName = swapInfo.swapBuildResData.result?.info?.providerName;
      if (providerName) {
        title = providerName;
      }
    } else if (stakingInfo) {
      title = stakingInfo.protocol;
    }
    if (swapInfo) {
      const fromToken = swapInfo.sender.token;
      const toToken = swapInfo.receiver.token;
      await this.addSignedTransaction({
        networkId,
        address,
        title,
        hash: signedTx.txid,
        data: {
          type: ETransactionType.SWAP,
          fromNetworkId: fromToken.networkId,
          toNetworkId: toToken.networkId,
          fromAmount: swapInfo.sender.amount,
          toAmount: swapInfo.receiver.amount,
          fromToken: {
            name: fromToken.name ?? toToken.symbol,
            symbol: fromToken.symbol,
            logoURI: fromToken.logoURI,
            address: fromToken.contractAddress,
          },
          toToken: {
            name: toToken.name ?? toToken.symbol,
            symbol: toToken.symbol,
            logoURI: toToken.logoURI,
            address: toToken.contractAddress,
          },
        },
      });
      return;
    }
    if (stakingInfo) {
      await this.addSignedTransaction({
        networkId,
        address,
        title,
        hash: signedTx.txid,
        data: {
          type: ETransactionType.EARN,
          label: stakingInfo.label,
          send: stakingInfo.send,
          receive: stakingInfo.receive,
        },
      });
      return;
    }
    const hasPrivateMetadata = Boolean(
      (signedTx.encodedTx as { privacy?: unknown } | undefined)?.privacy ||
      (decodedTx.extraInfo as { privacy?: unknown } | undefined)?.privacy,
    );
    if (hasPrivateMetadata) {
      // Do not archive clear token, amount, or recipient for private transactions.
      await this.addSignedTransaction({
        networkId,
        address,
        title,
        hash: signedTx.txid,
        data: {
          type: ETransactionType.CONTRACT_INTERACTION,
        },
      });
      return;
    }
    if (actions.length < 1) {
      return;
    }
    const approveAction = actions.find(
      (action) => action.type === EDecodedTxActionType.TOKEN_APPROVE,
    );
    if (approveAction && approveAction.tokenApprove) {
      const tokenApprove = approveAction.tokenApprove;
      if (tokenApprove) {
        await this.addSignedTransaction({
          networkId,
          address,
          title,
          hash: signedTx.txid,
          data: {
            type: ETransactionType.APPROVE,
            amount: tokenApprove.amount,
            token: {
              name: tokenApprove.name,
              symbol: tokenApprove.symbol,
              address: tokenApprove.tokenIdOnNetwork,
              logoURI: tokenApprove.icon,
            },
            isUnlimited: tokenApprove.isInfiniteAmount,
          },
        });
      }
      return;
    }
    const transferAction = actions.find(
      (action) => action.type === EDecodedTxActionType.ASSET_TRANSFER,
    );
    if (transferAction && transferAction.assetTransfer) {
      const tokens = transferAction.assetTransfer.sends;
      const tokenSent = tokens.find((token) => !token.isNative) || tokens[0];
      if (tokenSent) {
        await this.addSignedTransaction({
          networkId,
          address,
          title,
          hash: signedTx.txid,
          data: {
            type: ETransactionType.SEND,
            amount: tokenSent.amount,
            token: {
              name: tokenSent.name,
              symbol: tokenSent.symbol,
              address: tokenSent.tokenIdOnNetwork,
              logoURI: tokenSent.icon,
            },
          },
        });
        return;
      }
    }
    await this.addSignedTransaction({
      networkId,
      address,
      title,
      hash: signedTx.txid,
      data: {
        type: ETransactionType.CONTRACT_INTERACTION,
      },
    });
  }

  @backgroundMethod()
  async addItemFromSendProcess(
    data: ISendTxOnSuccessData,
    sourceInfo?: IDappSourceInfo,
  ) {
    try {
      await this.addSignedTransactionFromSend(data, sourceInfo);
    } catch (e) {
      console.error(e);
    }
  }

  private async addSignMessageFromDapp(data: ISignMessageHistoryParams) {
    const { sourceInfo, networkId, accountId, message, signingContext } = data;
    const title = sourceInfo?.origin
      ? uriUtils.getHostNameFromUrl({ url: sourceInfo?.origin })
      : 'OneKey Wallet';
    const address =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        networkId,
        accountId,
      });
    const getContentType = (str: string): IBaseSignedMessageContentType => {
      try {
        const obj = JSON.parse(str);
        return typeof obj === 'object' ? 'json' : 'text';
      } catch {
        return 'text';
      }
    };
    await this.addSignedMessage({
      networkId,
      address,
      title,
      message,
      contentType: getContentType(signingContext?.signedPayload ?? message),
      signingContext,
    });
  }

  @backgroundMethod()
  async addItemFromSignMessage(data: ISignMessageHistoryParams) {
    try {
      await this.addSignMessageFromDapp(data);
    } catch (e) {
      console.error(e);
    }
  }

  @backgroundMethod()
  async deleteAllSignatureRecords() {
    try {
      await localDb.removeAllSignedTransaction();
      await localDb.removeAllSignedMessage();
      await localDb.removeAllConnectedSite();
    } finally {
      signatureIndexes.clear();
    }
  }
}

export default ServiceSignature;
