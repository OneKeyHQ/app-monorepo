import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ESwitchSize,
  Icon,
  IconButton,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  ColorTokens,
  IKeyOfIcons,
  INoticeType,
  IXStackProps,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  RESERVE_ACTION_LABEL,
  getReserveActionWindow,
} from '@onekeyhq/kit/src/utils/borrowReserveActions';
import { getBorrowMarketLabel } from '@onekeyhq/kit/src/views/Borrow/borrowMarketDisplayName';
import { BorrowNavigation } from '@onekeyhq/kit/src/views/Borrow/borrowUtils';
import { BorrowBonusTooltip } from '@onekeyhq/kit/src/views/Borrow/components/BorrowBonusTooltip';
import { withNetApyLossColor } from '@onekeyhq/kit/src/views/Borrow/components/borrowOverview.utils';
import { CollateralBadge } from '@onekeyhq/kit/src/views/Borrow/components/BorrowTableList/CollateralBadge';
import { CollateralSwitch } from '@onekeyhq/kit/src/views/Borrow/components/CollateralSwitchCell';
import { useBorrowEModeStatus } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowEModeStatus';
import { useBorrowRewards } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewards';
import { useBorrowRewardsClaimDialog } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewardsClaimDialog';
import {
  EarnText,
  resolveEarnAlertType,
} from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IBorrowEModeStatus,
  IBorrowRewards,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

import { EarnAccountMarketsError } from '../../components/desktopHome/EarnAccountMarketsError';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';

import { EarnPositionHealthFactorRow } from './EarnPositionHealthFactorRow';
import { lendingRewardsOf } from './mobile/earnLendingPositions';
import {
  lendingCollateralOf,
  lendingEModeLabelOf,
} from './mobile/myPortfolio.utils';

import type {
  IEarnLendingMarketRef,
  IEarnLendingReserveRef,
  IEarnLendingRewardRow,
  IEarnLendingRewards,
} from './mobile/earnLendingPositions';
import type {
  IEarnPositionMeta,
  IEarnPositionSectionAsset,
} from './mobile/earnPositionModel';
import type { usePortfolioBorrowRewards } from './mobile/usePortfolioBorrowRewards';
import type { IStakePendingTx } from '../../hooks/useStakingPendingTxs';

/**
 * What My portfolio gives its lending cards' controls (demo 11-03): the
 * account's in-flight Borrow transactions, which lock a collateral switch
 * while its change is out, and the way to read the account's markets again
 */
export type IPortfolioLendingActions = {
  batchRewards?: ReturnType<typeof usePortfolioBorrowRewards>;
  pendingTxs: IStakePendingTx[];
  isPendingHistoryAvailable: (networkId: string) => boolean;
  /** reads the account's markets again, as the market page's refresh does */
  refresh: () => Promise<void>;
  /** counts the Borrow transactions that settled: the cards read their E-Mode again */
  settledCount: number;
  /** a row's window or the E-Mode window opened over the page */
  onOpenWindow: () => void;
};

const PortfolioLendingActionsContext = createContext<
  IPortfolioLendingActions | undefined
>(undefined);

export const PortfolioLendingActionsProvider =
  PortfolioLendingActionsContext.Provider;

const NO_PENDING_TXS: IStakePendingTx[] = [];
const refreshNothing = async () => {};

function usePortfolioLendingActions() {
  return useContext(PortfolioLendingActionsContext);
}

/**
 * A lending card whose market could not be read this time (PORT-06): its rows
 * are the last ones read and stand read-only, so the card names the market
 * that failed and reads the markets again from its own Retry
 */
export function LendingMarketLoadFailed({ name }: { name?: string }) {
  const actions = usePortfolioLendingActions();
  if (!actions) {
    return null;
  }
  return (
    <EarnAccountMarketsError
      details={name}
      onRetry={actions.refresh}
      testID="earn-portfolio-market-retry"
    />
  );
}

/**
 * A lending card whose market could not be read (P190, the desktop's as
 * the phone's): under its name the card says so in one line and reads the
 * markets again from Retry, alone; the other cards stay as they are
 */
export function LendingMarketLoadFailedCard() {
  const actions = usePortfolioLendingActions();
  if (!actions) {
    return null;
  }
  return (
    // The card's header names the market
    <Stack testID="earn-portfolio-market-load-failed">
      <EarnAccountMarketsError
        testID="earn-portfolio-market-retry"
        onRetry={actions.refresh}
      />
    </Stack>
  );
}

