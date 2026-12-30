import { assign, isEmpty, isNil, uniqBy } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyInternalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';
import type { IDecodedTxAction } from '@onekeyhq/shared/types/tx';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { SimpleDbEntityBase } from '../base/SimpleDbEntityBase';

const { buildAccountLocalAssetsKey } = accountUtils;

function clearHistoryTxDisplayStatus(tx: IAccountHistoryTx) {
  if (!tx.displayStatus && !tx.displayStatusSource) {
    return tx;
  }
  const { displayStatus, displayStatusSource, ...rest } = tx;
  return rest;
}

// Only public-side rows are cached; private rows belong to the chain runtime.
export function canPersistLocalHistoryTx({
  tx,
}: {
  networkId: string;
  tx: IAccountHistoryTx;
}) {
  if (tx.privacyChainHistorySide === undefined) {
    // Rows with pool ids come from a local-wallet runtime; cache only if marked public.
    return tx.privacyChainHistoryPoolIds === undefined;
  }
  return tx.privacyChainHistorySide === 'public';
}

function clearHistoryTxsDisplayStatus(txs: IAccountHistoryTx[]) {
  return txs.map((tx) => clearHistoryTxDisplayStatus(tx));
}

function sanitizeLocalHistoryTxs({
  networkId,
  txs,
}: {
  networkId: string;
  txs: IAccountHistoryTx[];
}) {
  return clearHistoryTxsDisplayStatus(
    txs.filter((tx) => canPersistLocalHistoryTx({ networkId, tx })),
  );
}

// Ids ended at the owner until they gained a trailing row key. A row cached
// under the old id is cached again under the current id when the server next
// returns its transaction, and the two are never matched afterwards, so the
// transaction is listed twice once the server stops returning it. Keeps the
// row with the current id.
function dropRowsSupersededByCurrentId(txs: IAccountHistoryTx[]) {
  return txs.filter((tx) => {
    const { networkId, txid, xpub, owner } = tx.decodedTx;
    if (tx.id !== `${networkId}_${txid}_${xpub || owner}`) {
      return true;
    }
    return !txs.some(
      (other) =>
        other.decodedTx.txid === txid && other.id.startsWith(`${tx.id}_`),
    );
  });
}

function getStoredLocalHistoryNetworkId({
  key,
  txs,
}: {
  key: string;
  txs: IAccountHistoryTx[];
}) {
  // Keys are `${networkId}_...`; networkIds never contain '_'.
  const [prefix] = key.split('_');
  if (prefix && prefix.includes('--')) {
    return prefix;
  }
  return txs[0]?.decodedTx.networkId ?? '';
}

function clearLocalHistoryDisplayStatus(
  data?: ILocalHistory | null,
): ILocalHistory | undefined | null {
  if (!data) {
    return data;
  }
  return {
    ...data,
    pendingTxs: Object.fromEntries(
      Object.entries(data.pendingTxs ?? {}).map(([key, txs]) => [
        key,
        sanitizeLocalHistoryTxs({
          networkId: getStoredLocalHistoryNetworkId({ key, txs }),
          txs,
        }),
      ]),
    ),
    confirmedTxs: Object.fromEntries(
      Object.entries(data.confirmedTxs ?? {}).map(([key, txs]) => [
        key,
        dropRowsSupersededByCurrentId(
          sanitizeLocalHistoryTxs({
            networkId: getStoredLocalHistoryNetworkId({ key, txs }),
            txs,
          }),
        ),
      ]),
    ),
  };
}

export interface ILocalHistory {
  pendingTxs: Record<string, IAccountHistoryTx[]>; // Record<networkId_accountAddress/xpub, IAccountHistoryTx[]>
  confirmedTxs: Record<string, IAccountHistoryTx[]>; // Record<networkId_accountAddress/xpub, IAccountHistoryTx[]>
}

type ILocalHistoryUpdate = {
  networkId: string;
  accountAddress?: string;
  xpub?: string;
  confirmedTxs?: IAccountHistoryTx[];
  onChainHistoryTxs?: IAccountHistoryTx[];
  pendingTxs?: IAccountHistoryTx[];
  confirmedTxsToSave?: IAccountHistoryTx[];
  confirmedTxsToRemove?: IAccountHistoryTx[];
  pendingTxsToModify?: IAccountHistoryTx[];
};

