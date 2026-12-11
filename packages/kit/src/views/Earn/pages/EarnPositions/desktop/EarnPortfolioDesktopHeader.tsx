import { useCallback } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  IconButton,
  SizableText,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import {
  settingsValuePersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { ANIMATE_ONLY_BG_COLOR } from '../../../components/desktopHome/earnDesktopColorEase';
import { SkeletonLine } from '../../../components/desktopHome/EarnDesktopProtocolSplit';
import {
  EarnEarnings24hLine,
  TEXT_BEFORE_ICON_SPACE,
} from '../../../components/desktopHome/EarnEarnings24hLine';
import { TotalValue } from '../../../components/desktopHome/EarnTickingTotal';
import { EarnAccountTotalEarnedLine } from '../../../components/EarnTotalEarned/EarnAccountTotalEarned';
import { isEarnDesktopDesignPlatform } from '../../../hooks/useEarnLayout';

import type { IEarnAccountTotalEarned } from '../../../hooks/usePortfolioEarnings';

// The DeFi home's Net Worth size and line: the number pressed there is the
// number this page opens on. The phone design's figure is smaller on the
// same line (P150)
const TOTAL_FONT_SIZE = 48;
const PHONE_TOTAL_FONT_SIZE = 40;
const TOTAL_LINE_HEIGHT = 48;

/**
 * The wide My portfolio's top: Net Worth leads the page as it leads the DeFi
 * home (its size, the day's earnings under it, the eye and the refresh).
 * Once the server counts every position, Total
 * earned takes the day's earnings' place, as on the home (PORT-01). Net
 * Worth stands still between reads: only Total earned counts up (PORT-22).
 * Rewards, the page's second figure, is in its tab. The phone design's top
 * is the same (P150, P158, P161, P162), smaller, its notes opened by a press
 */
export function EarnPortfolioDesktopHeader({
  phone = false,
  netWorth,
  earnings24h,
  totalEarned,
  isTotalEarnedPaused,
  showEarnings,
  isLoading,
  refreshButton,
}: {
  /** The phone design's top (P150) */
  phone?: boolean;
  netWorth?: string;
  /** What the home states under its Net Worth; none where it hasn't shown one */
  earnings24h?: string;
  /** The filtered networks' Total earned, once every position is counted (state C) */
  totalEarned?: IEarnAccountTotalEarned;
  /** Total earned stands still while the page is off screen */
  isTotalEarnedPaused?: boolean;
  /** The day's earnings line, even before a figure is in */
  showEarnings?: boolean;
  /** A first load: the figures wait for every protocol */
  isLoading: boolean;
  refreshButton?: React.ReactNode;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const [settings] = useSettingsPersistAtom();
  const currency = settings.currencyInfo.symbol;
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const handleToggleHideValue = useCallback(async () => {
    const current = await settingsValuePersistAtom.get();
    await settingsValuePersistAtom.set({ hideValue: !current.hideValue });
  }, []);
  const isDesktopDesign = !phone && isEarnDesktopDesignPlatform();
  const totalFontSize = phone ? PHONE_TOTAL_FONT_SIZE : TOTAL_FONT_SIZE;
  const total =
    netWorth === undefined ? undefined : new BigNumber(netWorth).toNumber();

  let earningsRow: React.ReactNode = null;
  if (isLoading && total !== undefined) {
    earningsRow = phone ? (
      <SkeletonLine height={24} width={120} barHeight={16} />
    ) : (
      <SkeletonLine height={20} width={180} barHeight={14} />
    );
  } else if (totalEarned) {
    earningsRow = (
      <EarnAccountTotalEarnedLine
        totalEarned={totalEarned}
        currency={currency}
        paused={isTotalEarnedPaused}
        valueSize={phone ? '$bodyLgMedium' : undefined}
        labelSize={phone ? '$bodyLg' : undefined}
        // Masked, it is subdued and lowered as Net Worth above it is
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
      />
    );
  } else if (showEarnings || earnings24h !== undefined) {
    earningsRow = (
      <EarnEarnings24hLine
        earnings24h={earnings24h}
        currency={currency}
        isHidden={isHidden}
        useDesktopHomeHint={isDesktopDesign}
        large={phone}
      />
    );
  }

  let netWorthFigure: React.ReactNode;
  if (total === undefined) {
    netWorthFigure = (
      <SizableText
        testID="earn-my-portfolio-unavailable"
        size="$heading3xl"
        height={TOTAL_LINE_HEIGHT}
      >
        —
      </SizableText>
    );
  } else if (isLoading) {
    netWorthFigure = (
      <SkeletonLine
        height={TOTAL_LINE_HEIGHT}
        width={phone ? 176 : 209}
        barHeight={40}
      />
    );
  } else {
    netWorthFigure = (
      <YStack
        testID="earn-my-portfolio-net-worth"
        h={TOTAL_LINE_HEIGHT}
        jc="center"
        minWidth={0}
        flexShrink={1}
      >
        <TotalValue
          value={total || 0}
          currency={currency}
          fontSize={totalFontSize}
          isHidden={isHidden}
        />
      </YStack>
    );
  }
  return (
    <YStack px="$5" pt={isDesktopDesign ? '$4' : '$2'} pb="$6" gap="$2">
      <XStack
        ai="center"
        gap="$1"
        h={isDesktopDesign ? 30 : undefined}
        mb={isDesktopDesign ? '$-1' : undefined}
      >
        <SizableText
          size={phone ? '$bodyMd' : '$bodyLgMedium'}
          color="$textSubdued"
          mr={TEXT_BEFORE_ICON_SPACE}
        >
          {intl.formatMessage({ id: ETranslations.defi_net_worth })}
        </SizableText>
        <YStack my={isDesktopDesign ? undefined : '$-1'}>
          <IconButton
            testID="earn-my-portfolio-hide-value"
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
      <XStack ai="center" gap="$3" alignSelf="flex-start" maxWidth="100%">
        {netWorthFigure}
        {!isLoading && refreshButton}
      </XStack>
      {earningsRow}
    </YStack>
  );
}

/**
 * Rewards' figure in its tab, after the name: the tab says what it holds.
 * Pointing at it says what Rewards counts (OK-64463). The hover trigger
 * takes the press that lands on it, so it opens the tab itself
 */
export function EarnPortfolioRewardsTabFigure({
  value,
  isLoading,
  onPress,
}: {
  value: string;
  isLoading: boolean;
  /** Opens the tab, as a press on its name does */
  onPress: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  if (isLoading) {
    return null;
  }
  return (
    <Tooltip
      placement="top"
      onPress={onPress}
      renderContent={intl.formatMessage({
        id: ETranslations.earn_portfolio_rewards_tooltip__desc,
      })}
      renderTrigger={
        <YStack testID="earn-my-portfolio-tab-rewards-figure">
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyLgMedium"
            color="$textSubdued"
            formatter="value"
            formatterOptions={{ currency: settings.currencyInfo.symbol }}
            numberOfLines={1}
          >
            {value}
          </NumberSizeableTextWrapper>
        </YStack>
      }
    />
  );
}
