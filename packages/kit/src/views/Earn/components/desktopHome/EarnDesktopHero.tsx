import type { ReactNode } from 'react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Icon,
  IconButton,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_HEIGHT } from '@onekeyhq/components/src/utils/animationConstants';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  settingsValuePersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { DeFiPortfolioStackedBar } from '../../../Home/components/DeFiListBlock/DeFiPortfolioStackedBar';
import { EarnTestIDs } from '../../testIDs';
import { EarnAccountTotalEarnedLine } from '../EarnTotalEarned/EarnAccountTotalEarned';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { buildEarnHeroPortfolioSlices } from './earnDesktopHome.utils';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import { SkeletonLine } from './EarnDesktopProtocolSplit';
import { EarnDesktopRewardPillsSkeleton } from './EarnDesktopRewardPills';
import { warmEarnPositions } from './earnDesktopWarm';
import {
  EarnEarnings24hLine,
  TEXT_BEFORE_ICON_SPACE,
} from './EarnEarnings24hLine';
import { TotalValue } from './EarnTickingTotal';

import type { IEarnDesktopShares } from './earnDesktopHome.utils';
import type { IPortfolioSlice } from '../../../Home/components/DeFiListBlock/DeFiPortfolioStats';
import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';

// The wallet home's balance size, with the same line height. A total too long
// for the hero beside the banner takes the largest of these that fits, the way
// a phone's auto-sizing label shrinks, and keeps the 48px line
const TOTAL_FONT_SIZES = [48, 44, 40] as const;
type ITotalFontSize = (typeof TOTAL_FONT_SIZES)[number];
const TOTAL_FONT_SIZE: ITotalFontSize = 48;
const MIN_TOTAL_FONT_SIZE: ITotalFontSize = 40;
// The chevron keeps about the same proportion to the number
const CHEVRON_SIZE = {
  48: { token: '$8', px: 32 },
  44: { token: '$7', px: 28 },
  40: { token: '$6', px: 24 },
} as const;
// The entry's left padding and the gap before the chevron
const ENTRY_PADDING_WIDTH = 16;
// The refresh button after the entry (36px) and the gap before it, as the
// wallet home places its own
const REFRESH_WIDTH = 12 + 36;
// Growing back needs this much room, so a total moving over the edge of a
// size does not flip between two
const GROW_SPARE_WIDTH = 8;
// The hero's gap between its rows ($6). The rewards row takes the one above
// it into its own height, so the two ease in and out as one
const HERO_GAP = 24;
const REWARDS_EASE_MS = 250;
const REWARDS_EASE = ['smooth', { duration: REWARDS_EASE_MS }] as [
  'smooth',
  { duration: number },
];
const EMPTY_PORTFOLIO_SLICES: IPortfolioSlice[] = [];
// Whether an account had rewards to claim when its hero last loaded: while
// it loads again, their row keeps its place unless they are known to be none
const hadRewardsByAccount = new Map<string, boolean>();

/**
 * The rewards row's place under the totals. While the hero loads it keeps the
 * row's room with placeholder pills, as the rest of the hero does, unless the
 * account is known to have none; then it eases to the row's own height (none
 * when there is nothing to claim) instead of moving the page at once
 */