export class SimpleDbEntityLocalHistory extends SimpleDbEntityBase<ILocalHistory> {
  entityName = 'localHistory';

  override enableCache = false;

  @backgroundMethod()
  override async getRawData() {
    const data = await super.getRawData();
    return clearLocalHistoryDisplayStatus(data);
  }

  @backgroundMethod()
  public async getLocalHistoryTxById({
    networkId,
    accountAddress,
    xpub,
    historyId,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    historyId: string;
  }) {
    if (!accountAddress && !xpub) {
      throw new OneKeyInternalError('accountAddress or xpub is required');
    }

    const key = buildAccountLocalAssetsKey({ networkId, accountAddress, xpub });

    const rawData = await this.getRawData();

    const pendingTxs = rawData?.pendingTxs?.[key] || [];
    const confirmedTxs = rawData?.confirmedTxs?.[key] || [];

    const tx = [...pendingTxs, ...confirmedTxs].find(
      (item) => item.id === historyId,
    );
    return tx ? clearHistoryTxDisplayStatus(tx) : undefined;
  }

  @backgroundMethod()
  public async getLocalPendingHistoryByNetwork({
    networkId,
  }: {
    networkId: string;
  }): Promise<{ pendingTxs: ILocalHistory['pendingTxs'] }> {
    const rawData = await this.getRawData();

    const pendingTxs = Object.fromEntries(
      Object.entries(rawData?.pendingTxs ?? {}).filter(([key]) =>
        key.startsWith(networkId),
      ),
    );

    return {
      pendingTxs: Object.fromEntries(
        Object.entries(pendingTxs).map(([key, txs]) => [
          key,
          sanitizeLocalHistoryTxs({ networkId, txs }),
        ]),
      ),
    };
  }

  // Drop pending/confirmed history belonging to deleted accounts and prune stale
  // pending txs. `validOwners` is the set of lowercased addresses/xpubs of all
  // surviving accounts. Pure-cache cleanup (re-derived from chain on next refresh).
  // See ServiceAppCleanup.cleanupOrphanedAssetCaches.
  @backgroundMethod()
  async removeOrphanData({ validOwners }: { validOwners: string[] }) {
    const existing = await this.getRawData();
    if (!existing) {
      return;
    }
    const validOwnerSet = new Set(validOwners.map((o) => o.toLowerCase()));
    await this.setRawData((rawData) => {
      // Trust the in-mutex fresh value, not the pre-mutex `existing` snapshot: a
      // concurrent clearRawData ("Clear cache" calls localHistory.clearRawData)
      // nulls the store, and `?? existing` would resurrect the cleared cache.
      const base = rawData;
      // Only orphan-filter (drop keys for removed accounts); do NOT age-prune
      // pendingTxs. ServiceFreshAddress derives "addresses occupied by a local
      // pending tx" from pendingTxs, so dropping a still-unconfirmed entry would
      // let BTC fresh-address hand back an address that is already in use — even
      // when the chain has not yet surfaced the tx. pendingTxs drains naturally
      // as txs confirm, and removed-account keys are still dropped below.
      const nextPending: Record<string, IAccountHistoryTx[]> = {};
      for (const [key, txs] of Object.entries(base?.pendingTxs ?? {})) {
        if (
          accountUtils.isLocalAssetsKeyOwnedBy({
            key,
            validOwners: validOwnerSet,
          })
        ) {
          nextPending[key] = txs;
        }
      }
      const nextConfirmed: Record<string, IAccountHistoryTx[]> = {};
      for (const [key, txs] of Object.entries(base?.confirmedTxs ?? {})) {
        if (
          accountUtils.isLocalAssetsKeyOwnedBy({
            key,
            validOwners: validOwnerSet,
          })
        ) {
          nextConfirmed[key] = txs;
        }
      }
      return {
        ...base,
        pendingTxs: nextPending,
        confirmedTxs: nextConfirmed,
      };
    });
  }

