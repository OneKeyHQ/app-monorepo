import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type {
  IBorrowHistory,
  IStakeHistoriesResponse,
  IStakeHistory,
  IStakingInfo,
} from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { getBorrowTxTitle } from '../../../Borrow/borrowTxTitle';
import {
  type IBorrowHistoryListItem,
  buildBorrowHistoryListItemKey,
  getBorrowHistoryActionForLocalTx,
  getBorrowHistoryActionLabelId,
  getBorrowHistoryFilterItems,
} from '../../../Borrow/pages/borrowHistoryList.utils';
import {
  buildPendingStakeHistory,
  pendingStakeHistoryType,
  resolvePendingTokenLogo,
} from '../../../Staking/pages/HistoryList/pendingHistory';

import type { IntlShape } from 'react-intl';

// One transaction as the History page shows it (P438, D430), from a lending
// market's history or a vault's
export type IEarnHistoryRow = {
  key: string;
  networkId: string;
  txHash: string;
  // The action: Supply, Withdraw, Borrow, Repay, or the vault's own
  title: string;
  // Milliseconds; 0 when unknown
  timestamp: number;
  amount?: string;
  direction: 'send' | 'receive';
  tokenSymbol?: string;
  logoURI?: string;
  // The network badge on the logo
  networkLogoURI?: string;
  // The wallet's own record of the transaction, for its details page
  historyTx?: IAccountHistoryTx;
};

export type IEarnHistorySection = {
  title: string;
  data: IEarnHistoryRow[];
  isPending?: boolean;
};

export type IEarnHistoryFilterItem = { label: string; value: string };

export type IEarnHistoryData = {
  sections: IEarnHistorySection[];
  filterItems: IEarnHistoryFilterItem[];
  // A vault's history is on one network: where its account address links to
  networkId?: string;
};

export type IVaultLocalHistoryItem = Pick<IAccountHistoryTx, 'decodedTx'> & {
  stakingInfo: IStakingInfo;
};

const byNewest = (a: IEarnHistoryRow, b: IEarnHistoryRow) =>
  b.timestamp - a.timestamp;

// The list by day, newest first
export function groupEarnHistoryByDay(
  rows: IEarnHistoryRow[],
): IEarnHistorySection[] {
  const sections = new Map<string, IEarnHistorySection>();
  rows.toSorted(byNewest).forEach((row) => {
    const title = formatDate(new Date(row.timestamp), {
      hideTimeForever: true,
    });
    const section = sections.get(title);
    if (section) {
      section.data.push(row);
    } else {
      sections.set(title, { title, data: [row] });
    }
  });
  return Array.from(sections.values());
}

function withPendingSection({
  sections,
  pendingRows,
  intl,
}: {
  sections: IEarnHistorySection[];
  pendingRows: IEarnHistoryRow[];
  intl: IntlShape;
}): IEarnHistorySection[] {
  if (!pendingRows.length) {
    return sections;
  }
  return [
    {
      title: intl.formatMessage({ id: ETranslations.global_pending }),
      data: pendingRows.toSorted(byNewest),
      isPending: true,
    },
    ...sections,
  ];
}

const HIDDEN_LOCAL_LENDING_STATUSES = new Set<EDecodedTxStatus>([
  EDecodedTxStatus.Failed,
  EDecodedTxStatus.Dropped,
  EDecodedTxStatus.Removed,
]);