type ILendingCard = {
  market: IEarnLendingMarketRef;
  /** the account's E-Mode in the market, as the market page reads it */
  eModeStatus: IBorrowEModeStatus | null;
  /** what the account can claim in the market, as the market page read it */
  borrowRewards: IBorrowRewards | null;
  refreshRewards: () => void;
  /**
   * The card shows a snapshot kept from an earlier read (its market failed
   * to load): its figures stay, its controls don't act on them
   */
  readOnly: boolean;
};

const LendingCardContext = createContext<ILendingCard | undefined>(undefined);

/**
 * One lending card's market: its E-Mode read once for the card's E-Mode line
 * and its collateral switches (Aave enables collateral within the account's
 * E-Mode), and its rewards for the card's Rewards row, both read again
 * after a Borrow transaction settles
 */
export function LendingCardScope({
  market,
  readOnly = false,
  children,
}: {
  market: IEarnLendingMarketRef;
  readOnly?: boolean;
  children: React.ReactNode;
}) {
  const actions = usePortfolioLendingActions();
  const {
    eModeStatus,
    isError,
    refresh: refreshEModeStatus,
  } = useBorrowEModeStatus({
    networkId: market.market.networkId,
    provider: market.market.provider,
    marketAddress: market.market.marketAddress,
    accountId: market.accountId,
  });
  const {
    borrowRewards,
    isError: isRewardsError,
    refresh: runRewardsRefresh,
  } = useBorrowRewards({
    networkId: market.market.networkId,
    provider: market.market.provider,
    marketAddress: market.market.marketAddress,
    accountId: market.accountId,
    accountAddress: market.accountAddress,
    enabled: !actions?.batchRewards && Boolean(market.accountAddress),
  });
  const batchRewards = actions?.batchRewards;
  const refreshRewards = useCallback(() => {
    if (batchRewards) void batchRewards.refresh();
    else void runRewardsRefresh();
  }, [batchRewards, runRewardsRefresh]);
  const settledCount = actions?.settledCount ?? 0;
  const seenSettledCountRef = useRef(settledCount);
  useEffect(() => {
    if (seenSettledCountRef.current === settledCount) {
      return;
    }
    seenSettledCountRef.current = settledCount;
    void refreshEModeStatus();
    if (!batchRewards) refreshRewards();
  }, [batchRewards, refreshEModeStatus, refreshRewards, settledCount]);
  const visibleEModeStatus = isError ? null : eModeStatus;
  const marketRewards = isRewardsError ? null : borrowRewards;
  const batchItem =
    batchRewards && !readOnly ? batchRewards.get(market) : undefined;
  const visibleRewards = batchRewards
    ? (batchItem?.rewards ?? null)
    : marketRewards;
  const value = useMemo(
    () => ({
      market,
      eModeStatus: visibleEModeStatus,
      borrowRewards: visibleRewards,
      refreshRewards,
      readOnly,
    }),
    [market, readOnly, refreshRewards, visibleEModeStatus, visibleRewards],
  );
  return (
    <LendingCardContext.Provider value={value}>
      {children}
    </LendingCardContext.Provider>
  );
}

/**
 * "E-Mode Off ›" or the category on, opening the market's E-Mode window, as
 * the market page's E-Mode bar does. Nothing where the market has no
 * categories (Kamino has none)
 */
function LendingEModeTrigger() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const card = useContext(LendingCardContext);
  const actions = usePortfolioLendingActions();
  const [isHovered, setIsHovered] = useState(false);
  const valueText = lendingEModeLabelOf(
    card?.eModeStatus,
    intl.formatMessage({ id: ETranslations.defi_emode_off }),
  );
  const open = useCallback(() => {
    if (!card) {
      return;
    }
    const { market, accountId, indexedAccountId } = card.market;
    actions?.onOpenWindow();
    BorrowNavigation.pushToBorrowEModeSwitch(navigation, {
      accountId,
      indexedAccountId,
      networkId: market.networkId,
      provider: market.provider,
      marketAddress: market.marketAddress,
    });
  }, [actions, card, navigation]);
  if (!valueText) {
    return null;
  }
  const title = intl.formatMessage({ id: ETranslations.defi_emode_title });
  return (
    <XStack
      testID="earn-portfolio-lending-emode"
      role="button"
      aria-label={`${title} ${valueText}`}
      ai="center"
      gap="$1"
      alignSelf="flex-start"
      cursor="pointer"
      userSelect="none"
      pressStyle={{ opacity: 0.6 }}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      onPress={open}
      {...buildKeyboardPressProps(open, 2)}
    >
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {title}
      </SizableText>
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {valueText}
      </SizableText>
      <Icon
        name="ChevronRightSmallOutline"
        size="$5"
        color={isHovered ? '$icon' : '$iconSubdued'}
      />
    </XStack>
  );
}

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

