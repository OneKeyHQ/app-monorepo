import { memo, useCallback, useEffect, useMemo, useState } from 'react';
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
  getFontSize,
  useMedia,
} from '@onekeyhq/components';
import type { ColorTokens } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { BorrowNavigation } from '../../../Borrow/borrowUtils';
import { withNetApyGainColor } from '../../../Borrow/components/borrowOverview.utils';
import { resolveHealthFactorValueColor } from '../../../Borrow/components/healthFactorValueColor';
import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { EarnNavigation } from '../../earnUtils';
import {
  LOAN_HEALTH_TEXT_COLOR,
  getLoanHealthTone,
} from '../../pages/EarnLoanRouter/loanRouter.utils';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { EarnDesktopColumnLabel } from './EarnDesktopColumnLabel';
import {
  formatLoanPositionNetApy,
  readLoanHealth,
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
import { EarnMoreRows } from './EarnMoreRows';
import { EarnRetryButton } from './EarnRetryButton';
import { ASTERISK_DROP } from './EarnTickingTotal';
import { useEarnDesktopSurfaces } from './useEarnDesktopSurfaces';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';
import type { IEarnDesktopSurface } from './useEarnDesktopSurfaces';

// The three riskiest loans, then the rest open in place
const ROW_LIMIT = 3;
// The wide rows' columns, which the labels over them keep too (D150). The
// market takes what is left, whatever its name's length, so the columns after
// it line up from row to row. As the window narrows the two amounts give way
// first, down to their logos and figures: a pair's name ("PYUSD | syrupUSDC")
// stays whole in the desktop app's narrowest window
const COLUMNS = {
  market: { flex: 1, flexBasis: 0, minWidth: 196 },
  amount: { flexBasis: 220, flexShrink: 1, minWidth: 150 },
  netApy: { w: 112, flexShrink: 0 },
  health: { w: 160, flexShrink: 0 },
  chevron: { w: 48, flexShrink: 0 },
} as const;
const COLUMN_GAP = '$3';
// Every row's frame, loaded, loading or failed: a tile in the home's card
// colors (useEarnDesktopSurfaces), as the holdings' rows are (D150)
const ROW_FRAME = {
  minHeight: 64,
  px: '$4',
  py: '$3',
  ai: 'center',
  gap: COLUMN_GAP,
  borderRadius: '$3',
  borderCurve: 'continuous',
} as const;

// How many loans each account had when last read, so a visit while they
// load again keeps their place instead of pushing the list down later
const loanCountByAccount = new Map<string, number>();

type ILoanTextProps = {
  size?: '$bodyLgMedium' | '$bodyMd';
  color?: ColorTokens;
};

// An amount the eye hides, its asterisks dropped onto the line the figures
// fill, as the home's other amounts. It always shows whole, as a cut figure
// reads as a smaller one: its logos or its label give way instead
function LoanAmount({
  value,
  size = '$bodyLgMedium',
  color,
}: ILoanTextProps & { value: number }) {
  const { symbol: currency } = useCurrency();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  return (
    <NumberSizeableTextWrapper
      hideValue
      size={size}
      color={color}
      formatter="value"
      formatterOptions={{ currency }}
      numberOfLines={1}
      flexShrink={0}
      fontVariant={['tabular-nums']}
      y={isHidden ? Math.round(getFontSize(size) * ASTERISK_DROP) : undefined}
    >
      {String(value)}
    </NumberSizeableTextWrapper>
  );
}

// The Net APY as the loan's card on My portfolio writes it: green for a gain,
// the color of the text around it otherwise, a dash without a figure
function LoanNetApy({
  entry,
  size = '$bodyLgMedium',
  color,
}: ILoanTextProps & { entry: IEarnDesktopAccountMarket }) {
  return (
    <EarnText
      size={size}
      color={color}
      fontVariant={['tabular-nums']}
      numberOfLines={1}
      text={withNetApyGainColor({
        text: formatLoanPositionNetApy(entry.reserves) ?? '–',
      })}
    />
  );
}

// The Health Factor, its color and status as the Borrow page shows them. A
// healthy loan says so with its figure's color alone; the server's tag shows
// once the loan is at risk
function readHealth({ healthFactor }: IEarnDesktopAccountMarket) {
  const { text, value, detail } = readLoanHealth(healthFactor);
  let color: ColorTokens | undefined;
  if (detail) {
    color = resolveHealthFactorValueColor(detail);
  } else if (value !== undefined) {
    color = LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(value)];
  }
  const status = detail?.status;
  const riskStatus =
    status?.tag && (status.badge === 'warning' || status.badge === 'critical')
      ? status
      : undefined;
  return { text: text || '–', color, riskStatus };
}