  @backgroundMethod()
  public async restoreLocalHistoryPendingTx({
    networkId,
    accountAddress,
    historyTx,
  }: {
    networkId: string;
    accountAddress: string;
    historyTx: IAccountHistoryTx;
  }): Promise<boolean> {
    if (
      !accountAddress ||
      historyTx.decodedTx.networkId !== networkId ||
      historyTx.decodedTx.status !== EDecodedTxStatus.Pending ||
      historyTx.replacedNextId
    ) {
      throw new OneKeyInternalError('Invalid pending history recovery');
    }
    const key = buildAccountLocalAssetsKey({ networkId, accountAddress });
    let restored = false;
    await this.setRawData((rawData) => {
      const pending = rawData?.pendingTxs?.[key] ?? [];
      const confirmed = rawData?.confirmedTxs?.[key] ?? [];
      // Check inside the storage lock: a confirmation or replacement may have
      // been recorded while the recovery's chain request was in flight.
      if (
        [...pending, ...confirmed].some(
          (tx) =>
            tx.id === historyTx.id ||
            tx.replacedPrevId === historyTx.id ||
            (!isNil(historyTx.decodedTx.nonce) &&
              tx.decodedTx.nonce === historyTx.decodedTx.nonce),
        )
      )
        return rawData ?? { pendingTxs: {}, confirmedTxs: {} };
      restored = true;
      return {
        ...rawData,
        confirmedTxs: rawData?.confirmedTxs ?? {},
        pendingTxs: {
          ...rawData?.pendingTxs,
          [key]: [clearHistoryTxDisplayStatus(historyTx), ...pending],
        },
      };
    });
    return restored;
  }

  @backgroundMethod()
  public async saveLocalHistoryPendingTxs({
    networkId,
    accountAddress,
    xpub,
    txs,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    txs: IAccountHistoryTx[];
  }) {
    return this.saveLocalHistoryTxs({
      networkId,
      accountAddress,
      xpub,
      pendingTxs: txs,
    });
  }

  @backgroundMethod()
  public async saveLocalHistoryConfirmedTxs({
    networkId,
    accountAddress,
    xpub,
    txs,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    txs: IAccountHistoryTx[];
  }) {
    return this.saveLocalHistoryTxs({
      networkId,
      accountAddress,
      xpub,
      confirmedTxs: txs,
    });
  }

  @backgroundMethod()
  public async updateLocalHistoryConfirmedTxs({
    networkId,
    accountAddress,
    xpub,
    confirmedTxsToSave,
    confirmedTxsToRemove,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    confirmedTxsToSave?: IAccountHistoryTx[];
    confirmedTxsToRemove?: IAccountHistoryTx[];
  }) {
    return this.batchUpdateLocalHistoryTxs([
      {
        networkId,
        accountAddress,
        xpub,
        confirmedTxsToSave,
        confirmedTxsToRemove,
      },
    ]);
  }

  @backgroundMethod()
  public async saveLocalHistoryTxs({
    networkId,
    accountAddress,
    xpub,
    pendingTxs,
    confirmedTxs,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    pendingTxs?: IAccountHistoryTx[];
    confirmedTxs?: IAccountHistoryTx[];
  }) {
    if (!accountAddress && !xpub) {
      throw new OneKeyInternalError('accountAddress or xpub is required');
    }

    const key = buildAccountLocalAssetsKey({ networkId, accountAddress, xpub });

    if (isEmpty(pendingTxs) && isEmpty(confirmedTxs)) return;
    const now = Date.now();
    const rawData = await this.getRawData();

    let finalPendingTxs = rawData?.pendingTxs?.[key] ?? [];
    let finalConfirmedTxs = rawData?.confirmedTxs?.[key] ?? [];

    if (pendingTxs) {
      const previousById = new Map(finalPendingTxs.map((tx) => [tx.id, tx]));
      const storablePendingTxs = sanitizeLocalHistoryTxs({
        networkId,
        txs: pendingTxs,
      });
      finalPendingTxs = uniqBy(
        [
          ...storablePendingTxs.map((tx) => {
            const previous = previousById.get(tx.id)?.decodedTx;
            const createdAt = Math.min(
              previous?.createdAt ?? now,
              tx.decodedTx.createdAt ?? now,
            );
            return {
              ...tx,
              decodedTx: {
                ...tx.decodedTx,
                createdAt,
                updatedAt: createdAt,
              },
            };
          }),
          ...finalPendingTxs,
        ],
        (tx) => tx.id,
      ).filter((tx) => tx.decodedTx.status === EDecodedTxStatus.Pending);
    }

    if (confirmedTxs) {
      finalConfirmedTxs = uniqBy(
        [
          ...sanitizeLocalHistoryTxs({ networkId, txs: confirmedTxs }),
          ...finalConfirmedTxs.map((tx) => clearHistoryTxDisplayStatus(tx)),
        ],
        (tx) => tx.id,
      ).filter((tx) => tx.decodedTx.status !== EDecodedTxStatus.Pending);
      finalConfirmedTxs = dropRowsSupersededByCurrentId(finalConfirmedTxs);
    }

    return this.setRawData({
      ...rawData,
      pendingTxs: assign({}, rawData?.pendingTxs, { [key]: finalPendingTxs }),
      confirmedTxs: assign({}, rawData?.confirmedTxs, {
        [key]: finalConfirmedTxs.slice(0, 50),
      }),
    });
  }

