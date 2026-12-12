import { memo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  IconButton,
  Popover,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import type { ColorTokens } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { resolveHealthFactorValueColor } from '../../../Borrow/components/healthFactorValueColor';
import { DottedUnderlineText } from '../../../Staking/components/ProtocolDetails/DottedUnderline';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import {
  LOAN_HEALTH_TEXT_COLOR,
  getLoanHealthTone,
} from '../../pages/EarnLoanRouter/loanRouter.utils';
import { EarnAccountMarketsError } from '../desktopHome/EarnAccountMarketsError';
import {
  EarnDesktopLoanAssetFilter,
  EarnDesktopLoanFailedRow,
  EarnDesktopLoanNetApy,
  EarnDesktopLoanPairIcons,
  EarnDesktopLoansGhostFrame,
  EarnDesktopLoansMoreRows,
  formatEarnLoanPairRate,
  useEarnDesktopOpenLoanPair,
  useEarnLoanPairList,
} from '../desktopHome/EarnDesktopBorrowTab';
import {
  EARN_DESKTOP_LOAN_LTV,
  readLoanHealth,
  summarizeLoanPosition,
} from '../desktopHome/earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from '../desktopHome/earnDesktopHomeCopy';
import { EarnDesktopPillScroller } from '../desktopHome/EarnDesktopPillScroller';
import { EarnDesktopSearchField } from '../desktopHome/EarnDesktopSearchField';
import {
  useEarnDesktopYourLoansProps,
  useEarnYourLoansEntries,
} from '../desktopHome/EarnDesktopYourLoans';
import { EasedSection } from '../desktopHome/EarnEasedSection';
import { ASTERISK_DROP } from '../desktopHome/EarnTickingTotal';
import { EarnEmptyState } from '../EarnEmptyState';
import { EARN_LIST_ROW_GAP, EARN_SECTION_GAP } from '../earnListRhythm';
import { EarnPhoneSectionTitle } from '../EarnPhoneSectionTitle';
import { NetworkFilterControl } from '../NetworkFilterControl';

import type { IEarnHomeModel } from './useEarnHomeModel';
import type {
  IEarnDesktopLoanPair,
  IEarnDesktopMarketReserves,
  IEarnDesktopWalletNetworkGroup,
} from '../desktopHome/earnDesktopHome.utils';
import type { IEarnDesktopYourLoansProps } from '../desktopHome/EarnDesktopYourLoans';
import type { IEarnDesktopAccountMarket } from '../desktopHome/useEarnDesktopHomeData';

// The home's list rows, as the Loans preview draws them
const ROW_HEIGHT = 56;
// The network pill beside the search, as the picks above it are drawn
const NETWORK_TRIGGER_PROPS = {
  pl: '$3',
  pr: '$2',
  h: '$8',
  borderRadius: '$full',
  pressStyle: { bg: '$bgActive' },
} as const;

// A loan's size the eye hides, its asterisks dropped onto the line the
// figures fill, as the home's other amounts
function LoanRowAmount({ value }: { value: number }) {
  const { symbol: currency } = useCurrency();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  return (
    <NumberSizeableTextWrapper
      hideValue
      size="$bodyMd"
      color="$textSubdued"
      formatter="value"
      formatterOptions={{ currency }}
      numberOfLines={1}
      y={
        isHidden
          ? Math.round(getFontSize('$bodyMd') * ASTERISK_DROP)
          : undefined
      }
    >
      {String(value)}
    </NumberSizeableTextWrapper>
  );
}

/**
 * One row per loan (P401): the market, what is borrowed in it, and its
 * Health Factor in the Borrow page's color, both in view. The row opens the
 * market's card in My portfolio, which holds the collateral (P152, P160)
 */
function BasicLoanRow({
  entry,
  onOpenMarket,
}: {
  entry: IEarnDesktopAccountMarket;
  onOpenMarket: (market: IBorrowMarketItem) => void;
}) {
  const intl = useIntl();
  const { market } = entry;
  const marketLabel = getBorrowMarketLabel(market);
  const position = summarizeLoanPosition(entry.reserves);
  const health = readLoanHealth(entry.healthFactor);
  let healthColor: ColorTokens | undefined;
  if (health.detail) {
    healthColor = resolveHealthFactorValueColor(health.detail);
  } else if (health.value !== undefined) {
    healthColor = LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(health.value)];
  }
  return (
    <ListItem
      testID={`earn-phone-your-loan-${buildBorrowMarketKey(market)}`}
      role="button"
      aria-label={`${marketLabel}, ${market.network.name}`}
      minHeight={ROW_HEIGHT}
      gap="$3"
      userSelect="none"
      onPress={() => onOpenMarket(market)}
    >
      <ProtocolImage
        logoURI={market.logoURI}
        networkLogoURI={market.network.logoURI}
      />
      <YStack flex={1} minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1}>
          {marketLabel}
        </SizableText>
        <XStack ai="center" gap="$1" minWidth={0}>
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={0}
          >
            {intl.formatMessage({
              id: ETranslations.wallet_defi_asset_type_borrowed,
            })}
          </SizableText>
          <LoanRowAmount value={position.debtValue} />
        </XStack>
      </YStack>
      <YStack ai="flex-end" flexShrink={0}>
        <SizableText
          size="$bodyLgMedium"
          color={healthColor}
          numberOfLines={1}
          fontVariant={['tabular-nums']}
        >
          {health.text || '–'}
        </SizableText>
        <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
          {intl.formatMessage({ id: ETranslations.defi_health_factor })}
        </SizableText>
      </YStack>
    </ListItem>
  );
}