/**
 * The position's Net APY, the market page's figure: red where its loans
 * cost more than the position earns, the text's color otherwise, as the
 * Loans list and the Loans window write it (11-10)
 */
function LendingNetApy() {
  const intl = useIntl();
  const card = useContext(LendingCardContext);
  const netApyText = card?.market.summary?.netApyText;
  if (!netApyText) {
    return null;
  }
  return (
    <XStack testID="earn-portfolio-lending-net-apy" ai="center" gap="$2">
      <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
        {intl.formatMessage({ id: ETranslations.defi_net_apy })}
      </SizableText>
      <EarnText
        size="$bodyMdMedium"
        color="$text"
        fontVariant={TABULAR_NUMS}
        numberOfLines={1}
        text={withNetApyLossColor({ text: netApyText })}
      />
    </XStack>
  );
}

/** OneKey's bonus on the market while it runs one, as a row of the card's rewards */
export type ILendingPlatformBonus = {
  title: string;
  /** what the account has received so far */
  received: IEarnText;
};

/**
 * The bonus row of a lending card's rewards (PORT-16): named as the market
 * page names it, with what the account has received. Undefined while the
 * market runs no bonus
 */
export function useLendingPlatformBonus(): ILendingPlatformBonus | undefined {
  const intl = useIntl();
  const card = useContext(LendingCardContext);
  const platformBonus = card?.market.summary?.platformBonus;
  if (!platformBonus) {
    return undefined;
  }
  return {
    title:
      platformBonus.data?.title?.text ||
      intl.formatMessage({ id: ETranslations.defi_platform_bonus }),
    received: platformBonus.totalReceived.description,
  };
}

/** The bonus row's action: the market page's own explanation behind its info button */
export function LendingPlatformBonusAction() {
  const card = useContext(LendingCardContext);
  const platformBonus = card?.market.summary?.platformBonus;
  if (!card || !platformBonus) {
    return null;
  }
  const { market, accountId } = card.market;
  return (
    <BorrowBonusTooltip
      data={platformBonus}
      accountId={accountId}
      networkId={market.networkId}
      provider={market.provider}
      marketAddress={market.marketAddress}
    />
  );
}

/**
 * A lending card's figures line, what the market page showed over its
 * tables (demo 11-10): the Health Factor of a loan, the position's Net APY
 * and the market's E-Mode. One line in the wide layout, wrapping when it
 * must; on the phone the Health Factor and the Net APY share a line and
 * E-Mode goes under it. OneKey's bonus is a row of the card's rewards
 */
export function LendingHealthLine({
  meta,
  stacked = false,
}: {
  meta?: IEarnPositionMeta;
  /** the phone: E-Mode on a line of its own */
  stacked?: boolean;
}) {
  const card = useContext(LendingCardContext);
  // As LendingEModeTrigger shows: only a market with categories, and only
  // on a card whose market was read
  const hasEMode =
    !card?.readOnly && Boolean(card?.eModeStatus?.categories?.length);
  const hasNetApy = Boolean(card?.market.summary?.netApyText);
  const healthFactor =
    meta?.kind === 'healthFactor' ? (
      <EarnPositionHealthFactorRow meta={meta} />
    ) : null;
  if (!healthFactor && !hasNetApy && !hasEMode) {
    return null;
  }
  if (stacked) {
    return (
      <YStack gap="$2">
        {healthFactor || hasNetApy ? (
          <XStack ai="center" columnGap="$6" rowGap="$2" flexWrap="wrap">
            {healthFactor}
            <LendingNetApy />
          </XStack>
        ) : null}
        {hasEMode ? <LendingEModeTrigger /> : null}
      </YStack>
    );
  }
  return (
    <XStack ai="center" columnGap="$6" rowGap="$2" flexWrap="wrap">
      {healthFactor}
      <LendingNetApy />
      {hasEMode ? <LendingEModeTrigger /> : null}
    </XStack>
  );
}

const ALERT_TONES: Record<
  INoticeType,
  { icon?: IKeyOfIcons; iconColor: ColorTokens; textColor: ColorTokens }
