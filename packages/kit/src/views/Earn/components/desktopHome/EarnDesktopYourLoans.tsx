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
import { resolveHealthFactorValueColor } from '../../../Borrow/components/healthFactorValueColor';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { EarnNavigation } from '../../earnUtils';
import {
  LOAN_HEALTH_TEXT_COLOR,
  getLoanHealthTone,
} from '../../pages/EarnLoanRouter/loanRouter.utils';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import {
  readLoanHealth,
  sortLoansByRisk,
  summarizeLoanPosition,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import { EarnDesktopEmptyPlaceholder } from './EarnDesktopSearchEmpty';
import { EasedSection } from './EarnEasedSection';
import { EarnLoanAssetLogos } from './EarnLoanAssetLogos';
import { ASTERISK_DROP } from './EarnTickingTotal';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

// Wide, the cards share a row three to a row, as the offer cards do
const CARDS_PER_ROW = 3;
const HOVER_MOTION = {
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_BG_COLOR,
} as const;
// Every card's frame, loaded, loading or failed; the cards of a row take the
// tallest one's height
const CARD_FRAME = {
  gap: '$3',
  p: '$4',
  bg: '$bgSubdued',
  borderRadius: '$3',
  borderCurve: 'continuous',
  flexGrow: 1,
} as const;

// How many loans each account had when last read, so a visit while they
// load again keeps their place instead of pushing the list down later
const loanCountByAccount = new Map<string, number>();

// A line of the card as the Loans window's position writes it: the label on
// the left, the figure on the right
function LoanCardRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <XStack jc="space-between" ai="center" gap="$3" minHeight="$6">
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={0}
      >
        {label}
      </SizableText>
      <XStack ai="center" jc="flex-end" gap="$2" flexShrink={1} minWidth={0}>
        {children}
      </XStack>
    </XStack>
  );
}

function LoanCardValue({
  children,
  color,
}: {
  children: string;
  color?: ColorTokens;
}) {
  return (
    <SizableText
      size="$bodyMdMedium"
      color={color}
      numberOfLines={1}
      fontVariant={['tabular-nums']}
    >
      {children}
    </SizableText>
  );
}

// An amount the eye hides, its asterisks dropped onto the line the figures
// fill, as the home's other amounts
function LoanCardAmount({ value }: { value: number }) {
  const { symbol: currency } = useCurrency();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  return (
    <NumberSizeableTextWrapper
      hideValue
      size="$bodyMdMedium"
      formatter="value"
      formatterOptions={{ currency }}
      numberOfLines={1}
      fontVariant={['tabular-nums']}
      y={
        isHidden
          ? Math.round(getFontSize('$bodyMdMedium') * ASTERISK_DROP)
          : undefined
      }
    >
      {String(value)}
    </NumberSizeableTextWrapper>
  );
}

