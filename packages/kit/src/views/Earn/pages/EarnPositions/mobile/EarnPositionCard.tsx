import { memo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, XStack, YStack } from '@onekeyhq/components';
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
import {
  hasEarnTotalEarnedHistory,
  isEarnTotalEarnedDataUsable,
} from '../../../components/EarnTotalEarned/earnTotalEarned.utils';
import { EarnTotalEarnedValue } from '../../../components/EarnTotalEarned/EarnTotalEarnedValue';
import { EarnTotalEarnedWindow } from '../../../components/EarnTotalEarned/EarnTotalEarnedWindow';
import { EarnTestIDs } from '../../../testIDs';
import { formatEarnEarnings } from '../../../utils/earnEarningsFormat';
import {
  LendingAlerts,
  LendingCardScope,
  LendingHealthLine,
  LendingHistoryButton,
  LendingMarketLoadFailed,
  LendingMarketLoadFailedCard,
} from '../EarnLendingActions';
import { EarnPositionHealthFactorRow } from '../EarnPositionHealthFactorRow';

import { useActivationReveal } from './EarnActivationReveal';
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
import { usePortfolioPhoneDesign } from './portfolioPhoneDesign';
import { usePortfolioPositionEarnings } from './portfolioPositionEarnings';

import type { IEarnHoldingRedeem } from './EarnHoldingSections';
import type { IEarnPositionView } from './earnPositionModel';
import type { IPortfolioPositionEarnings } from './portfolioPositionEarnings';
import type { IEarnPositionTotalEarned } from '../../../hooks/usePortfolioEarnings';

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
    options: { byOrder: boolean; tokenImageUri?: string },
  ) => void | Promise<void>;
  /** reads ahead what that withdrawal opens on */
  onWarmRedeem?: (target: IEarnPositionManageTarget) => void;
};

/** A holding's own figure: the first of its server positions the answer covers */
function positionTotalEarnedOf(
  getPosition: IPortfolioPositionEarnings['getPosition'],
  sources: IEarnPortfolioPosition[],
): IEarnPositionTotalEarned | undefined {
  let found: IEarnPositionTotalEarned | undefined;
  sources.some((source) => {
    found = source.groupId
      ? getPosition({ networkId: source.networkId, groupId: source.groupId })
      : undefined;
    return Boolean(found);
  });
  return found;
}

const keepPress = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();

/**
 * A holding's Total earned (state B; D391, D392): named first, then the
 * figure in the holding's token, which stands still between reads. A press
 * opens its periods, or says why the figure waits while the server indexes
 * the holding (D833); either press stays here, off the line that opens the
 * detail page. A holding that has earned nothing yet reads a plain "+0"
 * with nothing to open, and nothing opens while amounts are hidden.
 */
function PositionTotalEarnedLine({
  totalEarned,
}: {
  totalEarned: IEarnPositionTotalEarned;
}) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const { data, value, syncing } = totalEarned;
  const canOpen =
    !hideValue &&
    hasEarnTotalEarnedHistory({ data, value, ratePerDay: 0 }) &&
    isEarnTotalEarnedDataUsable(data);
  const isPressable = syncing || canOpen;
  const line = (
    <XStack ai="center" gap="$1">
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        numberOfLines={1}
        textDecorationLine={isPressable ? 'underline' : undefined}
        textDecorationStyle={isPressable ? 'dotted' : undefined}
      >
        {intl.formatMessage({ id: ETranslations.earn_referral_total_earned })}
      </SizableText>
      <EarnTotalEarnedValue
        size="$bodySm"
        numberOfLines={1}
        value={value}
        unit={data.unit}
        syncing={syncing}
      />
    </XStack>
  );
  if (!isPressable) {
    return line;
  }
  return (
    // Its press-in stays here too, so the header doesn't dim while it is held
    <Stack onPress={keepPress} onPressIn={keepPress}>
      <EarnTotalEarnedWindow data={data} syncing={syncing}>
        {line}
      </EarnTotalEarnedWindow>
    </Stack>
  );
}

// A server text that says something: not empty, and not its dashes for "no
// figure" ("--", "–", "- -")
function hasEarnFigure(text?: { text?: string }) {
  return /[^\s\-–—]/.test(text?.text ?? '');
}

/**
 * The PnL under the card value (figma 30490-21077): "+$0.84 (+1.69%)", the
 * server's numbers written as every Earn earnings figure is (signed, cents
 * from a cent up, "+$0.0053" under one), green for a gain and red for a
 * Pendle loss. A server that only sends the styled texts (before 6.6.1)
 * still gets them. Once My portfolio has its Total
 * earned answer, a holding the answer covers shows its own figure; one it
 * leaves out drops the server's "Total earned" text, which counts something
 * else (BACKEND §2.2), and Pendle keeps its cost-basis PnL.
 */