// A wide row's cells (D150): the market, what backs the loan and what it
// borrows with their logos, its Net APY, its Health Factor with the server's
// tag before it once the loan is at risk (D158), and the chevron
function WideLoanCells({
  entry,
  ringColor,
}: {
  entry: IEarnDesktopAccountMarket;
  ringColor: IEarnDesktopSurface;
}) {
  const { market } = entry;
  const position = summarizeLoanPosition(entry.reserves);
  const health = readHealth(entry);
  return (
    <>
      {/* One line: the network is the badge on the market's logo */}
      <XStack {...COLUMNS.market} ai="center" gap="$3">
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
      <XStack {...COLUMNS.amount} ai="center" jc="flex-end" gap="$2">
        <EarnLoanAssetLogos
          assets={position.collateralAssets}
          ringColor={ringColor}
          dropsToFit
        />
        <LoanAmount value={position.collateralValue} />
      </XStack>
      <XStack {...COLUMNS.amount} ai="center" jc="flex-end" gap="$2">
        <EarnLoanAssetLogos
          assets={position.debtAssets}
          ringColor={ringColor}
          dropsToFit
        />
        <LoanAmount value={position.debtValue} />
      </XStack>
      <XStack {...COLUMNS.netApy} ai="center" jc="flex-end">
        <LoanNetApy entry={entry} />
      </XStack>
      <XStack {...COLUMNS.health} ai="center" jc="flex-end" gap="$2">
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
          {health.text}
        </SizableText>
      </XStack>
      {/* The market's card on My portfolio opens */}
      <XStack {...COLUMNS.chevron} jc="flex-end">
        <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
      </XStack>
    </>
  );
}

// A quiet line under a compact row's name: what the figure is, then the figure
function CompactLine({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <XStack ai="center" gap="$1" minWidth={0}>
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={1}
      >
        {label}
      </SizableText>
      {children}
    </XStack>
  );
}

// Where the columns don't fit, a loan in three lines: the market, what is
// borrowed in it and its Net APY. Its Health Factor stands at the end, the
// server's tag in its label's place once the loan is at risk
function CompactLoanCells({ entry }: { entry: IEarnDesktopAccountMarket }) {
  const intl = useIntl();
  const { market } = entry;
  const health = readHealth(entry);
  return (
    <>
      <ProtocolImage
        logoURI={market.logoURI}
        networkLogoURI={market.network.logoURI}
      />
      <YStack flex={1} minWidth={0}>
        <SizableText size="$bodyLgMedium" numberOfLines={1}>
          {getBorrowMarketLabel(market)}
        </SizableText>
        <CompactLine
          label={intl.formatMessage({
            id: ETranslations.wallet_defi_asset_type_borrowed,
          })}
        >
          <LoanAmount
            value={summarizeLoanPosition(entry.reserves).debtValue}
            size="$bodyMd"
            color="$textSubdued"
          />
        </CompactLine>
        <CompactLine
          label={intl.formatMessage({ id: ETranslations.defi_net_apy })}
        >
          <LoanNetApy entry={entry} size="$bodyMd" color="$textSubdued" />
        </CompactLine>
      </YStack>
      <YStack ai="flex-end" flexShrink={0}>
        <SizableText
          size="$bodyLgMedium"
          color={health.color}
          numberOfLines={1}
          fontVariant={['tabular-nums']}
        >
          {health.text}
        </SizableText>
        {health.riskStatus ? (
          <Badge badgeType={health.riskStatus.badge}>
            {health.riskStatus.tag}
          </Badge>
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {intl.formatMessage({ id: ETranslations.defi_health_factor })}
          </SizableText>
        )}
      </YStack>
    </>
  );
}

function BasicLoanRow({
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
        <CompactLoanCells entry={entry} />
      )}
    </XStack>
  );
}

const LoanRow = memo(BasicLoanRow);

