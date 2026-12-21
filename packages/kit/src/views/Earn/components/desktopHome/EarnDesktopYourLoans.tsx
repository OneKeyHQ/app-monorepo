import { memo, useCallback, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Badge,
  Icon,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { BorrowNavigation } from '../../../Borrow/borrowUtils';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { EarnNavigation } from '../../earnUtils';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { EarnDesktopColumnLabel } from './EarnDesktopColumnLabel';
import {
  sortLoansByRisk,
  summarizeLoanPosition,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import {
  buildKeyboardPressProps,
  usePressableSurface,
} from './earnDesktopPressable';
import { EasedSection } from './EarnEasedSection';
import { EarnLoanAssetLogos } from './EarnLoanAssetLogos';
import { EarnRetryButton } from './EarnRetryButton';
import {
  EarnYourLoanAmount,
  EarnYourLoanCompactCells,
  EarnYourLoanNetApy,
  EarnYourLoansFold,
  YOUR_LOANS_CELL,
  YOUR_LOANS_COLUMN_GAP,
  isYourLoanHealthy,
  readYourLoanHealth,
} from './EarnYourLoansParts';
import { useEarnDesktopSurfaces } from './useEarnDesktopSurfaces';
import { capYourLoansPending, splitYourLoans } from './yourLoansFold';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';
import type { IEarnDesktopSurface } from './useEarnDesktopSurfaces';

// Every row's frame, loaded, loading or failed: a tile in the home's card
// colors (useEarnDesktopSurfaces), as the holdings' rows are (D150)
const ROW_FRAME = {
  minHeight: 64,
  px: '$4',
  ai: 'center',
  gap: YOUR_LOANS_COLUMN_GAP,
  borderRadius: '$3',
  borderCurve: 'continuous',
} as const;

// How many loans each account had when last read, so a visit while they
// load again keeps their place instead of pushing the list down later
const loanCountByAccount = new Map<string, number>();

// A wide row's cells: the market, what backs the loan and what it borrows
// with their logos, its Net APY, the Health Factor with the server's tag
// before it once the loan is at risk, and the chevron (D150, D158)
function WideLoanCells({
  entry,
  ringColor,
}: {
  entry: IEarnDesktopAccountMarket;
  ringColor: IEarnDesktopSurface;
}) {
  const { market } = entry;
  const position = summarizeLoanPosition(entry.reserves);
  const health = readYourLoanHealth(entry);
  return (
    <>
      {/* One line: the network is the badge on the market's logo */}
      <XStack {...YOUR_LOANS_CELL.market} ai="center" gap="$3">
        <ProtocolImage
          logoURI={market.logoURI}
          networkLogoURI={market.network.logoURI}
        />
        <SizableText
          size="$bodyLgMedium"
          numberOfLines={1}
          flex={1}
          minWidth={0}
        >
          {getBorrowMarketLabel(market)}
        </SizableText>
      </XStack>
      <XStack {...YOUR_LOANS_CELL.amount} ai="center" jc="flex-end" gap="$2">
        <EarnLoanAssetLogos
          assets={position.collateralAssets}
          ringColor={ringColor}
        />
        <EarnYourLoanAmount value={position.collateralValue} />
      </XStack>
      <XStack {...YOUR_LOANS_CELL.amount} ai="center" jc="flex-end" gap="$2">
        <EarnLoanAssetLogos
          assets={position.debtAssets}
          ringColor={ringColor}
        />
        <EarnYourLoanAmount value={position.debtValue} />
      </XStack>
      <XStack {...YOUR_LOANS_CELL.netApy} ai="center" jc="flex-end">
        <EarnYourLoanNetApy entry={entry} />
      </XStack>
      <XStack {...YOUR_LOANS_CELL.health} ai="center" jc="flex-end" gap="$2">
        {health.riskStatus ? (
          <Badge badgeType={health.riskStatus.badge}>
            {health.riskStatus.tag}
          </Badge>
        ) : null}
        <SizableText
          size="$bodyLgMedium"
          color={health.color}
          numberOfLines={1}
          fontVariant={['tabular-nums']}
        >
          {health.text || '–'}
        </SizableText>
      </XStack>
      {/* The market's card on My portfolio opens */}
      <XStack {...YOUR_LOANS_CELL.chevron} jc="flex-end">
        <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
      </XStack>
    </>
  );
}

function BasicYourLoanRow({
  entry,
  isWide,
  onOpenMarket,
}: {
  entry: IEarnDesktopAccountMarket;
  isWide: boolean;
  onOpenMarket: (market: IBorrowMarketItem) => void;
}) {
  const reduceMotion = useReducedMotion();
  // The holdings' steps: opaque, so the logos' rings take the row's color as
  // it lights
  const { surface, handlers } = usePressableSurface(true);
  const { market } = entry;
  const open = () => onOpenMarket(market);
  return (
    <XStack
      testID={`earn-desktop-your-loan-${buildBorrowMarketKey(market)}`}
      role="button"
      aria-label={`${getBorrowMarketLabel(market)}, ${market.network.name}`}
      {...ROW_FRAME}
      bg={surface}
      transition={reduceMotion ? undefined : 'quick'}
      animateOnly={ANIMATE_ONLY_BG_COLOR}
      cursor="pointer"
      userSelect="none"
      onPress={open}
      {...handlers}
      {...buildKeyboardPressProps(open, 2)}
    >
      {isWide ? (
        <WideLoanCells entry={entry} ringColor={surface} />
      ) : (
        <EarnYourLoanCompactCells entry={entry} />
      )}
    </XStack>
  );
}

const YourLoanRow = memo(BasicYourLoanRow);

function YourLoanRowSkeleton({ isWide }: { isWide: boolean }) {
  const surfaces = useEarnDesktopSurfaces();
  return (
    <XStack {...ROW_FRAME} bg={surfaces.rest}>
      <XStack
        flex={1}
        minWidth={isWide ? YOUR_LOANS_CELL.market.minWidth : 0}
        ai="center"
        gap="$3"
      >
        <Skeleton w="$9" h="$9" borderRadius="$2" />
        {isWide ? (
          <Skeleton w={120} h={16} borderRadius="$2" />
        ) : (
          <YStack gap="$2">
            <Skeleton w={96} h={14} borderRadius="$2" />
            <Skeleton w={72} h={12} borderRadius="$2" />
            <Skeleton w={88} h={12} borderRadius="$2" />
          </YStack>
        )}
      </XStack>
      {isWide ? (
        <>
          <XStack {...YOUR_LOANS_CELL.amount} jc="flex-end">
            <Skeleton w={96} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...YOUR_LOANS_CELL.amount} jc="flex-end">
            <Skeleton w={80} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...YOUR_LOANS_CELL.netApy} jc="flex-end">
            <Skeleton w={56} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...YOUR_LOANS_CELL.health} jc="flex-end">
            <Skeleton w={40} h={16} borderRadius="$2" />
          </XStack>
          <Stack {...YOUR_LOANS_CELL.chevron} />
        </>
      ) : (
        <YStack ai="flex-end" gap="$2">
          <Skeleton w={40} h={14} borderRadius="$2" />
          <Skeleton w={84} h={12} borderRadius="$2" />
        </YStack>
      )}
    </XStack>
  );
}

