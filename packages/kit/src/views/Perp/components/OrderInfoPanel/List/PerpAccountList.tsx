import type { ReactElement } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  type IDebugRenderTrackerProps,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { MobileTradingTabEmpty } from '@onekeyhq/kit/src/components/MobileTradingTabEmpty';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsLedgerUpdatesAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsDepositOrderAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IDepositPending,
  IHex,
  IUserNonFundingLedgerUpdate,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { usePerpDepositOrder } from '../../../hooks/usePerpDeposit';
import { usePerpsAccountSelectionState } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { isPerpsAccountAddressMatched } from '../../../utils/accountScopedData';
import { AccountRow } from '../Components/AccountRow';

import { CommonTableListView, type IColumnConfig } from './CommonTableListView';

interface IPerpAccountListProps {
  isActive?: boolean;
  isMobile?: boolean;
  disableListScroll?: boolean;
  ListHeaderComponent?: ReactElement | null;
}

function MobileAccountHistoryLoadingSkeleton() {
  return (
    <YStack>
      {[0, 1, 2, 3].map((index) => (
        <XStack
          key={index}
          mx="$5"
          my="$2"
          p="$4"
          bg="$bgSubdued"
          borderRadius="$3"
          alignItems="center"
          gap="$3"
        >
          <Skeleton w="$10" h="$10" borderRadius="$full" />
          <YStack flex={1} gap="$1">
            <XStack justifyContent="space-between" alignItems="center">
              <Skeleton w="$12" h="$3.5" />
              <Skeleton w="$16" h="$3.5" />
            </XStack>
            <XStack justifyContent="space-between" alignItems="center">
              <Skeleton w="$10" h="$3" />
              <Skeleton w="$24" h="$3" />
            </XStack>
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
}

function PerpAccountList({
  isActive = true,
  isMobile,
  disableListScroll,
  ListHeaderComponent,
}: IPerpAccountListProps) {
  const intl = useIntl();
  const [ledger] = usePerpsLedgerUpdatesAtom();
  const [currentUser] = usePerpsActiveAccountAtom();
  const { isAccountSelectionResolved, isAccountSelectionPending } =
    usePerpsAccountSelectionState();
  const accountAddress = isAccountSelectionResolved
    ? currentUser?.accountAddress
    : undefined;
  const isCurrentLedger = isPerpsAccountAddressMatched({
    activeAccountAddress: accountAddress,
    dataAccountAddress: ledger.accountAddress,
  });
  const actions = useHyperliquidActions();
  const [currentListPage, setCurrentListPage] = useState(1);
  const { perpDepositOrder } = usePerpDepositOrder({
    accountId: currentUser?.accountId,
    indexedAccountId: currentUser?.indexedAccountId,
  });
  useEffect(() => {
    setCurrentListPage(1);
  }, [currentUser?.accountAddress]);
  useEffect(() => {
    if (isActive && accountAddress) {
      void actions.current.loadLedgerUpdatesByRest();
    }
  }, [accountAddress, actions, isActive]);

  const columnsConfig: IColumnConfig[] = useMemo(
    () => [
      {
        key: 'time',
        title: intl.formatMessage({ id: ETranslations.global_time }),
        minWidth: 140,
        align: 'left',
      },
      {
        key: 'status',
        title: intl.formatMessage({ id: ETranslations.global_status }),
        minWidth: 120,
        align: 'left',
      },
      {
        key: 'action',
        title: intl.formatMessage({ id: ETranslations.perp_account_action }),
        minWidth: 120,
        align: 'left',
        flex: 1,
      },
      {
        key: 'amount',
        title: intl.formatMessage({
          id: ETranslations.dexmarket_details_history_amount,
        }),
        minWidth: 140,
        align: 'left',
        flex: 1,
      },
      {
        key: 'fee',
        title: intl.formatMessage({ id: ETranslations.fee_fee }),
        minWidth: 100,
        align: 'right',
        flex: 1,
      },
    ],
    [intl],
  );

  const totalMinWidth = useMemo(
    () =>
      columnsConfig.reduce(
        (sum, col) => sum + (col.width || col.minWidth || 0),
        0,
      ),
    [columnsConfig],
  );
  const mergedData = useMemo(() => {
    if (!accountAddress) return [];
    const depositUpdates: IUserNonFundingLedgerUpdate[] = perpDepositOrder
      .filter(
        (order) =>
          !order.perpsAccountAddress ||
          isPerpsAccountAddressMatched({
            activeAccountAddress: accountAddress,
            dataAccountAddress: order.perpsAccountAddress,
          }),
      )
      .map((order: IPerpsDepositOrderAtom) => {
        const delta: IDepositPending = {
          type: 'deposit',
          usdc: order.amount,
          status: order.status,
        };
        return {
          time: order.time ?? Date.now(),
          hash: (order.toTxId || order.fromTxId || '0x') as IHex,
          delta,
        };
      })
      .filter((update) => update.delta.status === ESwapTxHistoryStatus.PENDING);

    const allUpdates = isCurrentLedger
      ? [...ledger.updates, ...depositUpdates]
      : depositUpdates;
    const sortedUpdates = allUpdates.toSorted((a, b) => b.time - a.time);

    const seenHashes = new Set<string>();
    return sortedUpdates.filter((update) => {
      if (!update.hash) {
        return true;
      }
      if (seenHashes.has(update.hash)) {
        return false;
      }
      seenHashes.add(update.hash);
      return true;
    });
  }, [accountAddress, isCurrentLedger, ledger.updates, perpDepositOrder]);

  const renderAccountRow = (
    item: IUserNonFundingLedgerUpdate,
    index: number,
  ) => {
    return (
      <AccountRow
        update={item}
        isMobile={isMobile}
        cellMinWidth={totalMinWidth}
        columnConfigs={columnsConfig}
        index={index}
      />
    );
  };

  const failed = ledger.isError && isCurrentLedger;
  const hasRows = mergedData.length > 0;
  const errorState = failed ? (
    <YStack
      flex={hasRows ? undefined : 1}
      alignItems="center"
      justifyContent="center"
      gap="$3"
    >
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.global_failed })}
      </SizableText>
      <Button
        testID="perp-account-history-retry"
        size="small"
        variant="secondary"
        onPress={() => actions.current.loadLedgerUpdatesByRest()}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </YStack>
  ) : undefined;

  const table = (
    <CommonTableListView
      listViewDebugRenderTrackerProps={useMemo(
        (): IDebugRenderTrackerProps => ({
          name: 'PerpAccountList',
          position: 'top-left',
        }),
        [],
      )}
      disableListScroll={disableListScroll}
      currentListPage={currentListPage}
      setCurrentListPage={setCurrentListPage}
      enablePagination
      paginationToBottom={isMobile}
      columns={columnsConfig}
      minTableWidth={totalMinWidth}
      data={mergedData}
      isMobile={isMobile}
      renderRow={renderAccountRow}
      mobileLoadingComponent={
        isMobile ? <MobileAccountHistoryLoadingSkeleton /> : undefined
      }
      // If account has no Perp address (unsupported or not created),
      // show empty state instead of skeleton loading.
      listLoading={
        isAccountSelectionPending ||
        (Boolean(accountAddress) &&
          (!isCurrentLedger || (!ledger.isLoaded && !failed)))
      }
      ListEmptyComponent={
        errorState ??
        (isMobile ? (
          <MobileTradingTabEmpty
            title={intl.formatMessage({
              id: ETranslations.perp_trade_history_empty,
            })}
          />
        ) : undefined)
      }
      emptyMessage={intl.formatMessage({
        id: ETranslations.perp_trade_history_empty,
      })}
      emptySubMessage={intl.formatMessage({
        id: ETranslations.perp_trade_history_empty_desc,
      })}
      ListHeaderComponent={hasRows ? ListHeaderComponent : null}
    />
  );

  // Pending deposits and incremental updates can arrive before the first
  // snapshot. The table omits its empty component once it has any rows.
  return (
    <>
      {hasRows ? errorState : null}
      {table}
    </>
  );
}

export { PerpAccountList };