const LoanRow = memo(BasicLoanRow);

function LoanRowSkeleton() {
  return (
    <ListItem minHeight={ROW_HEIGHT} gap="$3">
      <Skeleton w="$9" h="$9" borderRadius="$2" />
      <YStack flex={1} gap="$2">
        <Skeleton w={96} h={14} borderRadius="$2" />
        <Skeleton w={72} h={12} borderRadius="$2" />
      </YStack>
      <YStack ai="flex-end" gap="$2">
        <Skeleton w={40} h={14} borderRadius="$2" />
        <Skeleton w={84} h={12} borderRadius="$2" />
      </YStack>
    </ListItem>
  );
}

/**
 * Your loans over the pairs: every loan, never folded (HOME-23), the
 * riskiest first; a market whose read failed keeps a row with Retry. With no
 * loan the section isn't there (P464)
 */
function EarnPhoneYourLoans({
  loans,
  isLoaded,
  hasError,
  onRetry,
  failedMarkets,
  accountScope,
  onOpenMarket,
}: IEarnDesktopYourLoansProps) {
  const earnCopy = useEarnDesktopHomeCopy();
  const { sortedLoans, failed, pendingCount } = useEarnYourLoansEntries({
    loans,
    isLoaded,
    hasError,
    onRetry,
    failedMarkets,
    accountScope,
  });
  const rows: ReactNode[] = sortedLoans.map((entry) => (
    <LoanRow
      key={buildBorrowMarketKey(entry.market)}
      entry={entry}
      onOpenMarket={onOpenMarket}
    />
  ));
  if (onRetry) {
    failed.forEach((market) => {
      rows.push(
        market ? (
          <EarnDesktopLoanFailedRow
            key={`failed-${buildBorrowMarketKey(market)}`}
            market={market}
            isWide={false}
            onRetry={onRetry}
          />
        ) : (
          <YStack key="failed" px="$pagePadding">
            <EarnAccountMarketsError
              testID="earn-phone-your-loans-retry"
              title={earnCopy.loadFailed}
              onRetry={onRetry}
            />
          </YStack>
        ),
      );
    });
  }
  Array.from({ length: pendingCount }).forEach((_, index) => {
    rows.push(<LoanRowSkeleton key={`skeleton-${index}`} />);
  });
  return (
    // The rows come and go with the room under them, easing the list below
    <EasedSection>
      {rows.length ? (
        <YStack testID="earn-phone-your-loans" pb="$5">
          <EarnPhoneSectionTitle
            title={earnCopy.yourLoans}
            testID="earn-phone-your-loans-title"
          />
          <YStack gap={EARN_LIST_ROW_GAP}>{rows}</YStack>
        </YStack>
      ) : null}
    </EasedSection>
  );
}