> = {
  critical: {
    icon: 'ErrorSolid',
    iconColor: '$iconCritical',
    textColor: '$textCritical',
  },
  warning: {
    icon: 'ErrorOutline',
    iconColor: '$iconCaution',
    textColor: '$textCaution',
  },
  info: {
    icon: 'InfoCircleOutline',
    iconColor: '$iconInfo',
    textColor: '$textInfo',
  },
  success: {
    icon: 'CheckRadioOutline',
    iconColor: '$iconSuccess',
    textColor: '$textSuccess',
  },
  default: { iconColor: '$iconSubdued', textColor: '$textSubdued' },
};

/**
 * The market's warnings and its health factor's (liquidation, a frozen
 * reserve), each a line under the card's figures: the Notice's icon and the
 * server's words in the warning's color, as the market page ranks them.
 * Actions belong to the asset rows (PORT-16). Notices with different actions
 * or details can still produce the same visible line on this card.
 */
export function LendingAlerts() {
  const card = useContext(LendingCardContext);
  const alerts = card?.market.summary?.alerts;
  if (!alerts?.length) {
    return null;
  }
  const visibleLines = new Set<string>();
  return (
    <YStack testID="earn-portfolio-lending-alerts" gap="$1">
      {alerts.map((alert) => {
        const text = alert.title?.text ? alert.title : alert.description;
        if (!text?.text) {
          return null;
        }
        const type = resolveEarnAlertType(alert.badge, 'default');
        const key = `${type}-${text.text}`;
        if (visibleLines.has(key)) return null;
        visibleLines.add(key);
        const tone = ALERT_TONES[type];
        return (
          <XStack
            key={key}
            testID="earn-portfolio-lending-alert"
            ai="flex-start"
            gap="$2"
          >
            {tone.icon ? (
              // The text's line height, so the icon centers on its first line
              <Stack h="$5" jc="center" flexShrink={0}>
                <Icon name={tone.icon} size="$4" color={tone.iconColor} />
              </Stack>
            ) : null}
            <EarnText
              size="$bodyMd"
              color={tone.textColor}
              flex={1}
              minWidth={0}
              // The words alone: the line's color is the warning's
              text={{ text: text.text }}
            />
          </XStack>
        );
      })}
    </YStack>
  );
}

function useOpenLendingHistory(market: IEarnLendingMarketRef) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const label = intl.formatMessage({ id: ETranslations.global_history });
  const open = useCallback(() => {
    BorrowNavigation.pushToBorrowHistory(navigation, {
      accountId: market.accountId,
      networkId: market.market.networkId,
      provider: market.market.provider,
      marketAddress: market.market.marketAddress,
      title: label,
    });
  }, [label, market, navigation]);
  return { open, label };
}

/**
 * The market's transactions, the market page's History, where the other
 * cards have the way to their detail page: the same place and size, so the
 * card's value still ends over its table's. Always there: transactions
 * still out show in it, and the history page says when it has none
 */
export function LendingHistoryButton({
  market,
}: {
  market: IEarnLendingMarketRef;
}) {
  const { open, label } = useOpenLendingHistory(market);
  return (
    // The chevron's 20 pt of room: the 16 pt icon in 6 pt of padding makes a
    // 28 pt button, and the margins take it back to the room without moving
    // the icon
    <Stack w="$5" h="$5" ai="center" jc="center">
      <IconButton
        testID="earn-portfolio-lending-history"
        icon="ClockTimeHistoryOutline"
        iconSize="$4"
        variant="tertiary"
        size="small"
        p="$1.5"
        m="$-1"
        title={label}
        aria-label={label}
        onPress={open}
      />
    </Stack>
  );
}

/**
 * A lending card's Rewards: what the account can claim in the market, a
 * line per reward. Each line's Claim opens the market's rewards window,
 * which lists them all and sends the claim; a reward whose claim is out
 * shows Pending instead. Undefined while there is nothing to claim
 */