  @backgroundMethod()
  public async updateLocalHistoryPendingTxs({
    networkId,
    accountAddress,
    xpub,
    confirmedTxs,
    onChainHistoryTxs,
    pendingTxs: pendingTxsFromOut,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    confirmedTxs?: IAccountHistoryTx[];
    onChainHistoryTxs?: IAccountHistoryTx[];
    pendingTxs?: IAccountHistoryTx[];
  }) {
    return this.batchUpdateLocalHistoryTxs([
      {
        networkId,
        accountAddress,
        xpub,
        confirmedTxs,
        onChainHistoryTxs,
        pendingTxs: pendingTxsFromOut,
      },
    ]);
  }

  @backgroundMethod()
  async batchUpdateLocalHistoryTxs(params: ILocalHistoryUpdate[]) {
    if (!params.length) return;
    const result = await this.setRawDataTransaction({
      shouldCommit: () => true,
      build: (rawData) => this.buildLocalHistoryUpdate(rawData, params),
    });
    return result.committed ? (result.data ?? undefined) : undefined;
  }

  private buildLocalHistoryUpdate(
    rawData: ILocalHistory | null | undefined,
    params: ILocalHistoryUpdate[],
  ) {
    const pendingTxsToUpdateMap: Record<string, IAccountHistoryTx[]> = {};
    const confirmedTxsToUpdateMap: Record<string, IAccountHistoryTx[]> = {};

    for (const param of params) {
      const {
        networkId,
        accountAddress,
        xpub,
        confirmedTxs,
        onChainHistoryTxs,
        pendingTxs: pendingTxsFromOut,
        confirmedTxsToSave,
        confirmedTxsToRemove,
        pendingTxsToModify,
      } = param;
      if (!accountAddress && !xpub) {
        throw new OneKeyInternalError('accountAddress or xpub is required');
      }
      const key = buildAccountLocalAssetsKey({
        networkId,
        accountAddress,
        xpub,
      });

      // pendingTxsToUpdate build
      let pendingTxsToUpdate: IAccountHistoryTx[] | undefined;
      const currentPendingTxs =
        pendingTxsToUpdateMap[key] ?? rawData?.pendingTxs?.[key];
      if (pendingTxsFromOut) {
        if (isEmpty(pendingTxsFromOut) && isEmpty(currentPendingTxs)) {
          pendingTxsToUpdate = undefined;
        } else {
          pendingTxsToUpdate = pendingTxsFromOut;

          if (pendingTxsToModify?.length) {
            pendingTxsToUpdate = uniqBy(
              [...pendingTxsToModify, ...pendingTxsToUpdate],
              (tx) => tx.id,
            );
          }
        }
      } else {
        // eslint-disable-next-line no-lonely-if
        if (isEmpty(confirmedTxs) && isEmpty(onChainHistoryTxs)) {
          pendingTxsToUpdate = undefined;
        } else if (currentPendingTxs?.length) {
          //
          const newPendingTxs: IAccountHistoryTx[] = [];
          for (const pendingTx of currentPendingTxs) {
            const onChainHistoryTx = onChainHistoryTxs?.find(
              (item) =>
                item.id === pendingTx.id ||
                (item.originalId && item.originalId === pendingTx.id),
            );

            const confirmedTx = confirmedTxs?.find(
              (item) =>
                item.id === pendingTx.id ||
                (item.originalId && item.originalId === pendingTx.id),
            );

            if (!onChainHistoryTx && !confirmedTx) {
              const modifiedTx = pendingTxsToModify?.find(
                (modTx) => modTx.id === pendingTx.id,
              );
              newPendingTxs.push(modifiedTx || pendingTx);
            }
          }

          if (pendingTxsToModify?.length) {
            const existingIds = new Set(newPendingTxs.map((tx) => tx.id));
            const newModifiedTxs = pendingTxsToModify.filter(
              (tx) => !existingIds.has(tx.id),
            );
            newPendingTxs.push(...newModifiedTxs);
          }
          pendingTxsToUpdate = newPendingTxs;
        }
      }
      if (pendingTxsToUpdate) {
        pendingTxsToUpdateMap[key] = sanitizeLocalHistoryTxs({
          networkId,
          txs: pendingTxsToUpdate,
        });
      }

      // confirmedTxsToUpdate build
      let confirmedTxsToUpdate: IAccountHistoryTx[] | undefined;
      if (isEmpty(confirmedTxsToSave) && isEmpty(confirmedTxsToRemove)) {
        confirmedTxsToUpdate = undefined;
      } else {
        let finalConfirmedTxs =
          confirmedTxsToUpdateMap[key] ?? rawData?.confirmedTxs?.[key] ?? [];
        finalConfirmedTxs = uniqBy(
          [
            ...sanitizeLocalHistoryTxs({
              networkId,
              txs: confirmedTxsToSave ?? [],
            }),
            ...finalConfirmedTxs.map((tx) => clearHistoryTxDisplayStatus(tx)),
          ],
          (tx) => tx.id,
        );
        finalConfirmedTxs = dropRowsSupersededByCurrentId(finalConfirmedTxs);
        if (confirmedTxsToRemove && !isEmpty(confirmedTxsToRemove)) {
          finalConfirmedTxs = finalConfirmedTxs.filter(
            (tx) => !confirmedTxsToRemove.find((item) => item.id === tx.id),
          );
        }
        confirmedTxsToUpdate = finalConfirmedTxs.slice(0, 50);
      }
      if (confirmedTxsToUpdate) {
        confirmedTxsToUpdateMap[key] = confirmedTxsToUpdate;
      }
    }

    if (isEmpty(pendingTxsToUpdateMap) && isEmpty(confirmedTxsToUpdateMap))
      return undefined;
    return {
      data: {
        ...rawData,
        pendingTxs: assign({}, rawData?.pendingTxs, pendingTxsToUpdateMap),
        confirmedTxs: assign(
          {},
          rawData?.confirmedTxs,
          confirmedTxsToUpdateMap,
        ),
      },
    };
  }

