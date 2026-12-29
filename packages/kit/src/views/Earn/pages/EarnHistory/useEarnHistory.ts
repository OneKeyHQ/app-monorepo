import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { useEarnTxLabel } from '../../../Staking/hooks/useEarnTxLabel';

import {
  buildLendingHistoryData,
  buildVaultHistoryData,
} from './earnHistoryData';

import type {
  IEarnHistoryData,
  IVaultLocalHistoryItem,
} from './earnHistoryData';

const HISTORY_POLLING_INTERVAL = 30 * 1000;

// What the History page reads, from either history
export type IEarnHistoryState = {
  result?: IEarnHistoryData;
  isLoading?: boolean;
  run: () => Promise<void>;
  filterType: string;
  onFilterTypeChange: (filterType: string) => void;
  // Opened on one kind of transaction: no filter to change
  hideFilter: boolean;
  // A rebate is paid to the account: its rows name the address instead
  rebate?: { address: string; networkId?: string };
};

export type ILendingHistoryParams = {
  accountId: string;
  networkId: string;
  provider: string;
  marketAddress: string;
  type?: string;
};

export function useLendingHistory({
  accountId,
  networkId,
  provider,
  marketAddress,
  type,
}: ILendingHistoryParams): IEarnHistoryState {
  const intl = useIntl();
  const [filterType, setFilterType] = useState(type || 'all');
  // The list shown is the one read for the filter picked: another filter's
  // (a failed switch) is never shown under it
  const readKey = JSON.stringify([
    accountId,
    networkId,
    provider,
    marketAddress,
    filterType,
  ]);
  const {
    result: read,
    isLoading,
    run,
  } = usePromiseResult(
    async (): Promise<{ key: string; data: IEarnHistoryData }> => {
      if (!provider || !networkId || !marketAddress) {
        return { key: readKey, data: { sections: [], filterItems: [] } };
      }
      const [historyResp, localHistoryResp] = await Promise.all([
        backgroundApiProxy.serviceStaking.getBorrowHistory({
          accountId,
          networkId,
          provider,
          marketAddress,
          type: filterType,
        }),
        backgroundApiProxy.serviceHistory
          .fetchAccountHistory({ accountId, networkId })
          .catch((error) => {
            defaultLogger.staking.page.workflowDiagnostic(
              { flow: 'borrow', step: 'readLocalHistory', networkId },
              error,
            );
            return undefined;
          }),
      ]);
      return {
        key: readKey,
        data: buildLendingHistoryData({
          historyResp,
          localTxs: localHistoryResp?.txs ?? [],
          provider,
          networkId,
          marketAddress,
          filterType,
          intl,
        }),
      };
    },
    [accountId, networkId, provider, marketAddress, filterType, intl, readKey],
    { watchLoading: true, pollingInterval: HISTORY_POLLING_INTERVAL },
  );
  const result = read?.key === readKey ? read.data : undefined;
  return {
    result,
    isLoading,
    run,
    filterType,
    onFilterTypeChange: setFilterType,
    hideFilter: Boolean(type),
  };
}

export type IVaultHistoryParams = {
  accountId: string;
  networkId: string;
  symbol: string;
  provider: string;
  stakeTag?: string;
  protocolVault?: string;
  filterType?: string;
};

export function useVaultHistory({
  accountId,
  networkId,
  symbol,
  provider,
  stakeTag,
  protocolVault,
  filterType: initialFilterType,
}: IVaultHistoryParams): IEarnHistoryState {
  const intl = useIntl();
  const labelFn = useEarnTxLabel();
  const [filterType, setFilterType] = useState(initialFilterType || 'all');
  // The list shown is the one read for the filter picked: another filter's
  // (a failed switch) is never shown under it
  const readKey = JSON.stringify([
    accountId,
    networkId,
    symbol,
    provider,
    protocolVault,
    stakeTag,
    filterType,
  ]);
  const {
    result: read,
    isLoading,
    run,
  } = usePromiseResult(
    async (): Promise<{ key: string; data: IEarnHistoryData }> => {
      const historyResp =
        await backgroundApiProxy.serviceStaking.getStakeHistory({
          accountId,
          networkId,
          symbol,
          provider,
          protocolVault,
          type: filterType,
        });
      let localItems: IVaultLocalHistoryItem[] | undefined;
      if (filterType !== 'rebate' && stakeTag) {
        try {
          // The wallet's own transactions, read fresh first
          await backgroundApiProxy.serviceHistory.fetchAccountHistory({
            accountId,
            networkId,
          });
          localItems =
            await backgroundApiProxy.serviceStaking.fetchLocalStakingHistory({
              accountId,
              networkId,
              stakeTag,
            });
        } catch (error) {
          // The server's history still shows, without the pending rows
          defaultLogger.staking.page.workflowDiagnostic(
            { flow: 'earn', step: 'readLocalHistory', networkId },
            error,
          );
        }
      }
      return {
        key: readKey,
        data: buildVaultHistoryData({
          historyResp,
          localItems,
          filterType,
          labelFn,
          intl,
        }),
      };
    },
    [
      accountId,
      networkId,
      symbol,
      provider,
      protocolVault,
      filterType,
      stakeTag,
      labelFn,
      intl,
      readKey,
    ],
    { watchLoading: true, pollingInterval: HISTORY_POLLING_INTERVAL },
  );
  const result = read?.key === readKey ? read.data : undefined;

  // Rebate rows carry the address they paid to: only under the Rebate filter,
  // whichever filter the page was opened on
  const isRebate = filterType === 'rebate';
  const addressNetworkId = result?.networkId;
  const { result: rebateAddress } = usePromiseResult(
    async () =>
      isRebate && addressNetworkId
        ? backgroundApiProxy.serviceAccount.getAccountAddressForApi({
            networkId: addressNetworkId,
            accountId,
          })
        : '',
    [isRebate, addressNetworkId, accountId],
  );
  // Only once the address is read: an empty one would open nothing
  const rebate = useMemo(
    () =>
      isRebate && rebateAddress
        ? { address: rebateAddress, networkId: addressNetworkId }
        : undefined,
    [isRebate, rebateAddress, addressNetworkId],
  );

  return {
    result,
    isLoading,
    run,
    filterType,
    onFilterTypeChange: setFilterType,
    hideFilter: false,
    rebate,
  };
}