export function useLendingCardRewards():
  | {
      rewards: IEarnLendingRewards;
      /** the market's network, for the rewards' logos */
      networkId: string;
      isAvailable: boolean;
      isPending: (row: IEarnLendingRewardRow) => boolean;
      open: () => void;
    }
  | undefined {
  const card = useContext(LendingCardContext);
  const actions = usePortfolioLendingActions();
  const refreshMarkets = actions?.refresh;
  const refreshRewards = card?.refreshRewards;
  const handleClaimed = useCallback(async () => {
    refreshRewards?.();
    await refreshMarkets?.();
  }, [refreshMarkets, refreshRewards]);
  const { openRewardsDialog, pendingClaimIds } = useBorrowRewardsClaimDialog({
    market: card?.market.market,
    accountId: card?.market.accountId,
    accountAddress: card?.market.accountAddress,
    borrowRewards: card?.borrowRewards,
    pendingTxs: actions?.pendingTxs ?? NO_PENDING_TXS,
    // The loan card claims every reward of the loan in one list (D490, P165)
    oneClaim: true,
    onClaimed: handleClaimed,
  });
  const rewards = useMemo(
    () => lendingRewardsOf(card?.borrowRewards, Boolean(actions?.batchRewards)),
    [card?.borrowRewards, actions?.batchRewards],
  );
  const networkId = card?.market.market.networkId;
  return useMemo(() => {
    if (!rewards || !networkId) {
      return undefined;
    }
    const pendingIds = new Set(pendingClaimIds);
    return {
      rewards,
      networkId,
      isAvailable: Boolean(
        rewards.viewOnly || actions?.isPendingHistoryAvailable(networkId),
      ),
      isPending: (row: IEarnLendingRewardRow) =>
        Boolean(
          row.isAccruing || (!row.isElsewhere && pendingIds.has(row.claimId)),
        ),
      open: () => {
        if (
          !actions ||
          (!rewards.viewOnly && !actions.isPendingHistoryAvailable(networkId))
        )
          return;
        actions?.onOpenWindow();
        openRewardsDialog();
      },
    };
  }, [actions, networkId, openRewardsDialog, pendingClaimIds, rewards]);
}

type ILendingActionButtonProps = {
  lending: IEarnLendingReserveRef;
  disabled: boolean;
  hitSlop?: { top: number; bottom: number; left: number; right: number };
};

/**
 * One action of a lending row: the market page's own window for the row's
 * account, market and reserve, showing that side alone, as the lending
 * details page opens it. Off where the market page has it off
 */
