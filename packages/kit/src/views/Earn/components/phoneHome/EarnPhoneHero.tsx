import { useCallback } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Icon,
  IconButton,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  settingsValuePersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PortfolioPhoneSharesBar } from '../../pages/EarnPositions/mobile/PortfolioPhoneTop';
import { EarnTestIDs } from '../../testIDs';
import { SkeletonLine } from '../desktopHome/EarnDesktopProtocolSplit';
import {
  EarnEarnings24hLine,
  TEXT_BEFORE_ICON_SPACE,
} from '../desktopHome/EarnEarnings24hLine';
import { TotalValue } from '../desktopHome/EarnTickingTotal';
import { EarnAccountTotalEarnedLine } from '../EarnTotalEarned/EarnAccountTotalEarned';

import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';
import type { IEarnDesktopShares } from '../desktopHome/earnDesktopHome.utils';

// My portfolio's phone figure on its line (P150): the number pressed here is
// the number that page opens on
const TOTAL_FONT_SIZE = 40;
const TOTAL_LINE_HEIGHT = 48;
const NO_SHARES: IEarnDesktopShares = { top: [], total: 0 };

/**
 * The phone home's hero (P400): Net Worth and the eye that hides every
 * amount (P468; rates and shares stay), the figure opening My portfolio,
 * Total earned (its window on a press, P469) or the labelled 24h estimate
 * until the server counts every position, the rewards to claim (P471) and
 * the split by protocol (P470). Without positions each part shows empty
 * (P467): $0.00, the earnings at zero, the bar's bare track
 */
export function EarnPhoneHero({
  totalFiatValue,
  hasUnpricedPosition,
  isValueUpdating,
  hasPricedPrincipal,
  earnings24h,
  totalEarned,
  isTotalEarnedPaused,
  shares,
  isLoading,
  isRefreshing,
  hasPositions,
  isEmptyPortfolio,
  hasReadError,
  rewards,
  onOpenPortfolio,
  onRefresh,
}: {
  totalFiatValue: string;
  hasUnpricedPosition: boolean;
  isValueUpdating: boolean;
  hasPricedPrincipal: boolean;
  earnings24h?: string;
  /** Once the server counts every position (state C) */
  totalEarned?: IEarnAccountTotalEarned;
  /** Total earned stands still while the page is off screen */
  isTotalEarnedPaused?: boolean;
  shares: IEarnDesktopShares;
  /** Until every source has answered for this account once */
  isLoading: boolean;
  isRefreshing?: boolean;
  hasPositions: boolean;
  /** A confirmed empty portfolio: every figure at zero */
  isEmptyPortfolio: boolean;
  /** A source failed: the rows stay, a dash where a figure is missing */
  hasReadError: boolean;
  /** The reward pills; none without a reward to claim */
  rewards?: ReactNode;
  onOpenPortfolio: () => void;
  /** The refresh button, where pulling down does not refresh (web) */
  onRefresh?: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const currency = settings.currencyInfo.symbol;
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const handleToggleHideValue = useCallback(async () => {
    const current = await settingsValuePersistAtom.get();
    await settingsValuePersistAtom.set({ hideValue: !current.hideValue });
  }, []);
  const label = intl.formatMessage({ id: ETranslations.defi_net_worth });
  const hasIncompleteValue = hasUnpricedPosition || isValueUpdating;

  let earningsRow: ReactNode = null;
  if (isLoading) {
    earningsRow = <SkeletonLine height={24} width={120} barHeight={16} />;
  } else if (hasPositions || isEmptyPortfolio || hasReadError) {
    earningsRow = totalEarned ? (
      <EarnAccountTotalEarnedLine
        totalEarned={totalEarned}
        currency={currency}
        paused={isTotalEarnedPaused}
        valueSize="$bodyLgMedium"
        labelSize="$bodyLg"
        // Masked, it is subdued and lowered as Net Worth above it is
        hiddenColor="$textSubdued"
        lowerHiddenAsterisks
      />
    ) : (
      <EarnEarnings24hLine
        earnings24h={isEmptyPortfolio ? '0' : earnings24h}
        currency={currency}
        isHidden={isHidden}
        large
      />
    );
  }

  // As the wide hero's split: none while a figure is missing
  let split: ReactNode = null;
  if (hasIncompleteValue && earnings24h === undefined) {
    split = null;
  } else if (isLoading) {
    split = <SkeletonLine height={6} width="100%" barHeight={6} />;
  } else if (isEmptyPortfolio) {
    split = (
      <PortfolioPhoneSharesBar shares={NO_SHARES} testIDPrefix="earn-phone" />
    );
  } else if (shares.top.length) {
    split = (
      <PortfolioPhoneSharesBar shares={shares} testIDPrefix="earn-phone" />
    );
  }

  return (
    <YStack testID="earn-phone-hero">
      <YStack gap="$2">
        <XStack ai="center" gap="$1">
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            mr={TEXT_BEFORE_ICON_SPACE}
          >
            {label}
          </SizableText>
          <YStack my="$-1">
            <IconButton
              testID="earn-phone-hide-value"
              hotKey
              aria-label={intl.formatMessage({
                id: isHidden
                  ? ETranslations.perp_simple_show_assets__action
                  : ETranslations.perp_simple_hide_assets__action,
              })}
              variant="tertiary"
              size="small"
              icon={isHidden ? 'EyeOffOutline' : 'EyeOutline'}
              onPress={handleToggleHideValue}
            />
          </YStack>
        </XStack>
        {isLoading ? (
          <SkeletonLine height={TOTAL_LINE_HEIGHT} width={176} barHeight={40} />
        ) : (
          <XStack ai="center" gap="$3" alignSelf="flex-start" maxWidth="100%">
            <XStack
              testID={EarnTestIDs.portfolioEntry}
              role="button"
              aria-label={label}
              ai="center"
              gap="$1"
              minWidth={0}
              flexShrink={1}
              userSelect="none"
              pressStyle={{ opacity: 0.5 }}
              onPress={onOpenPortfolio}
            >
              <YStack
                h={TOTAL_LINE_HEIGHT}
                jc="center"
                minWidth={0}
                flexShrink={1}
              >
                {hasIncompleteValue && !hasPricedPrincipal ? (
                  <SizableText fontSize={TOTAL_FONT_SIZE} fontWeight="600">
                    {isHidden ? '****' : '—'}
                  </SizableText>
                ) : (
                  <TotalValue
                    value={new BigNumber(totalFiatValue).toNumber() || 0}
                    currency={currency}
                    fontSize={TOTAL_FONT_SIZE}
                    isHidden={isHidden}
                  />
                )}
              </YStack>
              <Icon
                name="ChevronRightSmallOutline"
                size="$6"
                color="$iconSubdued"
                flexShrink={0}
              />
            </XStack>
            {onRefresh ? (
              <IconButton
                testID="earn-phone-refresh"
                hotKey
                aria-label={intl.formatMessage({
                  id: ETranslations.global_refresh,
                })}
                icon="RefreshCcwOutline"
                variant="tertiary"
                loading={isRefreshing}
                onPress={onRefresh}
              />
            ) : null}
          </XStack>
        )}
        {earningsRow}
      </YStack>
      {!isLoading && rewards ? <YStack pt="$4">{rewards}</YStack> : null}
      {split ? <YStack pt="$5">{split}</YStack> : null}
    </YStack>
  );
}