/**
 * A market whose account read failed keeps a row among the loans (P190, D161):
 * the market's name where it is known with what failed under it, and Retry. No
 * grey figures: grey is what a row shows while it loads (OK-69806). A failure
 * no market is named for shows one such row unnamed
 */
function YourLoanFailedRow({
  market,
  isWide,
  onRetry,
}: {
  market?: IBorrowMarketItem;
  isWide: boolean;
  onRetry: () => Promise<void>;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const surfaces = useEarnDesktopSurfaces();
  return (
    <XStack
      testID="earn-desktop-your-loan-failed"
      {...ROW_FRAME}
      bg={surfaces.rest}
    >
      <XStack
        flex={1}
        minWidth={isWide ? YOUR_LOANS_CELL.market.minWidth : 0}
        ai="center"
        gap="$3"
      >
        {market ? (
          <ProtocolImage
            logoURI={market.logoURI}
            networkLogoURI={market.network.logoURI}
          />
        ) : null}
        <YStack flex={1} minWidth={0}>
          {market ? (
            <SizableText size="$bodyLgMedium" numberOfLines={1}>
              {getBorrowMarketLabel(market)}
            </SizableText>
          ) : null}
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {earnCopy.loadFailed}
          </SizableText>
        </YStack>
      </XStack>
      {isWide ? (
        <>
          <Stack {...YOUR_LOANS_CELL.amount} />
          <Stack {...YOUR_LOANS_CELL.amount} />
          <Stack {...YOUR_LOANS_CELL.netApy} />
        </>
      ) : null}
      <XStack
        w={isWide ? YOUR_LOANS_CELL.health.w : undefined}
        flexShrink={0}
        jc="flex-end"
      >
        <EarnRetryButton
          testID="earn-desktop-your-loan-retry"
          onRetry={onRetry}
        />
      </XStack>
      {isWide ? <Stack {...YOUR_LOANS_CELL.chevron} /> : null}
    </XStack>
  );
}

// The column labels over the wide rows, as the holdings' labels stand over
// theirs. The market's column has none: the names name themselves
function YourLoansLabels() {
  const intl = useIntl();
  const label = (id: ETranslations) => (
    <EarnDesktopColumnLabel align="right">
      {intl.formatMessage({ id })}
    </EarnDesktopColumnLabel>
  );
  return (
    <XStack h="$8" ai="center" gap={YOUR_LOANS_COLUMN_GAP} px="$4" mt="$3">
      <Stack {...YOUR_LOANS_CELL.market} />
      <Stack {...YOUR_LOANS_CELL.amount}>
        {label(ETranslations.defi_collateral)}
      </Stack>
      <Stack {...YOUR_LOANS_CELL.amount}>
        {label(ETranslations.wallet_defi_asset_type_borrowed)}
      </Stack>
      <Stack {...YOUR_LOANS_CELL.netApy}>
        {label(ETranslations.defi_net_apy)}
      </Stack>
      <Stack {...YOUR_LOANS_CELL.health}>
        {label(ETranslations.defi_health_factor)}
      </Stack>
      <Stack {...YOUR_LOANS_CELL.chevron} />
    </XStack>
  );
}

/**
 * The account's loans above the Loans list, a row per market it borrows in:
 * the market, then what backs its loans, what is borrowed, its Net APY and
 * the Health Factor, written as the Loans window writes the position, the
 * Net APY as My portfolio's card does and the Health Factor in the Borrow
 * page's words. A row opens that market's card on My portfolio,
 * where its rows withdraw, repay and set collateral
 * (useEarnDesktopOpenYourLoan). Nothing shows without a loan
 */
export type IEarnDesktopYourLoansProps = {
  loans: IEarnDesktopAccountMarket[];
  /** The account's markets are read; until then a known count holds */
  isLoaded: boolean;
  hasError: boolean;
  onRetry?: () => Promise<void>;
  /**
   * The markets the account's read failed for. One with no row among the
   * loans gets a failed row that names it
   */
  failedMarkets?: IBorrowMarketItem[];
  accountScope: string;
  onOpenMarket: (market: IBorrowMarketItem) => void;
};

/**
 * What Your loans lists, as rows here and on the phone home
 * (EarnPhoneLoansTab), in this order: the loans that never fold (at risk, or
 * without a figure), riskiest first; the markets whose read failed and have
 * no loan to show (one unnamed where none is named); the healthy loans that
 * keep their rows; how many loans still to come hold their place while they
 * load; and the healthy loans folded under one line (yourLoansFold)
 */
export function useEarnYourLoansEntries({
  loans,
  isLoaded,
  hasError,
  onRetry,
  failedMarkets,
  accountScope,
}: Omit<IEarnDesktopYourLoansProps, 'onOpenMarket'>) {
  useEffect(() => {
    if (isLoaded) {
      loanCountByAccount.set(accountScope, loans.length);
    }
  }, [accountScope, isLoaded, loans.length]);

  const sortedLoans = useMemo(() => sortLoansByRisk(loans), [loans]);
  let failed: (IBorrowMarketItem | undefined)[] = [];
  let pendingCount = 0;
  if (hasError && onRetry) {
    // A market with a loan shows what was last read of it
    const shown = new Set(
      loans.map((entry) => buildBorrowMarketKey(entry.market)),
    );
    const named = (failedMarkets ?? []).filter(
      (market) => !shown.has(buildBorrowMarketKey(market)),
    );
    failed = named.length ? named : [undefined];
  } else if (!isLoaded && !hasError) {
    pendingCount = Math.max(
      (loanCountByAccount.get(accountScope) ?? 0) - loans.length,
      1,
    );
  }
  const { leading, healthy, folded } = splitYourLoans({
    loans: sortedLoans,
    failedCount: failed.length,
    isHealthy: isYourLoanHealthy,
  });
  const shownPending = capYourLoansPending({
    pendingCount,
    loadedCount: sortedLoans.length + failed.length,
    shownCount: leading.length + failed.length + healthy.length,
  });
  return {
    leading,
    failed,
    healthy,
    pendingCount: shownPending,
    folded,
    // Changes as rows come and go, not as the fold opens: the section eases
    // to the first, and the fold's own motion carries the second
    easeKey: [
      leading.length,
      failed.length,
      healthy.length,
      shownPending,
      folded.length,
    ].join(':'),
  };
}

function BasicEarnDesktopYourLoans({
  loans,
  isLoaded,
  hasError,
  onRetry,
  failedMarkets,
  accountScope,
  onOpenMarket,
}: IEarnDesktopYourLoansProps) {
  const earnCopy = useEarnDesktopHomeCopy();
  const media = useMedia();
  // Columns from a window of 1024, the desktop app's narrowest: there the
  // market keeps room for its name beside the five columns. Narrower, each
  // loan takes the phone's lines
  const isWide = media.gtLg;

  const { leading, failed, healthy, pendingCount, folded, easeKey } =
    useEarnYourLoansEntries({
      loans,
      isLoaded,
      hasError,
      onRetry,
      failedMarkets,
      accountScope,
    });
  const renderLoan = (entry: IEarnDesktopAccountMarket) => (
    <YourLoanRow
      key={buildBorrowMarketKey(entry.market)}
      entry={entry}
      isWide={isWide}
      onOpenMarket={onOpenMarket}
    />
  );
  const rows: ReactNode[] = leading.map(renderLoan);
  if (onRetry) {
    failed.forEach((market) => {
      rows.push(
        <YourLoanFailedRow
          key={market ? `failed-${buildBorrowMarketKey(market)}` : 'failed'}
          market={market}
          isWide={isWide}
          onRetry={onRetry}
        />,
      );
    });
  }
  healthy.forEach((entry) => rows.push(renderLoan(entry)));
  // The loans still to come hold their place as rows of the same shape
  Array.from({ length: pendingCount }).forEach((_, index) => {
    rows.push(
      <YourLoanRowSkeleton key={`skeleton-${index}`} isWide={isWide} />,
    );
  });

  return (
    // The rows come and go with the room under them, easing the list below
    <EasedSection easeKey={easeKey}>
      {rows.length ? (
        <YStack testID="earn-desktop-your-loans" pb="$8">
          <SizableText size="$headingMd">{earnCopy.yourLoans}</SizableText>
          {isWide ? <YourLoansLabels /> : null}
          <YStack gap="$2" mt={isWide ? '$1' : '$3'}>
            {rows}
            {folded.length ? (
              <YStack mt="$2">
                <EarnYourLoansFold
                  testID="earn-desktop-your-loans-more"
                  loans={folded}
                  isWide={isWide}
                  px="$4"
                  gap="$2"
                  renderLoan={renderLoan}
                />
              </YStack>
            ) : null}
          </YStack>
        </YStack>
      ) : null}
    </EasedSection>
  );
}

export const EarnDesktopYourLoans = memo(BasicEarnDesktopYourLoans);

/**
 * A Your loans row opens My portfolio on its market's card (demo 11-03),
 * where the market's rows withdraw, repay and set collateral. The apps do
 * the same once the Loans phase retires the Borrow page (P152, P160); until
 * then the row opens the market's Borrow page there, as before
 */
export function useEarnDesktopOpenYourLoan() {
  const navigation = useAppNavigation();
  const isLoansPhase = useEarnPhonePhase('loans');
  return useCallback(
    (market: IBorrowMarketItem) => {
      if (platformEnv.isNative && !isLoansPhase) {
        BorrowNavigation.pushToBorrowHome(navigation, market);
        return;
      }
      EarnNavigation.pushToEarnPositions(navigation, {
        focusMarket: buildBorrowMarketKey(market),
      });
    },
    [isLoansPhase, navigation],
  );
}

/** The account's markets as the home reads them (useEarnDesktopHoldData) */
type IEarnYourLoansSource = {
  loans: IEarnDesktopAccountMarket[];
  entries: IEarnDesktopAccountMarket[];
  isLoaded: boolean;
  hasError: boolean;
  refresh: () => Promise<void>;
  accountScope: string;
};

/**
 * Your loans over the home's account markets, for the desktop home's rows
 * and the phone home's: the loans, the markets whose read failed (each keeps
 * a row that names it, GLOBAL-08), and each opening its market's card on My
 * portfolio
 */
export function useEarnDesktopYourLoansProps({
  loans,
  entries,
  isLoaded,
  hasError,
  refresh,
  accountScope,
}: IEarnYourLoansSource): IEarnDesktopYourLoansProps {
  const handleOpenYourLoan = useEarnDesktopOpenYourLoan();
  return useMemo(
    () => ({
      loans,
      isLoaded,
      hasError,
      onRetry: refresh,
      failedMarkets: entries
        .filter((entry) => entry.accountDataUnavailable)
        .map((entry) => entry.market),
      accountScope,
      onOpenMarket: handleOpenYourLoan,
    }),
    [
      accountScope,
      entries,
      handleOpenYourLoan,
      hasError,
      isLoaded,
      loans,
      refresh,
    ],
  );
}