function LendingActionButton({
  lending,
  action,
  disabled,
  hitSlop,
}: ILendingActionButtonProps & {
  action: 'supply' | 'withdraw' | 'repay';
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const actions = usePortfolioLendingActions();
  const label = intl.formatMessage({ id: RESERVE_ACTION_LABEL[action] });
  const { token, reserveAddress } = lending.reserve;
  const handlePress = useCallback(() => {
    const { market, accountId, indexedAccountId } = lending.market;
    actions?.onOpenWindow();
    BorrowNavigation.pushToBorrowManagePosition(navigation, {
      accountId,
      indexedAccountId,
      networkId: market.networkId,
      provider: market.provider,
      marketAddress: market.marketAddress,
      reserveAddress,
      symbol: token.symbol,
      logoURI: token.logoURI,
      providerDisplayName: getBorrowMarketLabel(market),
      providerLogoURI: market.logoURI,
      ...getReserveActionWindow(action),
    });
  }, [
    action,
    actions,
    lending.market,
    navigation,
    reserveAddress,
    token.logoURI,
    token.symbol,
  ]);
  return (
    <Button
      testID={`earn-portfolio-lending-${action}-${token.symbol}`}
      size="small"
      variant="secondary"
      hitSlop={hitSlop}
      aria-label={`${label} ${token.symbol}`}
      disabled={disabled}
      onPress={handlePress}
    >
      {label}
    </Button>
  );
}

/**
 * A lending row's Withdraw (a supply) or Repay (a loan), and Supply before
 * the Withdraw where the row offers it. Each is on or off by itself: a supply
 * that can't be added to can still be withdrawn. The pair stacks where its
 * labels don't fit side by side
 */
export function LendingRowButton({
  lending,
  disabled,
  hitSlop,
}: ILendingActionButtonProps) {
  const exit = (
    <LendingActionButton
      lending={lending}
      action={lending.side === 'borrowed' ? 'repay' : 'withdraw'}
      disabled={disabled}
      hitSlop={hitSlop}
    />
  );
  if (lending.side !== 'supplied' || !lending.supply) {
    return exit;
  }
  return (
    <XStack jc="flex-end" gap="$2" flexWrap="wrap" maxWidth="100%">
      <LendingActionButton
        lending={lending}
        action="supply"
        disabled={lending.supply.disabled}
      />
      {exit}
    </XStack>
  );
}

/**
 * Whether a lending card's table has a Collateral column: a card read from
 * its market, with a supplied row the market says counts as collateral or
 * not
 */
export function useHasLendingCollateral(assets: IEarnPositionSectionAsset[]) {
  const card = useContext(LendingCardContext);
  return (
    Boolean(card) &&
    !card?.readOnly &&
    assets.some((asset) => Boolean(lendingCollateralOf(asset)))
  );
}

/**
 * A supplied row's collateral switch in the wide table's own column (12-11,
 * QA 112: hung under the name it left the row's middle empty): the control
 * of LendingCollateralLine without its line and its word, which the column's
 * title says
 */
export function LendingCollateralControl({
  asset,
}: {
  asset: IEarnPositionSectionAsset;
}) {
  const intl = useIntl();
  const card = useContext(LendingCardContext);
  const actions = usePortfolioLendingActions();
  const collateral = lendingCollateralOf(asset);
  if (!collateral || card?.readOnly) {
    return null;
  }
  const label = intl.formatMessage({ id: ETranslations.defi_collateral });
  const { reserve, market } = collateral;
  if (collateral.state === 'unavailable') {
    return (
      <Stack
        testID={`earn-portfolio-lending-collateral-${reserve.token.symbol}`}
        {...(platformEnv.isRuntimeBrowser
          ? {
              role: 'img' as const,
              'aria-label': [
                reserve.token.symbol,
                label,
                intl.formatMessage({
                  id: ETranslations.global_not_available,
                }),
              ].join(', '),
            }
          : {})}
      >
        <CollateralBadge canBeCollateral={false} unavailableBg="$bgStrong" />
      </Stack>
    );
  }
  return (
    <Stack testID={`earn-portfolio-lending-collateral-${reserve.token.symbol}`}>
      <CollateralSwitch
        market={market.market}
        accountId={market.accountId}
        accountAddress={market.accountAddress}
        pendingHistoryAvailable={
          Boolean(market.accountAddress) &&
          (actions?.isPendingHistoryAvailable(market.market.networkId) ?? false)
        }
        item={reserve}
        eModeId={card?.eModeStatus?.eModeId}
        pendingTxs={(actions?.pendingTxs ?? NO_PENDING_TXS).filter(
          (tx) => tx.decodedTx.networkId === market.market.networkId,
        )}
        refreshAllBorrowData={actions?.refresh ?? refreshNothing}
        size={ESwitchSize.extraSmall}
      />
    </Stack>
  );
}

/**
 * "Collateral" and the market page's own switch, hung under a supplied row
 * the market says counts as collateral or not (Aave): the same preview,
 * confirm dialog with the health factor before and after, transaction and
 * settlement as there. Where the market never takes the asset as collateral,
 * the market page's mark instead of a switch that can't move
 */
export function LendingCollateralLine({
  asset,
  pl,
}: {
  asset: IEarnPositionSectionAsset;
  /** where the row's text starts, past its token */
  pl?: IXStackProps['pl'];
}) {
  const intl = useIntl();
  const card = useContext(LendingCardContext);
  const actions = usePortfolioLendingActions();
  const collateral = lendingCollateralOf(asset);
  if (!collateral || card?.readOnly) {
    return null;
  }
  const label = intl.formatMessage({ id: ETranslations.defi_collateral });
  const { reserve, market } = collateral;
  return (
    <XStack
      testID={`earn-portfolio-lending-collateral-${reserve.token.symbol}`}
      ai="center"
      gap="$2"
      minHeight={24}
      pl={pl}
    >
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      {collateral.state === 'unavailable' ? (
        <Stack
          {...(platformEnv.isRuntimeBrowser
            ? {
                role: 'img' as const,
                'aria-label': [
                  reserve.token.symbol,
                  label,
                  intl.formatMessage({
                    id: ETranslations.global_not_available,
                  }),
                ].join(', '),
              }
            : {})}
        >
          <CollateralBadge canBeCollateral={false} unavailableBg="$bgStrong" />
        </Stack>
      ) : (
        <CollateralSwitch
          market={market.market}
          accountId={market.accountId}
          accountAddress={market.accountAddress}
          pendingHistoryAvailable={
            Boolean(market.accountAddress) &&
            (actions?.isPendingHistoryAvailable(market.market.networkId) ??
              false)
          }
          item={reserve}
          eModeId={card?.eModeStatus?.eModeId}
          pendingTxs={(actions?.pendingTxs ?? NO_PENDING_TXS).filter(
            (tx) => tx.decodedTx.networkId === market.market.networkId,
          )}
          refreshAllBorrowData={actions?.refresh ?? refreshNothing}
          size={ESwitchSize.extraSmall}
        />
      )}
    </XStack>
  );
}