// A lending market's history: the server's records, plus the wallet's own
// collateral switches the server does not list (pending ones first)
export function buildLendingHistoryData({
  historyResp,
  localTxs,
  provider,
  networkId,
  marketAddress,
  filterType,
  intl,
}: {
  historyResp: IBorrowHistory;
  localTxs: IAccountHistoryTx[];
  provider: string;
  networkId: string;
  marketAddress: string;
  filterType: string;
  intl: IntlShape;
}): IEarnHistoryData {
  const networkMap = new Map(
    historyResp.networks.map((network) => [network.networkId, network]),
  );
  const tokenMap = new Map(
    historyResp.tokens.map((token) => [token.info.address, token]),
  );
  const toRow = (
    item: IBorrowHistoryListItem,
    extra: {
      token?: IBorrowHistory['tokens'][number];
      historyTx?: IAccountHistoryTx;
      protocolLogoURI?: string;
    },
  ): IEarnHistoryRow => {
    // The action in the app's language (LOANS-22); the server's title for one
    // it doesn't know
    const labelId = getBorrowHistoryActionLabelId(item.type);
    const tokenSymbol = extra.token?.info.symbol;
    return {
      key: buildBorrowHistoryListItemKey(item),
      networkId: item.networkId,
      txHash: item.txHash,
      title: labelId ? intl.formatMessage({ id: labelId }) : item.title,
      timestamp: item.timestamp,
      amount: item.amount && tokenSymbol ? item.amount : undefined,
      direction: item.direction,
      tokenSymbol,
      logoURI: extra.token?.info.logoURI || extra.protocolLogoURI,
      networkLogoURI: networkMap.get(item.networkId)?.logoURI,
      historyTx: extra.historyTx,
    };
  };

  const remoteRows = historyResp.list.map((item) =>
    toRow(item, { token: tokenMap.get(item.tokenAddress) }),
  );
  const remoteTxHashes = new Set(
    historyResp.list.map((item) => item.txHash.toLowerCase()),
  );
  const pendingRows: IEarnHistoryRow[] = [];
  const settledLocalRows: IEarnHistoryRow[] = [];
  localTxs.forEach((tx) => {
    if (HIDDEN_LOCAL_LENDING_STATUSES.has(tx.decodedTx.status)) {
      return;
    }
    const action = getBorrowHistoryActionForLocalTx({
      tx,
      provider,
      networkId,
      marketAddress,
    });
    if (!action || (filterType !== 'all' && action !== filterType)) {
      return;
    }
    const txHash = tx.decodedTx.txid;
    if (!txHash || remoteTxHashes.has(txHash.toLowerCase())) {
      return;
    }
    const actionToken = tx.stakingInfo?.send ?? tx.stakingInfo?.receive;
    const token = actionToken
      ? tokenMap.get(actionToken.token.address) ||
        historyResp.tokens.find(
          (item) =>
            item.info.networkId === actionToken.token.networkId &&
            item.info.address.toLowerCase() ===
              actionToken.token.address.toLowerCase(),
        )
      : undefined;
    const row = toRow(
      {
        networkId: tx.decodedTx.networkId,
        txHash,
        title:
          getBorrowTxTitle({ intl, stakingInfo: tx.stakingInfo }) ?? action,
        amount: actionToken?.amount ?? '',
        tokenAddress: actionToken?.token.address ?? '',
        timestamp: tx.decodedTx.updatedAt ?? tx.decodedTx.createdAt ?? 0,
        type: action,
        direction: tx.stakingInfo?.send ? 'send' : 'receive',
      },
      {
        token,
        historyTx: tx,
        protocolLogoURI: tx.stakingInfo?.protocolLogoURI,
      },
    );
    if (tx.decodedTx.status === EDecodedTxStatus.Pending) {
      pendingRows.push(row);
    } else {
      settledLocalRows.push(row);
    }
  });

  return {
    sections: withPendingSection({
      sections: groupEarnHistoryByDay([...remoteRows, ...settledLocalRows]),
      pendingRows,
      intl,
    }),
    filterItems: getBorrowHistoryFilterItems(
      {
        all: intl.formatMessage({ id: ETranslations.global_all }),
        ...historyResp.filter,
      },
      (id) => intl.formatMessage({ id }),
    ),
  };
}

// A vault's filter: the server's choices under its own labels, All first
export function getVaultHistoryFilterItems(
  filter: Record<string, string>,
): IEarnHistoryFilterItem[] {
  return Object.keys(filter)
    .toSorted((a, b) => Number(b === 'all') - Number(a === 'all'))
    .map((value) => ({ value, label: filter[value] }));
}

