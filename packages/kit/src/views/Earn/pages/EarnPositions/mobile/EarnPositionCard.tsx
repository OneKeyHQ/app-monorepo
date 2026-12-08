import { memo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import type {
  IEarnPortfolioPosition,
  IEarnPositionManageTarget,
} from '@onekeyhq/shared/types/earn/portfolioPositions';

import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';
import { EarnTestIDs } from '../../../testIDs';
import {
  LendingAlerts,
  LendingCardScope,
  LendingHealthLine,
  LendingHistoryButton,
  LendingPendingBadge,
} from '../EarnLendingActions';
import { EarnPositionHealthFactorRow } from '../EarnPositionHealthFactorRow';

import {
  EarnHoldingSections,
  LendingRewardsPanel,
} from './EarnHoldingSections';
import {
  canRedeemFromCard,
  hasPositionDetailPage,
  isLoanPositionCard,
  isPositiveAmountText,
  lendingMarketOf,
  sellsEarly,
} from './myPortfolio.utils';

import type { IEarnHoldingRedeem } from './EarnHoldingSections';
import type { IEarnPositionView } from './earnPositionModel';

export type IEarnPositionCardHandlers = {
  /** opens the position's own Earn detail page (EarnNavigation.pushToEarnProtocolDetails) */
  onManage?: (target: IEarnPositionManageTarget) => void;
  /**
   * Opens the withdrawal of the position's principal, where the detail
   * page's Redeem goes; `byOrder` for a provider that picks an order rather
   * than an amount. May read first, and then returns the read.
   */
  onRedeem?: (
    target: IEarnPositionManageTarget,
    options: { byOrder: boolean },
  ) => void | Promise<void>;
  /** reads that withdrawal's form ahead, for the token it redeems */
  onWarmRedeem?: (
    target: IEarnPositionManageTarget,
    inputTokenAddress: string,
  ) => void;
};

/**
 * The PnL under the card value (figma 30490-21077): "+$0.84 (+1.69%)",
 * the server's numbers formatted here, green up and red down. A server that
 * only sends the styled texts (before 6.6.1) still gets them; a provider
 * that reports "Total earned" instead keeps that line, subdued.
 */
export function PositionPnlLine({
  position,
}: {
  position: IEarnPortfolioPosition;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const { pnl, investment } = position.earn;
  if (pnl) {
    const fiat = new BigNumber(pnl.fiatValue);
    let color = '$textSubdued';
    if (fiat.gt(0)) {
      color = '$textSuccess';
    } else if (fiat.lt(0)) {
      color = '$textCritical';
    }
    const percent =
      pnl.percent === undefined
        ? undefined
        : numberFormat(pnl.percent, {
            formatter: 'priceChange',
            formatterOptions: { showPlusMinusSigns: true },
          });
    // The value formatter reads every negative as "under a cent", so a
    // loss is formatted as its size and signed here: "-$1.20", and under a
    // cent the sign still leads, "+< $0.01" / "-< $0.01". Hidden with the
    // balances.
    const size = numberFormat(fiat.abs().toFixed(), {
      formatter: 'value',
      formatterOptions: { currency: currencyInfo.symbol },
    });
    const sign = fiat.lt(0) ? '-' : '+';
    const fiatText = `${sign}${size}`;
    return (
      <XStack ai="center" gap="$1">
        <SizableText size="$bodySm" color={color} numberOfLines={1}>
          {hideValue ? '****' : fiatText}
        </SizableText>
        {percent ? (
          <SizableText size="$bodySm" color={color} numberOfLines={1}>
            {`(${percent})`}
          </SizableText>
        ) : null}
      </XStack>
    );
  }
  const { netPnl, netPnlFiatValue, totalReward } = investment;
  const hideDesktopAmount = platformEnv.isDesktop && hideValue;
  if (netPnl) {
    return (
      <XStack ai="center" gap="$1">
        <EarnText
          size="$bodySm"
          text={
            hideDesktopAmount && netPnlFiatValue
              ? { text: '****' }
              : netPnlFiatValue
          }
        />
        <EarnText
          size="$bodySm"
          text={hideDesktopAmount ? { text: '****' } : netPnl}
        />
      </XStack>
    );
  }
  if (totalReward) {
    // Named first, then the amount, green once something was earned, as
    // the PnL above reads a gain
    return (
      <XStack ai="center" gap="$1">
        <EarnText
          size="$bodySm"
          color="$textSubdued"
          text={{
            text: intl.formatMessage({
              id: ETranslations.earn_referral_total_earned,
            }),
          }}
        />
        <EarnText
          size="$bodySm"
          color={
            isPositiveAmountText(totalReward.description.text)
              ? '$textSuccess'
              : '$textSubdued'
          }
          text={hideDesktopAmount ? { text: '****' } : totalReward.description}
        />
      </XStack>
    );
  }
  return null;
}

/**
 * The holding's way out, named as the form it opens names it: Withdraw, or
 * for a Pendle PT Sell early before maturity and Redeem after (demo 10-29);
 * the manage page sells the PT on its withdraw tab. Off, not gone, when the server says the page's own Redeem
 * would be (withdrawals switched off, nothing withdrawable), as the page
 * keeps it. The phone card and the wide layout's holding share it.
 */
export function useHoldingRedeem(
  position: IEarnPositionView,
  onRedeem: IEarnPositionCardHandlers['onRedeem'],
  onWarmRedeem?: IEarnPositionCardHandlers['onWarmRedeem'],
): IEarnHoldingRedeem | undefined {
  const intl = useIntl();
  const { source } = position;
  if (!onRedeem || !canRedeemFromCard(position)) {
    return undefined;
  }
  const byOrder = Boolean(source.earn.redeem?.byOrder);
  const isPendle = earnUtils.isPendleProvider({
    providerName: source.earn.manage.provider,
  });
  let labelId = ETranslations.global_withdraw;
  if (isPendle) {
    labelId = sellsEarly(source)
      ? ETranslations.defi_sell_early
      : ETranslations.earn_redeem;
  }
  return {
    label: intl.formatMessage({ id: labelId }),
    disabled: source.earn.redeem?.disabled,
    onPress: () => onRedeem(source.earn.manage, { byOrder }),
    // An order-picking withdrawal opens its own list, not the form, and a
    // sale before maturity has no ways out to read ahead
    onWarm:
      onWarmRedeem &&
      !byOrder &&
      !sellsEarly(source) &&
      !source.earn.redeem?.disabled
        ? (inputTokenAddress) =>
            onWarmRedeem(source.earn.manage, inputTokenAddress)
        : undefined,
  };
}

/**
 * One holding (product 10-14): badge, name, value and a chevron on the
 * header line, which opens the detail page, the PnL under it, an optional
 * health factor line, then the panels, each row with its own action. No
 * Manage or Claim under the card: every action sits on its row.
 */
function EarnPositionCardCmp({
  position,
  onManage,
  onRedeem,
  onWarmRedeem,
}: { position: IEarnPositionView } & IEarnPositionCardHandlers) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const { value, meta, source, action, hasDeposit } = position;
  // A loan's card has no page of its own on web (demo 11-10)
  const canOpen =
    Boolean(action) &&
    Boolean(onManage) &&
    hasPositionDetailPage(source) &&
    (platformEnv.isNative || !isLoanPositionCard(position));
  const openDetail =
    canOpen && action ? () => onManage?.(action.target) : undefined;
  const redeem = useHoldingRedeem(position, onRedeem, onWarmRedeem);
  const lendingMarket = lendingMarketOf(position);
  // After the value: the way to the detail page, a lending market's
  // History in its place, or the room alone, so every value ends on one
  // edge
  let headerEnd = <Stack w="$5" />;
  if (openDetail) {
    headerEnd = (
      <Icon name="ChevronRightSmallOutline" size="$5" color="$iconSubdued" />
    );
  } else if (lendingMarket) {
    headerEnd = <LendingHistoryButton market={lendingMarket} />;
  }

  return (
    <YStack gap="$3" testID={EarnTestIDs.portfolioItem(source.protocolName)}>
      <YStack
        {...(openDetail
          ? {
              role: 'button',
              onPress: openDetail,
              cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
              pressStyle: { opacity: 0.6 },
              ...buildKeyboardPressProps(openDetail, 2),
            }
          : {})}
      >
        <XStack ai="center" jc="space-between" gap="$2" minHeight={28}>
          <XStack ai="center" gap="$2" flex={1} minWidth={0}>
            {/* one color for every badge: Locked is a state, not a warning */}
            <Badge badgeType="success" badgeSize="sm" flexShrink={0}>
              <Badge.Text>{position.badgeLabel}</Badge.Text>
            </Badge>
            {/* Two lines before it cuts: the end often tells two
                positions apart, "…Return(USDT)" and "…Return(U)" */}
            {position.name ? (
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={2}
                flex={1}
              >
                {position.name}
              </SizableText>
            ) : null}
            {lendingMarket ? (
              <LendingPendingBadge market={lendingMarket} />
            ) : null}
          </XStack>
          <XStack ai="center" gap="$1" flexShrink={0}>
            <ProtocolValueCell
              value={value.value}
              currencySymbol={currencyInfo.symbol}
              priceUnavailableLabel={intl.formatMessage({
                id: ETranslations.wallet_price_unavailable,
              })}
              partialPriceUnavailableLabel={intl.formatMessage({
                id: ETranslations.wallet_partial_price_unavailable,
              })}
              isUnavailable={!value.hasAvailableValue}
              showPriceUnavailableTooltip={
                value.hasAvailableValue && value.hasUnavailableValue
              }
              size="$bodyLgMedium"
              textAlign="right"
              numberOfLines={1}
            />
            {headerEnd}
          </XStack>
        </XStack>
        {hasDeposit ? (
          // Right-aligned under the value (the padding skips the chevron),
          // on a line of its own: a long "Total earned" takes the room under
          // the name instead of squeezing the badge and name out.
          <XStack jc="flex-end" pr="$6">
            <PositionPnlLine position={source} />
          </XStack>
        ) : null}
      </YStack>

      {lendingMarket ? (
        // A lending market's card read from the market carries what the
        // market's own page did (demo 11-03, 11-10): its figures, its
        // warnings, and its rewards as the last panel
        <LendingCardScope market={lendingMarket}>
          <LendingHealthLine meta={meta} stacked />
          <LendingAlerts />
          <EarnHoldingSections position={position} redeem={redeem} />
          <LendingRewardsPanel />
        </LendingCardScope>
      ) : (
        <>
          {meta?.kind === 'healthFactor' ? (
            <EarnPositionHealthFactorRow meta={meta} />
          ) : null}
          <EarnHoldingSections position={position} redeem={redeem} />
        </>
      )}
    </YStack>
  );
}

export const EarnPositionCard = memo(EarnPositionCardCmp);
