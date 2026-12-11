import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IBadgeType, IXStackProps } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { findDirectCancelWithdrawalPosition } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/directCancelWithdrawal';
import { DottedUnderlineText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline';
import { EarnActionIcon } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnActionIcon';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { EarnTooltip } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip';
import { GridItem } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/GridItemV2';
import { HeldCancelWithdrawalNotice } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/HeldCancelWithdrawalNotice';
import { useOpenStakingModalRoute } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/useOpenStakingModalRoute';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type {
  IEarnBonusProgress,
  IEarnTokenInfo,
  IProtocolInfo,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import {
  hasEarnTotalEarnedHistory,
  isEarnTotalEarnedDataUsable,
} from '../../../components/EarnTotalEarned/earnTotalEarned.utils';
import { EarnTotalEarnedValue } from '../../../components/EarnTotalEarned/EarnTotalEarnedValue';
import { EarnTotalEarnedWindow } from '../../../components/EarnTotalEarned/EarnTotalEarnedWindow';
import { PortfolioPendingTxsProvider } from '../../../components/PortfolioTabContent';
import { EarnTestIDs } from '../../../testIDs';
import { formatEarnEarnings } from '../../../utils/earnEarningsFormat';
import { EarnHoldingSections } from '../../EarnPositions/mobile/EarnHoldingSections';

import { CampaignBonusCard } from './CampaignBonusCard';
import { TransactionLink } from './TransactionLink';

import type { IEarnPositionTotalEarned } from '../../../hooks/usePortfolioEarnings';
import type { IEarnHoldingRedeem } from '../../EarnPositions/mobile/EarnHoldingSections';
import type { IEarnPositionView } from '../../EarnPositions/mobile/earnPositionModel';

type IMobilePortfolio = NonNullable<IStakeEarnDetail['mobilePortfolio']>;
type IPortfolioGroup = IMobilePortfolio['groups'][number];
type IPortfolioRow = IPortfolioGroup['items'][number];

// The server speaks the full EBadgeColor set; 'danger' is the one value the
// Badge component does not have a variant for.
function toBadgeType(badgeType: string): IBadgeType {
  return badgeType === 'danger' ? 'critical' : (badgeType as IBadgeType);
}

function PortfolioRow({
  item,
  networkId,
  protocolInfo,
  tokenInfo,
  onPress,
  onRedeem,
  redeemLabel,
  onActionSuccess,
}: {
  item: IPortfolioRow;
  networkId: string;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  onPress?: () => void;
  onRedeem?: () => void;
  // The footer's name for it, the form's verb
  redeemLabel?: string;
  onActionSuccess?: () => void;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const heldCancelPosition = findDirectCancelWithdrawalPosition({
    buttons: item.buttons,
    protocolInfo,
    tokenInfo,
  });
  const row = (
    <XStack
      minHeight={40}
      ai="center"
      jc="space-between"
      gap="$3"
      {...(onPress
        ? {
            onPress,
            cursor: platformEnv.isNativeAndroid ? undefined : 'pointer',
          }
        : {})}
    >
      <XStack ai="center" gap="$2.5" flex={1} minWidth={0}>
        <Token
          size="sm"
          tokenImageUri={item.token.info.logoURI}
          symbol={item.token.info.symbol}
        />
        <YStack flex={1} minWidth={0} gap="$0.5">
          <EarnText text={item.title} size="$bodyLgMedium" numberOfLines={1} />
          {item.txHash ? (
            <TransactionLink networkId={networkId} txHash={item.txHash} />
          ) : (
            <XStack ai="center" gap="$1.5" flexWrap="wrap">
              <EarnText
                text={item.description}
                size="$bodySm"
                color={item.description?.color || '$textSubdued'}
                numberOfLines={1}
              />
              {/* The row shows the token amount; the design puts its fiat
                  value beside the status (OK-62408). Both server paths emit
                  fiatValue, so an empty string is the only case to skip. */}
              {item.fiatValue ? (
                <NumberSizeableText
                  size="$bodySm"
                  color="$textSubdued"
                  formatter="value"
                  formatterOptions={{ currency: currencyInfo.symbol }}
                  numberOfLines={1}
                >
                  {item.fiatValue}
                </NumberSizeableText>
              ) : null}
              {/* A withdrawal-requested row carries the countdown per order,
                  the same tooltip the positions page opens from its info
                  icon; the row used to drop it (OK-63230). */}
              {item.tooltip ? <EarnTooltip tooltip={item.tooltip} /> : null}
            </XStack>
          )}
        </YStack>
      </XStack>
      <XStack ai="center" gap="$2" flexShrink={0}>
        {item.buttons?.map((button, index) => (
          <EarnActionIcon
            key={index}
            title={item.title.text}
            actionIcon={button}
            protocolInfo={protocolInfo}
            tokenInfo={tokenInfo}
            token={item.token.info}
            onActionSuccess={onActionSuccess}
          />
        ))}
        {/* Rewards the user cannot act on state their stage here instead of
            under a section heading of their own (figma 29180-111458). */}
        {item.badge ? (
          <Badge badgeType={toBadgeType(item.badge.badgeType)}>
            <Badge.Text>{item.badge.text.text}</Badge.Text>
          </Badge>
        ) : null}
        {/* Rewards carry a Claim button, so the principal gets the matching
            action rather than leaving the footer as the only way to redeem. */}
        {onRedeem ? (
          <Button
            testID={EarnTestIDs.portfolioRedeemButton}
            size="small"
            variant="secondary"
            onPress={onRedeem}
          >
            {redeemLabel ??
              intl.formatMessage({ id: ETranslations.earn_redeem })}
          </Button>
        ) : null}
      </XStack>
    </XStack>
  );
  if (!heldCancelPosition) {
    return row;
  }
  return (
    <YStack gap="$2">
      {row}
      <HeldCancelWithdrawalNotice
        position={heldCancelPosition}
        onRecheck={onActionSuccess}
      />
    </YStack>
  );
}

// The 24h estimate as every Earn page writes it (PORT-03): always signed,
// two significant digits below a cent, green for a gain alone. A hidden
// value keeps the plain color, which would otherwise give the sign away
function HoldingEarnings24h({ value }: { value?: string }) {
  const currencyInfo = useCurrency();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const display = formatEarnEarnings(value || '0', {
    currency: currencyInfo.symbol,
  });
  return (
    <SizableText
      testID="earn-holding-earnings-24h"
      size="$bodyLgMedium"
      color={hideValue ? '$text' : (display?.color ?? '$text')}
      numberOfLines={1}
    >
      {hideValue ? '****' : (display?.text ?? '-')}
    </SizableText>
  );
}

/**
 * The holding's Total earned once the server counts it (state B, P207 and
 * D's Investment cell): named first, then the figure in the holding's token.
 * A press opens its periods (P208), or says why the figure waits while the
 * server indexes the holding (D833); a holding that has earned nothing yet
 * reads a plain "+0" with nothing to open, and nothing opens while amounts
 * are hidden
 */
function HoldingTotalEarnedCell({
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
  const label = intl.formatMessage({
    id: ETranslations.earn_referral_total_earned,
  });
  const cell = (
    <>
      <XStack mb="$2">
        {isPressable ? (
          <DottedUnderlineText size="$bodyMd" color="$textSubdued">
            {label}
          </DottedUnderlineText>
        ) : (
          <SizableText size="$bodyMd" color="$textSubdued">
            {label}
          </SizableText>
        )}
      </XStack>
      <EarnTotalEarnedValue
        testID="earn-holding-total-earned"
        value={value}
        unit={data.unit}
        syncing={syncing}
        size="$bodyLgMedium"
        numberOfLines={1}
      />
    </>
  );
  // GridItem's cell, with the label in what the press opens
  return (
    <YStack p="$3" flexBasis="50%" $gtMd={{ flexBasis: '33.33%' }}>
      {isPressable ? (
        <EarnTotalEarnedWindow data={data} syncing={syncing}>
          {cell}
        </EarnTotalEarnedWindow>
      ) : (
        cell
      )}
    </YStack>
  );
}

/**
 * My investment's figures, over the holding's card (product 10-14): the
 * balance and what it earned first (Total earned once the server counts it,
 * else the 24h estimate, never both), then Spark's Effective APY, which the
 * positions carry on the effective deposit. The APY cell that repeated the
 * headline is gone. The wide detail page shows the same figures, in its own
 * grid's spacing
 */
export function HoldingInvestmentGrid({
  holding,
  totalEarned,
  ...gridProps
}: {
  holding: IEarnPositionView;
  totalEarned?: IEarnPositionTotalEarned;
} & IXStackProps) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const apy = holding.effectiveDeposit?.apy;
  return (
    <XStack flexWrap="wrap" {...gridProps}>
      <GridItem
        title={{
          // What the holding is worth; "Balance" is the wallet's (demo 10-29)
          text: intl.formatMessage({ id: ETranslations.global_value }),
        }}
        descriptionComponent={
          // As the card prints it: a holding no price is known for reads
          // "price unavailable", never a zero that says it is empty.
          <ProtocolValueCell
            value={holding.value.value}
            currencySymbol={currencyInfo.symbol}
            priceUnavailableLabel={intl.formatMessage({
              id: ETranslations.wallet_price_unavailable,
            })}
            partialPriceUnavailableLabel={intl.formatMessage({
              id: ETranslations.wallet_partial_price_unavailable,
            })}
            isUnavailable={!holding.value.hasAvailableValue}
            showPriceUnavailableTooltip={
              holding.value.hasAvailableValue &&
              holding.value.hasUnavailableValue
            }
            size="$bodyLgMedium"
            justifyContent="flex-start"
            numberOfLines={1}
          />
        }
      />
      {totalEarned ? (
        <HoldingTotalEarnedCell totalEarned={totalEarned} />
      ) : (
        <GridItem
          title={{
            text: intl.formatMessage({ id: ETranslations.earn_24h_earnings }),
          }}
          descriptionComponent={
            <HoldingEarnings24h
              value={holding.source.earn.investment.earnings24hFiatValue}
            />
          }
        />
      )}
      {apy ? (
        <GridItem
          title={apy.title}
          description={apy.description}
          tooltip={apy.tooltip}
          tooltipTrigger="title"
        />
      ) : null}
    </XStack>
  );
}

function HoldingInvestment({
  holding,
  totalEarned,
}: {
  holding: IEarnPositionView;
  totalEarned?: IEarnPositionTotalEarned;
}) {
  const intl = useIntl();
  return (
    <YStack gap="$2">
      <SizableText size="$headingMd" color="$text">
        {intl.formatMessage({
          id: ETranslations.wallet_defi_position_module_investment,
        })}
      </SizableText>
      <HoldingInvestmentGrid
        holding={holding}
        totalEarned={totalEarned}
        m="$-3"
      />
    </YStack>
  );
}

export function PortfolioTab({
  portfolio,
  bonusProgress,
  networkId,
  symbol,
  provider,
  vault,
  protocolInfo,
  tokenInfo,
  onActionSuccess,
  onRedeem,
  canRedeem,
  holding,
  holdingRedeem,
  holdingTotalEarned,
}: {
  portfolio?: IMobilePortfolio;
  bonusProgress?: IEarnBonusProgress;
  networkId: string;
  symbol: string;
  provider: string;
  vault?: string;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  // Claiming and redeeming both change the balances this tab renders, and both
  // hand off to a modal; this is how they report back.
  onActionSuccess?: () => void;
  // The page owns the Redeem destination (ManagePosition, or the position
  // picker for per-position providers) so the row and the footer cannot drift.
  onRedeem?: () => void;
  // Whether the active row offers Redeem; the page decides, since a provider
  // that hides its wide-layout actions (Native) sends no redeem capability.
  canRedeem?: boolean;
  // The holding as the My portfolio card shows it (product 10-14). When
  // known, Balance and Rewards are that card's panels instead of the
  // server's groups, so the two pages cannot disagree.
  holding?: IEarnPositionView;
  // The deposit row's Redeem: the page footer's, with its label and state
  // (product 10-15), so a provider that redeems per position gets its picker.
  holdingRedeem?: IEarnHoldingRedeem;
  // The holding's Total earned once the server counts it; none keeps the 24h
  // estimate
  holdingTotalEarned?: IEarnPositionTotalEarned;
}) {
  const intl = useIntl();
  const openStakingRoute = useOpenStakingModalRoute();
  const accountId = protocolInfo?.earnAccount?.accountId;

  // Only the distributed rows carry a history entry worth opening; the other
  // rows describe live state that this page already shows in full.
  //
  // Through StakingModal: on the Earn tab stack a plain push resolves to
  // nothing and the tap dies silently; in the Earn panel's sheet the page
  // already sits on that modal's stack and the list is pushed there (P490).
  //
  // HistoryList, not PortfolioDetails: the latter renders IBabylonPortfolioItem
  // and is entered under an isBTCNetwork guard, so every other provider would
  // land on an empty Babylon list. HistoryList is scoped by vault and works for
  // any protocol; the row's own TransactionLink still opens the exact payout.
  const openPayoutHistory = useCallback(() => {
    if (!accountId) {
      return;
    }
    openStakingRoute({
      screen: EModalStakingRoutes.HistoryList,
      params: {
        accountId,
        networkId,
        symbol,
        provider,
        protocolVault: vault,
      },
    });
  }, [openStakingRoute, accountId, networkId, symbol, provider, vault]);

  const pendingTxsValue = useMemo(
    () => ({
      onRefresh: async () => {
        onActionSuccess?.();
      },
    }),
    [onActionSuccess],
  );

  return (
    <YStack gap="$6">
      {holding ? (
        <HoldingInvestment holding={holding} totalEarned={holdingTotalEarned} />
      ) : null}
      {!holding && portfolio?.summary?.items?.length ? (
        <YStack gap="$2">
          <SizableText size="$headingMd" color="$text">
            {intl.formatMessage({
              id: ETranslations.wallet_defi_position_module_investment,
            })}
          </SizableText>
          {/* GridItem is already two-per-row on phone; the server sends the
              cells the design shows (24h earnings then APY, or Spark's
              effective deposits, effective APY and 24h earnings). The server
              strips the tooltips of the wide-layout cells it reuses, so a
              tooltip here is one made for the phone and opens from the title,
              marked with the dotted rule. The popup trigger a cell carries is
              still not forwarded: the APY breakdown opens from the headline
              above (OK-62393, OK-62391). */}
          <XStack flexWrap="wrap" m="$-3">
            {portfolio.summary.items.map((cell, index) => (
              <GridItem
                key={cell.title?.text || `summary-${index}`}
                title={cell.title}
                description={cell.description}
                tooltip={cell.tooltip}
                tooltipTrigger="title"
                type={cell.type}
              />
            ))}
          </XStack>
        </YStack>
      ) : null}

      {bonusProgress ? (
        <CampaignBonusCard
          key={[
            networkId,
            provider,
            symbol,
            vault,
            accountId,
            protocolInfo?.earnAccount?.accountAddress,
          ].join('|')}
          progress={bonusProgress}
          networkId={networkId}
        />
      ) : null}

      {holding ? (
        <PortfolioPendingTxsProvider value={pendingTxsValue}>
          <EarnHoldingSections position={holding} redeem={holdingRedeem} />
        </PortfolioPendingTxsProvider>
      ) : (
        portfolio?.groups.map((group) => (
          <YStack
            key={group.key}
            gap="$3"
            bg="$bgSubdued"
            borderRadius="$3"
            p="$4"
          >
            <EarnText text={group.title} size="$bodyMd" color="$textSubdued" />
            {group.items.map((item, index) => (
              <PortfolioRow
                key={`${group.key}-${index}`}
                item={item}
                networkId={networkId}
                protocolInfo={protocolInfo}
                tokenInfo={tokenInfo}
                onPress={
                  item.status === 'distributed' && accountId
                    ? openPayoutHistory
                    : undefined
                }
                onRedeem={
                  item.redeemable &&
                  (canRedeem ?? portfolio.capabilities.redeem)
                    ? onRedeem
                    : undefined
                }
                redeemLabel={holdingRedeem?.label}
                onActionSuccess={onActionSuccess}
              />
            ))}
          </YStack>
        ))
      )}
    </YStack>
  );
}