function LoanRowSkeleton({ isWide }: { isWide: boolean }) {
  const surfaces = useEarnDesktopSurfaces();
  return (
    <XStack {...ROW_FRAME} bg={surfaces.rest}>
      <XStack
        {...(isWide ? COLUMNS.market : { flex: 1, minWidth: 0 })}
        ai="center"
        gap="$3"
      >
        <Skeleton w="$9" h="$9" borderRadius="$2" />
        {isWide ? (
          <Skeleton w={120} h={16} borderRadius="$2" />
        ) : (
          // As tall as the three lines it stands for
          <YStack h="$16" jc="space-evenly">
            <Skeleton w={96} h={14} borderRadius="$2" />
            <Skeleton w={72} h={12} borderRadius="$2" />
            <Skeleton w={88} h={12} borderRadius="$2" />
          </YStack>
        )}
      </XStack>
      {isWide ? (
        <>
          <XStack {...COLUMNS.amount} jc="flex-end">
            <Skeleton w={96} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...COLUMNS.amount} jc="flex-end">
            <Skeleton w={80} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...COLUMNS.netApy} jc="flex-end">
            <Skeleton w={56} h={16} borderRadius="$2" />
          </XStack>
          <XStack {...COLUMNS.health} jc="flex-end">
            <Skeleton w={40} h={16} borderRadius="$2" />
          </XStack>
          <Stack {...COLUMNS.chevron} />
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
 * A market whose account read failed keeps a row among the loans (D161): the
 * market's name where it is known, what failed under it, and Retry under the
 * Health Factors. A failure no market is named for shows one such row
 * unnamed. No grey figures: grey is what a row shows while it loads
 */
function LoanRowFailed({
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
      <EarnRetryButton
        testID="earn-desktop-your-loan-retry"
        onRetry={onRetry}
      />
      {isWide ? <Stack {...COLUMNS.chevron} /> : null}
    </XStack>
  );
}

// The column labels over the wide rows, as the holdings' labels stand over
// theirs. The market's column has none: the names name themselves
function LoanLabels() {
  const intl = useIntl();
  const label = (id: ETranslations) => (
    <EarnDesktopColumnLabel align="right">
      {intl.formatMessage({ id })}
    </EarnDesktopColumnLabel>
  );
  return (
    <XStack h="$8" ai="center" gap={COLUMN_GAP} px="$4" mt="$3">
      <Stack {...COLUMNS.market} />
      <Stack {...COLUMNS.amount}>{label(ETranslations.defi_collateral)}</Stack>
      <Stack {...COLUMNS.amount}>
        {label(ETranslations.wallet_defi_asset_type_borrowed)}
      </Stack>
      <Stack {...COLUMNS.netApy}>{label(ETranslations.defi_net_apy)}</Stack>
      <Stack {...COLUMNS.health}>
        {label(ETranslations.defi_health_factor)}
      </Stack>
      <Stack {...COLUMNS.chevron} />
    </XStack>
  );
}

/**
 * The account's loans above the Loans list, a row per market it borrows in,
 * the riskiest first: the market, then what backs its loans, what is
 * borrowed, its Net APY as My portfolio's card writes it and its Health
 * Factor in the Borrow page's words. Three rows show, the rest behind "Show N
 * more" as the holdings' are. A row opens that market's card on My portfolio,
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
 * What Your loans lists, here and on the phone home (EarnPhoneLoansTab): the
 * loans, riskiest first; the markets whose read failed and have no loan to
 * show (one unnamed where none is named); and how many loans still to come
 * hold their place while they load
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
  return { sortedLoans, failed, pendingCount };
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
  // market keeps room for its name beside the five columns
  const isWide = media.gtLg;
  // Another account's list starts with the rest shut
  const [expandedScope, setExpandedScope] = useState<string>();
  const isExpanded = expandedScope === accountScope;

  const { sortedLoans, failed, pendingCount } = useEarnYourLoansEntries({
    loans,
    isLoaded,
    hasError,
    onRetry,
    failedMarkets,
    accountScope,
  });
  const renderLoan = (entry: IEarnDesktopAccountMarket) => (
    <LoanRow
      key={buildBorrowMarketKey(entry.market)}
      entry={entry}
      isWide={isWide}
      onOpenMarket={onOpenMarket}
    />
  );
  const rows: ReactNode[] = sortedLoans.slice(0, ROW_LIMIT).map(renderLoan);
  const moreRows = sortedLoans.slice(ROW_LIMIT).map(renderLoan);
  if (onRetry) {
    // Past the rows that show, the failed markets stand as one unnamed row: an
    // outage fails every market, and Retry reads them all again
    const failedRows = failed.length > ROW_LIMIT ? [undefined] : failed;
    failedRows.forEach((market) => {
      rows.push(
        <LoanRowFailed
          key={market ? `failed-${buildBorrowMarketKey(market)}` : 'failed'}
          market={market}
          isWide={isWide}
          onRetry={onRetry}
        />,
      );
    });
  }
  // The loans still to come hold their place as rows of the same shape, no
  // more of them than will show
  const placesLeft = Math.max(ROW_LIMIT - sortedLoans.length, 0);
  Array.from({ length: Math.min(pendingCount, placesLeft) }).forEach(
    (_, index) => {
      rows.push(<LoanRowSkeleton key={`skeleton-${index}`} isWide={isWide} />);
    },
  );

  // The labels name figures: none stand over failed rows alone
  const showsLabels = isWide && Boolean(sortedLoans.length || pendingCount);

  return (
    // The rows come and go with the room under them, easing the list below;
    // opening the rest is EarnMoreRows' own motion
    <EasedSection easeKey={`${rows.length}:${moreRows.length}`}>
      {rows.length ? (
        <YStack
          testID="earn-desktop-your-loans"
          // "Show N more" leaves $3 under its text, so the pairs start as far
          // below it as below the rows
          pb={moreRows.length ? '$5' : '$8'}
        >
          <SizableText size="$headingMd">{earnCopy.yourLoans}</SizableText>
          {showsLabels ? <LoanLabels /> : null}
          <YStack gap="$2" mt={showsLabels ? '$1' : '$3'}>
            {rows}
          </YStack>
          {moreRows.length ? (
            <EarnMoreRows
              testID="earn-desktop-your-loans-more"
              rows={moreRows}
              isExpanded={isExpanded}
              onToggle={() =>
                setExpandedScope(isExpanded ? undefined : accountScope)
              }
            />
          ) : null}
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
 * Your loans over the home's account markets, for the wide home and the phone
 * home: the loans, the markets whose read failed (each keeps a row that names
 * it, GLOBAL-08), and each opening its market's card on My portfolio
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