// "Net APY (50% LTV)" over the rates: a tap says what it means (P478)
function NetApyLabel() {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const ltv = `${EARN_DESKTOP_LOAN_LTV * 100}%`;
  const label = earnCopy.loanNetApyHeader(ltv);
  return (
    <Popover
      title={intl.formatMessage({ id: ETranslations.defi_net_apy })}
      renderTrigger={
        <Stack
          testID="earn-phone-loans-net-apy-info"
          role="button"
          aria-label={label}
          cursor="pointer"
          userSelect="none"
        >
          <DottedUnderlineText
            size="$bodySmMedium"
            color="$textSubdued"
            numberOfLines={1}
          >
            {label}
          </DottedUnderlineText>
        </Stack>
      }
      renderContent={
        <SizableText px="$pagePadding" py="$4">
          {earnCopy.loanNetApyInfo(ltv)}
        </SizableText>
      }
    />
  );
}

/**
 * A pair as the Loans sheet's header reads it, supply → borrow (P430), with
 * its market and network under it; Net APY on the right with what the loan
 * costs under it. One row per supply, borrow and market (HOME-25); the row
 * opens the Loans sheet on that pair
 */
function BasicPairRow({
  pair,
  onOpenPair,
}: {
  pair: IEarnDesktopLoanPair;
  onOpenPair: (pair: IEarnDesktopLoanPair) => void;
}) {
  const intl = useIntl();
  const { collateral, borrow, market } = pair;
  const place = [pair.marketLabel, market.network?.name]
    .filter(Boolean)
    .join(', ');
  return (
    <ListItem
      testID={`earn-phone-loan-${pair.key}`}
      role="button"
      minHeight={ROW_HEIGHT}
      gap="$3"
      userSelect="none"
      onPress={() => onOpenPair(pair)}
    >
      <EarnDesktopLoanPairIcons pair={pair} />
      <YStack flex={1} minWidth={0}>
        <XStack ai="center" gap="$1" minWidth={0}>
          <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
            {collateral.symbol}
          </SizableText>
          <Icon
            name="ArrowRightOutline"
            size="$4"
            color="$iconSubdued"
            flexShrink={0}
          />
          <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
            {borrow.symbol}
          </SizableText>
        </XStack>
        <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
          {place}
        </SizableText>
      </YStack>
      <YStack ai="flex-end" flexShrink={0}>
        <EarnDesktopLoanNetApy value={pair.netApy} />
        <XStack gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {intl.formatMessage({ id: ETranslations.global_borrow })}
          </SizableText>
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {formatEarnLoanPairRate(borrow.apy)}
          </SizableText>
        </XStack>
      </YStack>
    </ListItem>
  );
}

const PairRow = memo(BasicPairRow);

function PairRowSkeleton() {
  return (
    <ListItem minHeight={ROW_HEIGHT} gap="$3">
      <Skeleton w={52} h={32} borderRadius="$full" />
      <YStack flex={1} gap="$2">
        <Skeleton w={96} h={14} borderRadius="$2" />
        <Skeleton w={120} h={12} borderRadius="$2" />
      </YStack>
      <YStack ai="flex-end" gap="$2">
        <Skeleton w={48} h={14} borderRadius="$2" />
        <Skeleton w={72} h={12} borderRadius="$2" />
      </YStack>
    </ListItem>
  );
}

export type IEarnPhoneLoansTabProps = {
  markets: IEarnDesktopMarketReserves[];
  isLoaded: boolean;
  walletNetworkGroups: IEarnDesktopWalletNetworkGroup[];
  isWalletLoaded?: boolean;
  hasWalletError?: boolean;
  retryWallet?: () => Promise<void>;
  // A row opens the Loans sheet on its pair, on the market it shows
  onOpenPair: (pair: IEarnDesktopLoanPair) => void;
  /** The account's loans over the pairs; each opens its card in My portfolio */
  yourLoans: IEarnDesktopYourLoansProps;
  hasListError?: boolean;
  retryList?: () => Promise<void>;
  retryFailedReserves?: () => Promise<void>;
};

/**
 * The phone home's Loans tab (P401, = D150): Your loans, then the desktop
 * Loans table's picks in two rows (Supply and Borrow, then networks and a
 * search, P479 to P482) over its pairs, filtered, searched and paged as the
 * desktop tab does (useEarnLoanPairList)
 */