export function resolveVaultHistoryLogo({
  item,
  isPending,
  network,
  networks,
  tokenMap,
}: {
  item: IStakeHistory;
  isPending: boolean;
  network?: IStakeHistoriesResponse['network'];
  networks?: IStakeHistoriesResponse['networks'];
  tokenMap?: IStakeHistoriesResponse['tokenMap'];
}): string | undefined {
  const token = item.token?.info;
  if (token?.logoURI) {
    return token.logoURI;
  }
  if (isPending && token) {
    return resolvePendingTokenLogo({ token, network, networks });
  }
  if (networks?.length) {
    return networks.find((o) => o.networkId === item.networkId)?.logoURI;
  }
  if (tokenMap && item.type === 'stake') {
    const uri = tokenMap[item.tokenAddress]?.logoURI;
    if (uri) {
      return uri;
    }
  }
  return network?.logoURI;
}

// A vault's history: the server's records, plus the wallet's own staking
// transactions the server has not indexed yet, as pending (localItems is
// unset where they are not read)
export function buildVaultHistoryData({
  historyResp,
  localItems,
  filterType,
  labelFn,
  intl,
}: {
  historyResp: IStakeHistoriesResponse;
  localItems?: IVaultLocalHistoryItem[];
  filterType: string;
  labelFn: (label: string) => string;
  intl: IntlShape;
}): IEarnHistoryData {
  const { network, networks, tokenMap } = historyResp;
  const filter = historyResp.filter ?? {};
  const toRow = (item: IStakeHistory, isPending: boolean): IEarnHistoryRow => {
    const logoURI = resolveVaultHistoryLogo({
      item,
      isPending,
      network,
      networks,
      tokenMap,
    });
    const networkLogoURI =
      networks?.find((o) => o.networkId === item.networkId)?.logoURI ??
      (network?.networkId === item.networkId ? network.logoURI : undefined);
    return {
      key: [
        item.networkId,
        item.txHash,
        item.type,
        item.tokenAddress,
        item.direction,
        item.amount,
        item.timestamp,
        item.title,
      ].join(':'),
      networkId: item.networkId,
      txHash: item.txHash,
      title: item.title ?? '',
      // The server's records are in seconds, the wallet's own in milliseconds
      timestamp: isPending ? item.timestamp : item.timestamp * 1000,
      amount: item.amount,
      direction: item.direction,
      tokenSymbol: item.token?.info?.symbol,
      logoURI,
      // No badge on a network's own logo, shown where the token has none
      networkLogoURI:
        networkLogoURI && networkLogoURI !== logoURI
          ? networkLogoURI
          : undefined,
    };
  };

  const remoteRows = historyResp.list.map((item) =>
    toRow(
      {
        ...item,
        // An EVM address may come in either case, as in the lending history
        token: historyResp.tokens.find(
          (token) =>
            token?.info?.address?.toLowerCase() ===
              item.tokenAddress?.toLowerCase() &&
            token?.info?.networkId === item.networkId,
        ),
      },
      false,
    ),
  );
  const indexed = new Set(
    historyResp.list.map((entry) => entry.txHash.toLowerCase()),
  );
  const pendingRows = (localItems ?? [])
    .filter(
      ({ decodedTx, stakingInfo }) =>
        !indexed.has(decodedTx.txid.toLowerCase()) &&
        (filterType === 'all' ||
          pendingStakeHistoryType(stakingInfo, filter) === filterType),
    )
    .map((item) =>
      toRow(
        buildPendingStakeHistory({
          decodedTx: item.decodedTx,
          stakingInfo: item.stakingInfo,
          title: labelFn(item.stakingInfo.label),
          tokens: historyResp.tokens,
        }),
        true,
      ),
    );

  return {
    sections: withPendingSection({
      sections: groupEarnHistoryByDay(remoteRows),
      pendingRows,
      intl,
    }),
    filterItems: getVaultHistoryFilterItems(filter),
    networkId: network?.networkId,
  };
}