  @backgroundMethod()
  public async updateLocalHistoryConfirmedTxStatus(params: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    txid: string;
    status: EDecodedTxStatus;
  }) {
    const { networkId, accountAddress, xpub, txid, status } = params;

    if (!accountAddress && !xpub) {
      throw new OneKeyInternalError('accountAddress or xpub is required');
    }
    const key = buildAccountLocalAssetsKey({ networkId, accountAddress, xpub });

    const rawData = await this.getRawData();

    const confirmedTxs = rawData?.confirmedTxs?.[key] || [];

    const targetTxIndex = confirmedTxs.findIndex(
      (tx) => tx.decodedTx.txid === txid,
    );

    if (targetTxIndex === -1) {
      return;
    }

    const targetTx = confirmedTxs[targetTxIndex];
    const updatedTx = clearHistoryTxDisplayStatus({
      ...targetTx,
      decodedTx: {
        ...targetTx.decodedTx,
        status,
      },
    });

    if (targetTx.decodedTx.status === status && targetTx === updatedTx) {
      return;
    }

    const updatedConfirmedTxs = [...confirmedTxs];
    updatedConfirmedTxs[targetTxIndex] = updatedTx;

    return this.setRawData({
      pendingTxs: rawData?.pendingTxs || {},
      confirmedTxs: assign({}, rawData?.confirmedTxs, {
        [key]: updatedConfirmedTxs,
      }),
    });
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryPendingTxs(
    params: {
      networkId: string;
      accountAddress: string;
      xpub?: string;
      tokenIdOnNetwork?: string;
    }[],
  ) {
    params.forEach(({ accountAddress, xpub }) => {
      if (!accountAddress && !xpub) {
        throw new OneKeyInternalError('accountAddress or xpub is required');
      }
    });

    const pendingTxs = (await this.getRawData())?.pendingTxs;

    let accountsPendingTxs = params.flatMap(
      ({ networkId, accountAddress, xpub }) => {
        const key = buildAccountLocalAssetsKey({
          networkId,
          accountAddress,
          xpub,
        });
        return pendingTxs?.[key] ?? [];
      },
    );

    accountsPendingTxs = this._arrangeLocalTxs({
      txs: accountsPendingTxs,
    });

    return accountsPendingTxs;
  }

  @backgroundMethod()
  public async getAccountLocalHistoryPendingTxs(params: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
    tokenIdOnNetwork?: string;
  }) {
    const { accountAddress, xpub, networkId, tokenIdOnNetwork } = params;

    if (!accountAddress && !xpub) {
      throw new OneKeyInternalError('accountAddress or xpub is required');
    }

    const key = buildAccountLocalAssetsKey({ networkId, accountAddress, xpub });

    let accountPendingTxs = (await this.getRawData())?.pendingTxs?.[key] ?? [];

    accountPendingTxs = this._arrangeLocalTxs({
      txs: accountPendingTxs,
      tokenIdOnNetwork,
    });

    return accountPendingTxs;
  }

  @backgroundMethod()
  public async getAccountLocalHistoryConfirmedTxs(params: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    tokenIdOnNetwork?: string;
  }) {
    const { accountAddress, xpub, networkId, tokenIdOnNetwork } = params;

    if (!accountAddress && !xpub) {
      throw new OneKeyInternalError('accountAddress or xpub is required');
    }

    const key = buildAccountLocalAssetsKey({ networkId, accountAddress, xpub });

    let accountConfirmedTxs =
      (await this.getRawData())?.confirmedTxs?.[key] || [];

    accountConfirmedTxs = this._arrangeLocalTxs({
      txs: accountConfirmedTxs,
      tokenIdOnNetwork,
    });

    return accountConfirmedTxs;
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryConfirmedTxs(
    params: {
      networkId: string;
      accountAddress?: string;
      xpub?: string;
      tokenIdOnNetwork?: string;
    }[],
  ) {
    params.forEach(({ accountAddress, xpub }) => {
      if (!accountAddress && !xpub) {
        throw new OneKeyInternalError('accountAddress or xpub is required');
      }
    });

    const confirmedTxs = (await this.getRawData())?.confirmedTxs;

    let accountsConfirmedTxs = params.flatMap(
      ({ networkId, accountAddress, xpub }) => {
        const key = buildAccountLocalAssetsKey({
          networkId,
          accountAddress,
          xpub,
        });
        return confirmedTxs?.[key] ?? [];
      },
    );

    accountsConfirmedTxs = this._arrangeLocalTxs({
      txs: accountsConfirmedTxs,
    });

    return accountsConfirmedTxs;
  }

  @backgroundMethod()
  async getPendingNonceList(props: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
  }): Promise<number[]> {
    const { accountAddress, xpub, networkId } = props;
    const pendingTxs = await this.getAccountLocalHistoryPendingTxs({
      accountAddress,
      xpub,
      networkId,
    });
    return pendingTxs.flatMap(({ decodedTx }) => {
      const { nonce } = decodedTx;
      if (typeof nonce !== 'number') return [];
      return decodedTx.txParseType === EParseTxType.RevokeDelegation
        ? [nonce, nonce + 1]
        : [nonce];
    });
  }

  @backgroundMethod()
  async getMaxPendingNonce(props: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
  }): Promise<number | null> {
    const nonceList = await this.getPendingNonceList(props);
    if (nonceList.length) {
      const nonce = Math.max(...nonceList);
      if (Number.isNaN(nonce) || nonce === Infinity || nonce === -Infinity) {
        return null;
      }
      return nonce;
    }
    return null;
  }

  @backgroundMethod()
  async getMinPendingNonce(props: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
  }): Promise<number | null> {
    const nonceList = await this.getPendingNonceList(props);
    if (nonceList.length) {
      const nonce = Math.min(...nonceList);
      if (Number.isNaN(nonce) || nonce === Infinity || nonce === -Infinity) {
        return null;
      }
      return nonce;
    }
    return null;
  }

  @backgroundMethod()
  async clearLocalHistoryPendingTxs() {
    return this.setRawData((rawData) => {
      const confirmedTxs = rawData?.confirmedTxs || {};
      return {
        ...rawData,
        pendingTxs: {},
        confirmedTxs,
      };
    });
  }

  async clearAccountLocalHistory({
    networkId,
    accountAddress,
    xpub,
  }: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
  }) {
    const key = buildAccountLocalAssetsKey({
      networkId,
      accountAddress,
      xpub,
    });
    return this.setRawData((rawData) => {
      const pendingTxs = { ...rawData?.pendingTxs };
      const confirmedTxs = { ...rawData?.confirmedTxs };
      delete pendingTxs[key];
      delete confirmedTxs[key];
      return { ...rawData, pendingTxs, confirmedTxs };
    });
  }

  @backgroundMethod()
  async clearLocalHistory() {
    return this.setRawData({
      pendingTxs: {},
      confirmedTxs: {},
    });
  }

  // Rows that name no fiat currency (locally built, or cached by older app
  // versions) were priced in the display currency of their time. Called with
  // the currency being left when the user switches, so those rows are
  // converted afterwards instead of being relabelled with the new symbol.
  @backgroundMethod()
  async stampUnknownFiatCurrency({ fiatCurrency }: { fiatCurrency: string }) {
    const stamp = (txsByKey?: Record<string, IAccountHistoryTx[]>) =>
      Object.fromEntries(
        Object.entries(txsByKey ?? {}).map(([key, txs]) => [
          key,
          txs.map((tx) => (tx.fiatCurrency ? tx : { ...tx, fiatCurrency })),
        ]),
      );
    return this.setRawData((rawData) => ({
      ...rawData,
      pendingTxs: stamp(rawData?.pendingTxs),
      confirmedTxs: stamp(rawData?.confirmedTxs),
    }));
  }

  private _getAccountLocalHistoryTxs(params: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
    txs: IAccountHistoryTx[];
  }) {
    const { accountAddress, xpub, networkId, txs } = params;

    if (xpub) {
      return txs.filter(
        (tx) =>
          tx.decodedTx.xpub?.toLowerCase() === xpub.toLowerCase() &&
          tx.decodedTx.networkId === networkId,
      );
    }

    return txs.filter(
      (tx) =>
        tx.decodedTx.owner.toLowerCase() === accountAddress.toLowerCase() &&
        tx.decodedTx.networkId === networkId,
    );
  }

  private _checkIsActionIncludesToken(params: {
    historyTx: IAccountHistoryTx;
    action: IDecodedTxAction;
    tokenIdOnNetwork: string;
  }) {
    const { action, tokenIdOnNetwork, historyTx } = params;

    const { assetTransfer, tokenApprove } = action;

    return (
      assetTransfer?.sends.find(
        (send) => send.tokenIdOnNetwork === tokenIdOnNetwork,
      ) ||
      assetTransfer?.receives.find(
        (receive) => receive.tokenIdOnNetwork === tokenIdOnNetwork,
      ) ||
      tokenApprove?.tokenIdOnNetwork === tokenIdOnNetwork ||
      (historyTx.decodedTx?.tokenIdOnNetwork === tokenIdOnNetwork &&
        tokenIdOnNetwork)
    );
  }

  private _arrangeLocalTxs({
    txs,
    tokenIdOnNetwork,
  }: {
    txs: IAccountHistoryTx[];
    tokenIdOnNetwork?: string;
  }) {
    let result = clearHistoryTxsDisplayStatus(txs).toSorted(
      (b, a) =>
        (a.decodedTx.updatedAt ?? a.decodedTx.createdAt ?? 0) -
        (b.decodedTx.updatedAt ?? b.decodedTx.createdAt ?? 0),
    );

    if (!isNil(tokenIdOnNetwork)) {
      result = result.filter(
        (tx) =>
          ([] as IDecodedTxAction[])
            .concat(tx.decodedTx.actions)
            .concat(tx.decodedTx.outputActions || [])
            .filter(
              (action) =>
                action &&
                this._checkIsActionIncludesToken({
                  historyTx: tx,
                  action,
                  tokenIdOnNetwork,
                }),
            ).length > 0,
      );
    }

    return result;
  }
}