function BasicEarnPhoneLoansTab({
  markets,
  isLoaded,
  walletNetworkGroups,
  isWalletLoaded = true,
  hasWalletError,
  retryWallet,
  onOpenPair,
  yourLoans,
  hasListError,
  retryList,
  retryFailedReserves,
}: IEarnPhoneLoansTabProps) {
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const {
    failedMarkets,
    pairs,
    hasStableListError,
    retryStableList,
    collateralFilter,
    borrowFilter,
    walletFilterFailed,
    needsStableList,
    hasMarketError,
    searchText,
    collateralOptions,
    borrowOptions,
    availableNetworkIds,
    networkPairCounts,
    selectedNetworkIds,
    rows,
    isFiltered,
    canReset,
    isLoading,
    isSearchEmpty,
    shown,
    moreCount,
    handleResetFilters,
    pickCollateral,
    pickBorrow,
    selectNetworks,
    changeSearch,
    clearSearch,
    showMore,
  } = useEarnLoanPairList({
    markets,
    isLoaded,
    walletNetworkGroups,
    isWalletLoaded,
    hasWalletError,
    retryWallet,
    hasListError,
  });
  // The search waits behind its button until it is wanted (P482)
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const isSearching = isSearchOpen || Boolean(searchText);
  const closeSearch = () => {
    setIsSearchOpen(false);
    clearSearch();
  };
  const supplyLabel = intl.formatMessage({ id: ETranslations.defi_supply });
  const borrowLabel = intl.formatMessage({ id: ETranslations.global_borrow });

  // Each source that failed keeps a Retry of its own, inside the list
  const errors: ReactNode[] = [];
  if (needsStableList && hasStableListError) {
    errors.push(
      <EarnAccountMarketsError
        key="stable"
        testID="earn-loans-stable-retry"
        title={earnCopy.loadFailed}
        onRetry={retryStableList}
      />,
    );
  }
  if (walletFilterFailed && retryWallet) {
    errors.push(
      <EarnAccountMarketsError
        key="wallet"
        testID="earn-loans-wallet-retry"
        title={earnCopy.loadFailed}
        onRetry={retryWallet}
      />,
    );
  }
  if (hasListError && retryList) {
    errors.push(
      <EarnAccountMarketsError
        key="list"
        testID="earn-loans-list-retry"
        title={earnCopy.loadFailed}
        onRetry={retryList}
      />,
    );
  }
  // A market that failed keeps a row of its own that names it (GLOBAL-08)
  const failedRows =
    !hasListError && retryFailedReserves
      ? failedMarkets.map((market) => (
          <EarnDesktopLoanFailedRow
            key={buildBorrowMarketKey(market)}
            market={market}
            isWide={false}
            onRetry={retryFailedReserves}
          />
        ))
      : [];

  let body: ReactNode;
  if (hasMarketError && !rows.length) {
    body = (
      <>
        {failedRows}
        {errors.length || !failedRows.length ? (
          <EarnDesktopLoansGhostFrame
            isWide={false}
            hidesChevron
            testID="earn-phone-loans-failed"
          >
            {errors.length ? (
              errors
            ) : (
              <SizableText size="$bodyMd" color="$textSubdued">
                {earnCopy.loadFailed}
              </SizableText>
            )}
          </EarnDesktopLoansGhostFrame>
        ) : null}
      </>
    );
  } else if (isLoading) {
    body = Array.from({ length: 6 }).map((_, index) => (
      <PairRowSkeleton key={index} />
    ));
  } else if (isSearchEmpty) {
    body = (
      <EarnEmptyState
        testID="earn-phone-loans-search-empty"
        title={intl.formatMessage(
          { id: ETranslations.earn_search_no_pairs_match__title },
          { query: searchText.trim() },
        )}
        action={{
          label: intl.formatMessage({
            id: ETranslations.earn_clear_search__action,
          }),
          onPress: clearSearch,
          testID: 'earn-phone-loans-clear-search',
        }}
      />
    );
  } else if (!rows.length) {
    // No pairs at all is missing data, not a filter's miss
    body = (
      <EarnEmptyState
        testID="earn-phone-loans-empty"
        title={intl.formatMessage({
          id:
            isFiltered && pairs.length > 0
              ? ETranslations.global_search_no_results_title
              : ETranslations.global_no_data,
        })}
        action={
          canReset
            ? {
                label: intl.formatMessage({ id: ETranslations.global_reset }),
                onPress: handleResetFilters,
                testID: 'earn-phone-loans-reset-filters',
              }
            : undefined
        }
      />
    );
  } else {
    body = (
      <YStack gap={EARN_LIST_ROW_GAP}>
        {errors.length ? <YStack px="$pagePadding">{errors}</YStack> : null}
        {failedRows}
        {shown.map((pair) => (
          <PairRow key={pair.key} pair={pair} onOpenPair={onOpenPair} />
        ))}
      </YStack>
    );
  }

  return (
    <YStack testID="earn-phone-loans-tab" pb={EARN_SECTION_GAP}>
      <EarnPhoneYourLoans
        {...yourLoans}
        onRetry={hasListError && retryList ? undefined : yourLoans.onRetry}
      />
      <YStack gap="$3">
        {/* The picks scroll sideways, edge to edge, as the Earn tab's
            categories do */}
        <XStack px="$pagePadding">
          <EarnDesktopPillScroller gap="$2">
            <EarnDesktopLoanAssetFilter
              testID="earn-phone-loans-collateral"
              label={supplyLabel}
              value={collateralFilter}
              options={collateralOptions}
              onChange={pickCollateral}
            />
            <EarnDesktopLoanAssetFilter
              testID="earn-phone-loans-borrow"
              label={borrowLabel}
              value={borrowFilter}
              options={borrowOptions}
              onChange={pickBorrow}
            />
          </EarnDesktopPillScroller>
        </XStack>
        <XStack px="$pagePadding" ai="center" gap="$3" minHeight="$8">
          {isSearching ? (
            <>
              <EarnDesktopSearchField
                testID="earn-phone-loans-search"
                value={searchText}
                isWide={false}
                autoFocus={isSearchOpen}
                onChangeText={changeSearch}
              />
              <IconButton
                testID="earn-phone-loans-search-close"
                aria-label={intl.formatMessage({
                  id: ETranslations.global_close,
                })}
                icon="CrossedSmallOutline"
                size="small"
                variant="tertiary"
                onPress={closeSearch}
              />
            </>
          ) : (
            <>
              <NetworkFilterControl
                testID="earn-phone-loans-network-filter"
                availableNetworkIds={availableNetworkIds}
                selectedNetworkIds={selectedNetworkIds}
                networkAssetCounts={networkPairCounts}
                countLabel={earnCopy.networkPairs}
                onSelectionChange={selectNetworks}
                triggerProps={{
                  ...NETWORK_TRIGGER_PROPS,
                  bg: selectedNetworkIds.length ? '$bgActive' : '$bgSubdued',
                }}
              />
              <Stack flex={1} />
              <IconButton
                testID="earn-phone-loans-search-open"
                aria-label={intl.formatMessage({
                  id: ETranslations.global_search,
                })}
                icon="SearchOutline"
                size="small"
                variant="tertiary"
                onPress={() => setIsSearchOpen(true)}
              />
            </>
          )}
        </XStack>
        <YStack>
          {/* The two sides as the desktop table's columns name them, and the
              rate the rows show */}
          <ListItem gap="$3" minHeight="$8">
            <XStack flex={1} minWidth={0} ai="center" gap="$1">
              <SizableText
                size="$bodySmMedium"
                color="$textSubdued"
                numberOfLines={1}
              >
                {supplyLabel}
              </SizableText>
              <Icon name="ArrowRightOutline" size="$3.5" color="$iconSubdued" />
              <SizableText
                size="$bodySmMedium"
                color="$textSubdued"
                numberOfLines={1}
              >
                {borrowLabel}
              </SizableText>
            </XStack>
            <NetApyLabel />
          </ListItem>
          {body}
          {moreCount > 0 ? (
            <EarnDesktopLoansMoreRows count={moreCount} onPress={showMore} />
          ) : null}
        </YStack>
      </YStack>
    </YStack>
  );
}

export const EarnPhoneLoansTab = memo(BasicEarnPhoneLoansTab);

/** The Loans tab over the phone home's figures (useEarnHomeModel) */
export function EarnPhoneHomeLoansTab({ model }: { model: IEarnHomeModel }) {
  const yourLoans = useEarnDesktopYourLoansProps(model.accountMarkets);
  const handleOpenLoanPair = useEarnDesktopOpenLoanPair();
  const { wallet } = model;
  return (
    <EarnPhoneLoansTab
      markets={model.markets}
      isLoaded={model.isMarketsLoaded}
      hasListError={model.hasListError}
      retryList={model.retryList}
      retryFailedReserves={model.retryFailedReserves}
      walletNetworkGroups={wallet.networkGroups}
      isWalletLoaded={wallet.isLoaded}
      hasWalletError={wallet.hasError}
      retryWallet={wallet.refresh}
      onOpenPair={handleOpenLoanPair}
      yourLoans={yourLoans}
    />
  );
}