function RewardsRow({
  isLoading,
  isReserved,
  onHasRow,
  children,
}: {
  isLoading: boolean;
  isReserved: boolean;
  /** Known once loaded: whether there is a row */
  onHasRow: (hasRow: boolean) => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const contentRef = useRef<unknown>(null);
  // The row's own height, measured; until then the box takes its content's
  const [rowHeight, setRowHeight] = useState<number>();
  let content: ReactNode = children;
  if (isLoading) {
    content = isReserved ? <EarnDesktopRewardPillsSkeleton /> : null;
  }
  // Read before the change paints, so the box never shows a height its
  // content no longer has
  useLayoutEffect(() => {
    const element = contentRef.current as HTMLElement | null;
    const rect = element?.getBoundingClientRect?.();
    if (rect) {
      setRowHeight(Math.round(rect.height));
    }
  }, [children, isLoading, isReserved]);
  const height = rowHeight ? HERO_GAP + rowHeight : 0;
  useEffect(() => {
    if (!isLoading && rowHeight !== undefined) {
      onHasRow(rowHeight > 0);
    }
  }, [isLoading, onHasRow, rowHeight]);
  return (
    <YStack
      mt={-HERO_GAP}
      h={rowHeight === undefined ? undefined : height}
      overflow="hidden"
      transition={reduceMotion ? undefined : REWARDS_EASE}
      animateOnly={ANIMATE_ONLY_HEIGHT}
    >
      <YStack pt={HERO_GAP}>
        <YStack
          ref={contentRef as never}
          onLayout={(event) =>
            setRowHeight(Math.round(event.nativeEvent.layout.height))
          }
        >
          {content}
        </YStack>
      </YStack>
    </YStack>
  );
}

function BasicEarnDesktopHero({
  totalFiatValue,
  hasUnpricedPosition,
  isValueUpdating,
  hasPricedPrincipal,
  earnings24h,
  totalEarned,
  isTotalEarnedPaused,
  shares,
  cachedShares,
  isLoading,
  isRefreshing,
  hasPositions,
  isEmptyPortfolio,
  hasReadError,
  minHeight,
  onOpenPortfolio,
  onRefresh,
  rewards,
  hidesSplit,
  useDesktopHomeHint,
}: {
  totalFiatValue: string;
  hasUnpricedPosition?: boolean;
  isValueUpdating: boolean;
  hasPricedPrincipal: boolean;
  earnings24h?: string;
  /**
   * The account's Total earned once the server counts every position
   * (state C): it takes the 24h estimate's place
   */
  totalEarned?: IEarnAccountTotalEarned;
  /** Total earned stands still while the page is off screen */
  isTotalEarnedPaused?: boolean;
  shares: IEarnDesktopShares;
  /** Last complete protocol split for this desktop account, reused while loading or on partial read failure */
  cachedShares?: IEarnDesktopShares;
  /** Until every source has answered for this account once */
  isLoading: boolean;
  isRefreshing?: boolean;
  hasPositions: boolean;
  /** A confirmed empty portfolio (D120): every figure at zero */
  isEmptyPortfolio?: boolean;
  /**
   * A source failed to answer: the hero keeps its rows, a dash where a
   * figure is missing, and the error with Retry sits under it
   */
  hasReadError?: boolean;
  /** The banner card's height, when the banner sits beside */
  minHeight?: number;
  onOpenPortfolio: () => void;
  /** The page's refresh, the one pulling down runs on the phone */
  onRefresh?: () => void;
  /** The rewards to claim, in the row under the totals */
  rewards?: ReactNode;
  /** The phone layout leaves the split by protocol out */
  hidesSplit?: boolean;
  useDesktopHomeHint?: boolean;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const currency = settings.currencyInfo.symbol;
  const total = new BigNumber(totalFiatValue).toNumber() || 0;
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const hasIncompleteValue = hasUnpricedPosition || isValueUpdating;
  const handleToggleHideValue = useCallback(async () => {
    const current = await settingsValuePersistAtom.get();
    await settingsValuePersistAtom.set({ hideValue: !current.hideValue });
  }, []);
  const label = intl.formatMessage({
    id: ETranslations.defi_net_worth,
  });
  const reduceMotion = useReducedMotion();

  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountKey =
    activeAccount.indexedAccount?.id || activeAccount.account?.id || '';
  const handleHasRewards = useCallback(
    (hasRow: boolean) => hadRewardsByAccount.set(accountKey, hasRow),
    [accountKey],
  );

  // The size comes from an unseen copy of the total at 64px: the text scales
  // with its size, so the largest size that fits is known in one step, with
  // no frame of a cut-off number
  const [heroWidth, setHeroWidth] = useState(0);
  const [fullWidth, setFullWidth] = useState(0);
  const [fontSize, setFontSize] = useState<ITotalFontSize>(TOTAL_FONT_SIZE);
  if (heroWidth && fullWidth) {
    const fits = (size: ITotalFontSize) =>
      (fullWidth * size) / TOTAL_FONT_SIZE +
        ENTRY_PADDING_WIDTH +
        CHEVRON_SIZE[size].px +
        (onRefresh ? REFRESH_WIDTH : 0) +
        (size > fontSize ? GROW_SPARE_WIDTH : 0) <=
      heroWidth;
    const nextFontSize = TOTAL_FONT_SIZES.find(fits) ?? MIN_TOTAL_FONT_SIZE;
    if (nextFontSize !== fontSize) {
      setFontSize(nextFontSize);
    }
  }

  // A subtotal stands in while the rest of the account is read: the figures
  // still on their way are loading, as the rewards row under them is, not a
  // dash and a gap that read as nothing to show (QA 075, 105)
  const isEstimateLoading =
    isLoading || (isValueUpdating && earnings24h === undefined);
  let earningsRow: ReactNode = null;
  if (isLoading || (isEstimateLoading && !totalEarned)) {
    earningsRow = <SkeletonLine height={20} width={180} barHeight={14} />;
  } else if (hasPositions || isEmptyPortfolio || hasReadError) {
    earningsRow = totalEarned ? (
      <EarnAccountTotalEarnedLine
        totalEarned={totalEarned}
        currency={currency}
        paused={isTotalEarnedPaused}
        // Masked, it is subdued and lowered as the figures above it are
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
      />
    ) : (
      <EarnEarnings24hLine
        earnings24h={isEmptyPortfolio ? '0' : earnings24h}
        currency={currency}
        isHidden={isHidden}
        useDesktopHomeHint={useDesktopHomeHint}
      />
    );
  }

  const renderNetWorth = (size: ITotalFontSize) =>
    hasIncompleteValue && !hasPricedPrincipal ? (
      <SizableText fontSize={size} fontWeight="600">
        {isHidden ? '****' : '—'}
      </SizableText>
    ) : (
      // Net Worth stands still between reads, as the wallet home's balance
      <TotalValue
        value={total}
        currency={currency}
        fontSize={size}
        isHidden={isHidden}
      />
    );
  const portfolioSlices = useMemo(
    () => buildEarnHeroPortfolioSlices(shares),
    [shares],
  );
  const cachedPortfolioSlices = useMemo(
    () =>
      cachedShares
        ? buildEarnHeroPortfolioSlices(cachedShares)
        : EMPTY_PORTFOLIO_SLICES,
    [cachedShares],
  );
  let split: ReactNode = null;
  if (hidesSplit || isEmptyPortfolio) {
    split = null;
  } else if (isEstimateLoading) {
    split = cachedPortfolioSlices.length ? (
      <DeFiPortfolioStackedBar slices={cachedPortfolioSlices} />
    ) : (
      <DeFiPortfolioStackedBar slices={EMPTY_PORTFOLIO_SLICES} isLoading />
    );
  } else if (hasIncompleteValue && earnings24h === undefined) {
    // A read that failed: keep the last complete split when available;
    // otherwise omit rather than passing a partial read for the whole
    split = cachedPortfolioSlices.length ? (
      <DeFiPortfolioStackedBar slices={cachedPortfolioSlices} />
    ) : null;
  } else if (portfolioSlices.length) {
    split = <DeFiPortfolioStackedBar slices={portfolioSlices} />;
  }

  return (
    // As tall as the banner beside it, so both start and end together: the
    // label on its top edge, the split's legend on its bottom edge
    <YStack
      flex={1}
      minWidth={0}
      minHeight={minHeight}
      jc="space-between"
      gap="$6"
      onLayout={(event) =>
        setHeroWidth(Math.round(event.nativeEvent.layout.width))
      }
    >
      {/* Unseen, at full size, so the total's size is picked before it shows */}
      {isLoading ? null : (
        <XStack
          position="absolute"
          t={0}
          l={0}
          opacity={0}
          pointerEvents="none"
          aria-hidden
          onLayout={(event) =>
            setFullWidth(Math.ceil(event.nativeEvent.layout.width))
          }
        >
          {renderNetWorth(TOTAL_FONT_SIZE)}
        </XStack>
      )}
      <YStack gap="$2">
        {/* The eye hides and shows values the way pressing the wallet home
            balance does */}
        {/* My portfolio's label row (EarnPortfolioDesktopHeader), so the total
            stays where it is when it is opened */}
        <XStack
          ai="center"
          gap="$1"
          h={hidesSplit ? undefined : 30}
          mb={hidesSplit ? undefined : '$-1'}
        >
          <SizableText
            size="$bodyLgMedium"
            color="$textSubdued"
            mr={TEXT_BEFORE_ICON_SPACE}
          >
            {label}
          </SizableText>
          <YStack my={hidesSplit ? '$-1' : undefined}>
            <IconButton
              testID="earn-desktop-hide-value"
              // Without it the button swallows every key, Tab included
              hotKey
              aria-label={intl.formatMessage({
                id: isHidden
                  ? ETranslations.perp_simple_show_assets__action
                  : ETranslations.perp_simple_hide_assets__action,
              })}
              variant="tertiary"
              size="small"
              icon={isHidden ? 'EyeOffOutline' : 'EyeOutline'}
              transition={reduceMotion ? undefined : 'quick'}
              animateOnly={ANIMATE_ONLY_BG_COLOR}
              onPress={handleToggleHideValue}
            />
          </YStack>
        </XStack>
        {/* As on the phone, the total and its chevron open Positions. The
            highlight pads the number evenly: the chevron's own margin is its
            right side, and the negative margins keep the number in place */}
        {isLoading ? (
          // The wallet home's balance skeleton
          <SkeletonLine height={TOTAL_FONT_SIZE} width={209} barHeight={40} />
        ) : (
          // The refresh button follows the total, as on the wallet home
          <XStack ai="center" gap="$3" alignSelf="flex-start" maxWidth="100%">
            <XStack
              testID={EarnTestIDs.portfolioEntry}
              role="button"
              aria-label={label}
              ai="center"
              gap="$1"
              minWidth={0}
              flexShrink={1}
              pl="$3"
              ml="$-3"
              py="$1"
              my="$-1"
              borderRadius="$3"
              cursor="pointer"
              userSelect="none"
              hoverStyle={{ bg: '$bgHover' }}
              pressStyle={{ bg: '$bgActive' }}
              transition={reduceMotion ? undefined : 'quick'}
              animateOnly={ANIMATE_ONLY_BG_COLOR}
              onPress={onOpenPortfolio}
              onHoverIn={warmEarnPositions}
              onFocus={warmEarnPositions}
              {...buildKeyboardPressProps(onOpenPortfolio)}
            >
              {/* Every size keeps the 48px line, so nothing below moves */}
              <YStack
                h={TOTAL_FONT_SIZE}
                jc="center"
                minWidth={0}
                flexShrink={1}
              >
                {renderNetWorth(fontSize)}
              </YStack>
              <Icon
                name="ChevronRightSmallOutline"
                size={CHEVRON_SIZE[fontSize].token}
                color="$iconSubdued"
                flexShrink={0}
              />
            </XStack>
            {onRefresh ? (
              <IconButton
                testID="earn-desktop-refresh"
                hotKey
                aria-label={intl.formatMessage({
                  id: ETranslations.global_refresh,
                })}
                icon="RefreshCcwOutline"
                variant="tertiary"
                loading={isRefreshing}
                transition={reduceMotion ? undefined : 'quick'}
                animateOnly={ANIMATE_ONLY_BG_COLOR}
                onPress={onRefresh}
              />
            ) : null}
          </XStack>
        )}
        {earningsRow}
      </YStack>
      <RewardsRow
        isLoading={isLoading || isValueUpdating}
        isReserved={hadRewardsByAccount.get(accountKey) !== false}
        onHasRow={handleHasRewards}
      >
        {rewards}
      </RewardsRow>
      {split}
    </YStack>
  );
}

export const EarnDesktopHero = memo(BasicEarnDesktopHero);