export function PositionPnlLine({
  position,
  sources,
}: {
  position: IEarnPortfolioPosition;
  /** the holding's server positions, where its Total earned is looked up */
  sources?: IEarnPortfolioPosition[];
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const earnings = usePortfolioPositionEarnings();
  // A Pendle PT reads its cost-basis PnL: the server leaves fixed rates out
  // of Total earned
  const isPendle = earnUtils.isPendleProvider({
    providerName: position.earn.manage.provider,
  });
  const totalEarned =
    earnings && !isPendle
      ? positionTotalEarnedOf(earnings.getPosition, sources ?? [position])
      : undefined;
  const { pnl, investment } = position.earn;
  if (totalEarned) {
    return <PositionTotalEarnedLine totalEarned={totalEarned} />;
  }
  const pnlDisplay = pnl
    ? formatEarnEarnings(pnl.fiatValue, { currency: currencyInfo.symbol })
    : undefined;
  if (pnl && pnlDisplay) {
    const color =
      isPendle && new BigNumber(pnl.fiatValue).lt(0)
        ? '$textCritical'
        : pnlDisplay.color;
    const percent =
      pnl.percent === undefined
        ? undefined
        : numberFormat(pnl.percent, {
            formatter: 'priceChange',
            formatterOptions: { showPlusMinusSigns: true },
          });
    return (
      <XStack ai="center" gap="$1">
        <SizableText size="$bodySm" color={color} numberOfLines={1}>
          {hideValue ? '****' : pnlDisplay.text}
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
  // The server's stand-in for a figure it does not have ("--") is no figure:
  // two of them read "-- --" under the value (QA 111). A holding with nothing
  // to say there says nothing, as one with no PnL at all
  const netPnlText = hasEarnFigure(netPnl) ? netPnl : undefined;
  const netPnlFiatText = hasEarnFigure(netPnlFiatValue)
    ? netPnlFiatValue
    : undefined;
  if (netPnlText || netPnlFiatText) {
    return (
      <XStack ai="center" gap="$1">
        {netPnlFiatText ? (
          <EarnText
            size="$bodySm"
            text={hideValue ? { text: '****' } : netPnlFiatText}
          />
        ) : null}
        {netPnlText ? (
          <EarnText
            size="$bodySm"
            text={hideValue ? { text: '****' } : netPnlText}
          />
        ) : null}
      </XStack>
    );
  }
  if (totalReward && hasEarnFigure(totalReward.description) && !earnings) {
    // Named first, then the amount: green once something was earned, the
    // text's color for "+0" and a loss (D392, D391)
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
              : '$text'
          }
          // The words alone: a color the server sends would undo the rule above
          text={{
            text: hideValue ? '****' : totalReward.description.text,
          }}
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
    onPress: () => {
      const { manage } = source.earn;
      const deposit = source.assets.find(
        (asset) =>
          asset.category === 'deposit' && asset.symbol === manage.symbol,
      );
      return onRedeem(manage, {
        byOrder,
        tokenImageUri: deposit?.meta?.logoUrl,
      });
    },
    // What the manage page opens on is read ahead; an order-picking
    // withdrawal opens its own list instead
    onWarm:
      onWarmRedeem && !byOrder && !source.earn.redeem?.disabled
        ? () => onWarmRedeem(source.earn.manage)
        : undefined,
  };
}

/**
 * One holding (product 10-14): name, value and a chevron on the header
 * line, which opens the detail page, the PnL under it, an optional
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
  const isPhoneDesign = usePortfolioPhoneDesign();
  const { value, meta, source, action, hasDeposit } = position;
  // A loan's card has no page of its own on web (demo 11-10) nor in the
  // phone design (P152, §5 Q10): its rows act in place
  const canOpen =
    Boolean(action) &&
    Boolean(onManage) &&
    hasPositionDetailPage(source) &&
    (!isLoanPositionCard(position) || (platformEnv.isNative && !isPhoneDesign));
  // The phone design's card whose market could not be read stands alone,
  // its value unknown, its shapes and Retry under its name (P190)
  const isFailedAlone = Boolean(position.isLoadFailed) && isPhoneDesign;
  const openDetail =
    canOpen && action ? () => onManage?.(action.target) : undefined;
  const redeem = useHoldingRedeem(position, onRedeem, onWarmRedeem);
  const reveal = useActivationReveal(position);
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
          </XStack>
          <XStack ai="center" gap="$1" flexShrink={0}>
            {isFailedAlone ? (
              <SizableText size="$bodyLgMedium" color="$textDisabled">
                –
              </SizableText>
            ) : (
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
            )}
            {headerEnd}
          </XStack>
        </XStack>
        {hasDeposit && !isFailedAlone ? (
          // Right-aligned under the value (the padding skips the chevron),
          // on a line of its own: a long "Total earned" takes the room under
          // the name instead of squeezing the name out.
          <XStack jc="flex-end" pr="$6">
            <PositionPnlLine position={source} sources={position.sources} />
          </XStack>
        ) : null}
      </YStack>
      {position.isLoadFailed && !isFailedAlone ? (
        <LendingMarketLoadFailed name={position.name} />
      ) : null}

      {isFailedAlone ? <LendingMarketLoadFailedCard /> : null}
      {!isFailedAlone && lendingMarket ? (
        // A lending market's card read from the market carries what the
        // market's own page did (demo 11-03, 11-10): its figures, its
        // warnings, and its rewards as the last panel
        <LendingCardScope
          market={lendingMarket}
          readOnly={Boolean(position.isLoadFailed || position.isReadOnly)}
        >
          <LendingHealthLine meta={meta} stacked />
          <LendingAlerts />
          <EarnHoldingSections
            position={position}
            redeem={redeem}
            reveal={reveal}
          />
          {/* A snapshot's rewards are claimed once its market reads again */}
          {position.isLoadFailed || position.isReadOnly ? null : (
            <LendingRewardsPanel />
          )}
        </LendingCardScope>
      ) : null}
      {!isFailedAlone && !lendingMarket ? (
        <>
          {meta?.kind === 'healthFactor' ? (
            <EarnPositionHealthFactorRow meta={meta} />
          ) : null}
          <EarnHoldingSections
            position={position}
            redeem={redeem}
            reveal={reveal}
          />
        </>
      ) : null}
    </YStack>
  );
}

export const EarnPositionCard = memo(EarnPositionCardCmp);