function BasicLoanCard({
  entry,
  onOpenMarket,
}: {
  entry: IEarnDesktopAccountMarket;
  onOpenMarket: (market: IBorrowMarketItem) => void;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  // The logos' rings take the card's color as it lights
  const [isHovered, setIsHovered] = useState(false);
  const { market } = entry;
  const marketLabel = getBorrowMarketLabel(market);
  const position = summarizeLoanPosition(entry.reserves);
  // The figure, its color and status as the Borrow page the card opens
  // shows them
  const health = readLoanHealth(entry.healthFactor);
  let healthColor: ColorTokens | undefined;
  if (health.detail) {
    healthColor = resolveHealthFactorValueColor(health.detail);
  } else if (health.value !== undefined) {
    healthColor = LOAN_HEALTH_TEXT_COLOR[getLoanHealthTone(health.value)];
  }
  // A healthy loan says so with its figure's color alone; the server's tag
  // shows once the loan is at risk
  const status = health.detail?.status;
  const riskStatus =
    status?.tag && (status.badge === 'warning' || status.badge === 'critical')
      ? status
      : undefined;
  // The hover color is see-through: a ring in it would show the card twice
  // over, so the ring takes the solid step the lit card shows as
  const ringColor = isHovered ? '$gray3' : '$bgSubdued';
  const open = () => onOpenMarket(market);
  return (
    <YStack
      testID={`earn-desktop-your-loan-${buildBorrowMarketKey(market)}`}
      role="button"
      aria-label={`${marketLabel}, ${market.network.name}`}
      {...CARD_FRAME}
      cursor="pointer"
      userSelect="none"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      onPress={open}
      {...(reduceMotion ? undefined : HOVER_MOTION)}
      {...buildKeyboardPressProps(open, 2)}
    >
      {/* One line: the network is the badge on the market's logo */}
      <XStack ai="center" gap="$3">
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
          {marketLabel}
        </SizableText>
        {/* The market's card on My portfolio opens */}
        <Icon
          name="ChevronRightSmallOutline"
          size="$5"
          color="$iconSubdued"
          flexShrink={0}
        />
      </XStack>
      <YStack gap="$2">
        <LoanCardRow
          label={intl.formatMessage({ id: ETranslations.defi_collateral })}
        >
          <EarnLoanAssetLogos
            assets={position.collateralAssets}
            ringColor={ringColor}
          />
          <LoanCardAmount value={position.collateralValue} />
        </LoanCardRow>
        <LoanCardRow
          label={intl.formatMessage({
            id: ETranslations.wallet_defi_asset_type_borrowed,
          })}
        >
          <EarnLoanAssetLogos
            assets={position.debtAssets}
            ringColor={ringColor}
          />
          <LoanCardAmount value={position.debtValue} />
        </LoanCardRow>
        <LoanCardRow
          label={intl.formatMessage({ id: ETranslations.defi_health_factor })}
        >
          <LoanCardValue color={healthColor}>
            {health.text || '–'}
          </LoanCardValue>
          {riskStatus ? (
            <Badge badgeType={riskStatus.badge}>{riskStatus.tag}</Badge>
          ) : null}
        </LoanCardRow>
      </YStack>
    </YStack>
  );
}

const LoanCard = memo(BasicLoanCard);

function LoanCardSkeleton() {
  return (
    <YStack {...CARD_FRAME}>
      <XStack ai="center" gap="$3">
        <Skeleton w="$9" h="$9" borderRadius="$2" />
        <Skeleton w={96} h={16} borderRadius="$2" />
      </XStack>
      <YStack gap="$2">
        {[0, 1, 2].map((index) => (
          <XStack key={index} h="$6" jc="space-between" ai="center">
            <Skeleton w={72} h={14} borderRadius="$2" />
            <Skeleton w={64} h={14} borderRadius="$2" />
          </XStack>
        ))}
      </YStack>
    </YStack>
  );
}

/**
 * A market whose account read failed keeps a card in the grid (P190): the
 * market's name where it is known, a figure's faint shape, then what failed
 * and Retry. A failure no market is named for shows one such card unnamed
 */
function LoanCardFailed({
  market,
  onRetry,
}: {
  market?: IBorrowMarketItem;
  onRetry: () => Promise<void>;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  return (
    <YStack testID="earn-desktop-your-loan-failed" {...CARD_FRAME}>
      <XStack ai="center" gap="$3">
        {market ? (
          <>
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
          </>
        ) : (
          <>
            <EarnDesktopEmptyPlaceholder width={36} height={36} />
            <EarnDesktopEmptyPlaceholder width={96} height={16} />
          </>
        )}
      </XStack>
      <YStack gap="$2">
        <XStack h="$6" jc="space-between" ai="center">
          <EarnDesktopEmptyPlaceholder width={72} />
          <EarnDesktopEmptyPlaceholder width={64} />
        </XStack>
        <EarnAccountMarketsError
          title={earnCopy.loadFailed}
          onRetry={onRetry}
        />
      </YStack>
    </YStack>
  );
}

/**
 * The account's loans above the Loans list, one card per market it borrows
 * in, the riskiest first: the market, then what backs its loans, what is
 * borrowed and the health factor, written as the Loans window writes the
 * position, the health factor in the Borrow page's words. Every card shows,
 * three to a row when wide: a loan near liquidation never folds away. A card
 * opens that market's card on My portfolio, where its rows withdraw, repay
 * and set collateral (useEarnDesktopOpenYourLoan). Nothing shows without a
 * loan
 */
export type IEarnDesktopYourLoansProps = {
  loans: IEarnDesktopAccountMarket[];
  /** The account's markets are read; until then a known count holds */
  isLoaded: boolean;
  hasError: boolean;
  onRetry?: () => Promise<void>;
  /**
   * The markets the account's read failed for. One with no card among the
   * loans gets a failed card that names it
   */
  failedMarkets?: IBorrowMarketItem[];
  accountScope: string;
  onOpenMarket: (market: IBorrowMarketItem) => void;
};

/**
 * What Your loans lists, as cards here or as the phone home's rows
 * (EarnPhoneLoansTab): the loans, riskiest first; the markets whose read
 * failed and have no loan to show (one unnamed where none is named); and how
 * many loans still to come hold their place while they load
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
  const isWide = media.gtMd;

  const { sortedLoans, failed, pendingCount } = useEarnYourLoansEntries({
    loans,
    isLoaded,
    hasError,
    onRetry,
    failedMarkets,
    accountScope,
  });
  const cards: ReactNode[] = sortedLoans.map((entry) => (
    <LoanCard
      key={buildBorrowMarketKey(entry.market)}
      entry={entry}
      onOpenMarket={onOpenMarket}
    />
  ));
  if (onRetry) {
    failed.forEach((market) => {
      cards.push(
        <LoanCardFailed
          key={market ? `failed-${buildBorrowMarketKey(market)}` : 'failed'}
          market={market}
          onRetry={onRetry}
        />,
      );
    });
  }
  // The loans still to come hold their place as cards of the same shape
  Array.from({ length: pendingCount }).forEach((_, index) => {
    cards.push(<LoanCardSkeleton key={`skeleton-${index}`} />);
  });

  let grid: ReactNode = null;
  if (cards.length && !isWide) {
    grid = <YStack gap="$2">{cards}</YStack>;
  } else if (cards.length) {
    // Rows of three; a short row keeps the cards a third wide
    const rows: ReactNode[][] = [];
    for (let index = 0; index < cards.length; index += CARDS_PER_ROW) {
      rows.push(cards.slice(index, index + CARDS_PER_ROW));
    }
    grid = (
      <YStack gap="$3">
        {rows.map((row, rowIndex) => (
          <XStack key={rowIndex} gap="$3">
            {row.map((card, index) => (
              <Stack key={index} flex={1} flexBasis={0} minWidth={0}>
                {card}
              </Stack>
            ))}
            {Array.from({ length: CARDS_PER_ROW - row.length }).map(
              (_, index) => (
                <Stack key={`room-${index}`} flex={1} flexBasis={0} />
              ),
            )}
          </XStack>
        ))}
      </YStack>
    );
  }

  return (
    // The cards come and go with the room under them, easing the list below
    <EasedSection>
      {grid ? (
        <YStack testID="earn-desktop-your-loans" gap="$3" pb="$8">
          <SizableText size="$headingMd">{earnCopy.yourLoans}</SizableText>
          {grid}
        </YStack>
      ) : null}
    </EasedSection>
  );
}

export const EarnDesktopYourLoans = memo(BasicEarnDesktopYourLoans);

/**
 * A Your loans card opens My portfolio on its market's card (demo 11-03),
 * where the market's rows withdraw, repay and set collateral. The apps do
 * the same once the Loans phase retires the Borrow page (P152, P160); until
 * then the card opens the market's Borrow page there, as before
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
 * Your loans over the home's account markets, for the wide home's cards and
 * the phone home's rows: the loans, the markets whose read failed (each
 * keeps a card that names it, GLOBAL-08), and each opening its market's card
 * on My portfolio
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
