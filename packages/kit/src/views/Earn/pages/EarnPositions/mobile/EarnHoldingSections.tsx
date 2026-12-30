import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { isProtocolAssetValueUnavailable } from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  DOTTED_UNDERLINE_PROPS,
  DottedUnderlineText,
} from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { EarnTooltip } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPositionEffectiveDeposit } from '@onekeyhq/shared/types/earn/portfolioPositions';

import {
  WrappedActionButton,
  getRewardButtonText,
} from '../../../components/PortfolioTabContent';
import { EarnTestIDs } from '../../../testIDs';
import {
  LendingCollateralLine,
  LendingPlatformBonusAction,
  LendingRowButton,
  useLendingCardRewards,
  useLendingPlatformBonus,
} from '../EarnLendingActions';

import {
  ActivationDateText,
  ActivationRevealSlot,
  ActivationRevealTitle,
  EstimatedDateText,
} from './EarnActivationReveal';
import { isCheckRow } from './earnPositionModel';
import { holdingRowActionOf } from './myPortfolio.utils';

import type { IEarnActivationReveal } from './EarnActivationReveal';
import type { IEarnLendingRewardRow } from './earnLendingPositions';
import type {
  IEarnPositionSectionAsset,
  IEarnPositionSectionView,
  IEarnPositionView,
} from './earnPositionModel';
import type { IEarnHoldingRowAction } from './myPortfolio.utils';

/**
 * The deposit row's Redeem: the page decides where it goes and when it is
 * off. A press that first reads what its page needs returns the read, and
 * the button waits on it.
 */
export type IEarnHoldingRedeem = {
  label: string;
  disabled?: boolean;
  onPress: () => void | Promise<void>;
  /** reads ahead what the withdrawal opens on */
  onWarm?: () => void;
};

// The small button is 30 pt tall; the slop brings its tap area to 44 pt,
// and out to the panel's edge on the right.
const ROW_ACTION_HIT_SLOP = { top: 7, bottom: 7, left: 8, right: 12 };
// Where a row's text starts: past the token logo ($8) and its gap ($2). A
// line that hangs under a row (the server's note, effective deposits)
// starts here.
const ROW_TEXT_INSET = '$10';

/**
 * When a requested withdrawal frees up, while that is still ahead: the day
 * its row shows (G1.9); none once it has passed
 */
export function upcomingUnlockAt(
  unlockAt: number | undefined,
): number | undefined {
  return unlockAt && unlockAt > Date.now() ? unlockAt : undefined;
}

/**
 * A reward the user cannot claim yet: the detail page's badge, with the
 * row's name, which opens the reason when the server gave one. One that
 * opens a reason says so with the app's dotted rule under its word, as every
 * figure with an explanation behind it does (QA 093: nothing told the two
 * apart). The badge is 20 pt tall; padding that the negative margins take
 * back makes its tap area 44 pt without moving it.
 */
export function PendingBadge({ asset }: { asset: IEarnPositionSectionAsset }) {
  const intl = useIntl();
  const badge = (
    <Badge badgeType="info" badgeSize="sm">
      <Badge.Text
        {...(asset.tooltip
          ? { ...DOTTED_UNDERLINE_PROPS, textDecorationColor: '$textInfo' }
          : undefined)}
      >
        {intl.formatMessage({ id: ETranslations.global_pending })}
      </Badge.Text>
    </Badge>
  );
  if (!asset.tooltip) {
    return badge;
  }
  return (
    <EarnTooltip
      title={asset.symbol}
      tooltip={asset.tooltip}
      renderTrigger={
        <Stack py="$3" my="$-3" px="$2" mx="$-2">
          {badge}
        </Stack>
      }
    />
  );
}

export type IRowButton = Extract<
  IEarnHoldingRowAction,
  { kind: 'redeem' | 'button' | 'lending' }
>;

/** The row's button, if its action is one (a Pending badge isn't) */
export function rowButtonOf(
  action: IEarnHoldingRowAction | undefined,
): IRowButton | undefined {
  return action?.kind === 'redeem' ||
    action?.kind === 'button' ||
    action?.kind === 'lending'
    ? action
    : undefined;
}

/**
 * A row's Redeem, Claim, Check or Cancel, or a lending row's Withdraw (with
 * Supply beside it in the desktop app) or Repay: the app's small secondary
 * button, the same for every action. Several rows of a panel can read
 * "Claim", so a screen reader hears the token as well.
 */
export function RowAction({
  action,
  symbol,
  redeem,
}: {
  action: IRowButton;
  symbol: string;
  redeem?: IEarnHoldingRedeem;
}) {
  // A Redeem that reads the detail before it opens (the order picker's)
  // shows the button busy until then, and never past this row's life.
  const [isOpening, setIsOpening] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );
  const handleRedeem = useCallback(() => {
    const opening = redeem?.onPress();
    if (!(opening instanceof Promise)) {
      return;
    }
    setIsOpening(true);
    void opening.finally(() => {
      if (mountedRef.current) {
        setIsOpening(false);
      }
    });
  }, [redeem]);
  if (action.kind === 'lending') {
    return (
      <LendingRowButton
        lending={action.lending}
        disabled={action.disabled}
        hitSlop={ROW_ACTION_HIT_SLOP}
      />
    );
  }
  if (action.kind === 'redeem') {
    if (!redeem) {
      return null;
    }
    return (
      <Button
        testID={EarnTestIDs.portfolioRedeemButton}
        size="small"
        variant="secondary"
        hitSlop={ROW_ACTION_HIT_SLOP}
        aria-label={`${redeem.label} ${symbol}`}
        disabled={redeem.disabled}
        loading={isOpening}
        onPress={handleRedeem}
        // Pointed at or focused, what the withdrawal opens on is read
        // ahead, so it opens with its figures in place
        onHoverIn={() => redeem.onWarm?.()}
        onFocus={() => redeem.onWarm?.()}
      >
        {redeem.label}
      </Button>
    );
  }
  const { claim } = action;
  const label = getRewardButtonText(claim.reward.button)?.text;
  return (
    <WrappedActionButton
      asset={claim.asset}
      reward={claim.reward}
      rewardSymbol={claim.rewardSymbol}
      // A button in the wide layout too: every row action reads the same
      isAlwaysButton
      buttonProps={{
        hitSlop: ROW_ACTION_HIT_SLOP,
        'aria-label': label ? `${label} ${symbol}` : undefined,
      }}
    />
  );
}

/**
 * The part of the deposit that came through OneKey (Spark): the label, the
 * way to its explanation padded to a finger's height, and the amount, which
 * hides with the balances. The phone hangs it under the deposit row; the
 * wide layout's table puts it under the deposit's balance.
 */
export function EffectiveDepositText({
  effectiveDeposit,
}: {
  effectiveDeposit: IEarnPositionEffectiveDeposit;
}) {
  const { label, tooltip } = effectiveDeposit;
  return (
    <>
      {tooltip ? (
        <EarnTooltip
          title={label.text}
          tooltip={tooltip}
          renderTrigger={
            <Stack py="$3" my="$-3">
              <DottedUnderlineText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
              >
                {label.text}
              </DottedUnderlineText>
            </Stack>
          }
        />
      ) : (
        <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
          {label.text}
        </SizableText>
      )}
      <NumberSizeableTextWrapper
        hideValue
        size="$bodySmMedium"
        formatter="balance"
        formatterOptions={{ tokenSymbol: effectiveDeposit.symbol }}
        numberOfLines={1}
      >
        {effectiveDeposit.amount}
      </NumberSizeableTextWrapper>
    </>
  );
}

/**
 * The effective deposit hung under the deposit row, flush with its text the
 * way the server's note is (the margin takes back the row's padding and the
 * panel's gap; the padding below gives a row's back).
 */
function EffectiveDepositRow({
  effectiveDeposit,
}: {
  effectiveDeposit: IEarnPositionEffectiveDeposit;
}) {
  return (
    <XStack
      pl={ROW_TEXT_INSET}
      mt="$-2"
      pb="$1"
      ai="center"
      columnGap="$2"
      flexWrap="wrap"
    >
      <EffectiveDepositText effectiveDeposit={effectiveDeposit} />
    </XStack>
  );
}

/**
 * One asset of a panel (product 10-14): the token's amount and name over
 * its value on the left, and the row's one button, or its Pending badge,
 * alone on the right. With every number on the left, a button never pushes
 * a number aside. The logo and the button center on the amount and value;
 * the server's note, or a lending supply's collateral switch, hang under
 * them, so a taller row keeps that alignment, and the same padding on every
 * row keeps rows apart however many lines they have. Lista's reward is
 * unknown until Check reveals it, so that row shows the name alone. A stake
 * still activating has the day it starts earning where its Withdraw goes
 * once it does, and a requested withdrawal the day it frees up in the same
 * place, beside its Cancel where it has one (D392, G1.9).
 */
function PositionRow({
  asset,
  action,
  networkId,
  redeem,
  reveal,
}: {
  asset: IEarnPositionSectionAsset;
  action: IEarnHoldingRowAction | undefined;
  networkId: string;
  redeem?: IEarnHoldingRedeem;
  /** the stake that was activating now earns: its day gives way to Withdraw */
  reveal?: IEarnActivationReveal;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const isCheck = isCheckRow(asset);
  const unlockAt = upcomingUnlockAt(asset.unlockAt);
  const button = rowButtonOf(action);
  const buttonNode = button ? (
    <RowAction action={button} symbol={asset.symbol} redeem={redeem} />
  ) : null;
  // Once played, the change keeps the slot around the Withdraw it brought
  // in, so the button is not mounted again
  const slotReveal =
    reveal?.step === 'done' && !buttonNode ? undefined : reveal;
  return (
    <YStack py="$1">
      <XStack ai="center" gap="$3" minHeight={36}>
        <XStack ai="center" gap="$2" flex={1} minWidth={0}>
          <Token
            size="md"
            tokenImageUri={asset.meta?.logoUrl}
            showNetworkIcon
            networkId={networkId}
          />
          <YStack flexShrink={1} minWidth={0}>
            {isCheck ? (
              <SizableText size="$bodyMdMedium" numberOfLines={1}>
                {asset.symbol}
              </SizableText>
            ) : (
              <>
                <NumberSizeableTextWrapper
                  hideValue
                  size="$bodyMdMedium"
                  formatter="balance"
                  formatterOptions={{ tokenSymbol: asset.symbol }}
                  numberOfLines={1}
                >
                  {asset.amount}
                </NumberSizeableTextWrapper>
                <ProtocolValueCell
                  value={asset.value}
                  currencySymbol={currencyInfo.symbol}
                  priceUnavailableLabel={intl.formatMessage({
                    id: ETranslations.wallet_price_unavailable,
                  })}
                  isUnavailable={isProtocolAssetValueUnavailable(asset)}
                  size="$bodySm"
                  color="$textSubdued"
                  justifyContent="flex-start"
                  numberOfLines={1}
                />
              </>
            )}
          </YStack>
        </XStack>
        {unlockAt ? <EstimatedDateText at={unlockAt} /> : null}
        {slotReveal ? (
          <ActivationRevealSlot reveal={slotReveal}>
            {buttonNode}
          </ActivationRevealSlot>
        ) : (
          buttonNode
        )}
        {action?.kind === 'pending' ? <PendingBadge asset={asset} /> : null}
        {asset.activatesAt ? (
          <ActivationDateText activatesAt={asset.activatesAt} />
        ) : null}
      </XStack>
      {/* The server's line for the row: why Claim is back, or what the row
          is waiting for (OK-61790). */}
      {asset.note?.text ? (
        <Stack pl={ROW_TEXT_INSET}>
          <SizableText size="$bodySm" color="$textSubdued">
            {asset.note.text}
          </SizableText>
        </Stack>
      ) : null}
      <LendingCollateralLine asset={asset} pl={ROW_TEXT_INSET} />
    </YStack>
  );
}

/**
 * One panel of a holding: its title on top, the token rows under it, each
 * with its own status and action, and the effective deposit hung under the
 * deposit rows (Spark).
 */
function HoldingSection({
  section,
  position,
  redeem,
  reveal,
}: {
  section: IEarnPositionSectionView;
  position: IEarnPositionView;
  redeem?: IEarnHoldingRedeem;
  /** Deposited, the moment the stake that was activating earns (D393) */
  reveal?: IEarnActivationReveal;
}) {
  const { effectiveDeposit, source } = position;
  return (
    <YStack gap="$1" px="$3" py="$2" borderRadius="$3" bg="$bgSubdued">
      {reveal ? (
        <ActivationRevealTitle
          reveal={reveal}
          size="$bodySmMedium"
          color="$textSubdued"
          py="$1"
        >
          {section.title}
        </ActivationRevealTitle>
      ) : (
        <SizableText size="$bodySmMedium" color="$textSubdued" py="$1">
          {section.title}
        </SizableText>
      )}
      {section.assets.map((asset, index) => (
        <PositionRow
          key={`${section.key}-${asset.symbol}-${index}`}
          asset={asset}
          action={holdingRowActionOf({
            kind: section.kind,
            asset,
            redeemable: Boolean(redeem),
          })}
          networkId={source.networkId}
          redeem={redeem}
          reveal={index === 0 ? reveal : undefined}
        />
      ))}
      {effectiveDeposit &&
      (section.kind === 'deposited' || section.kind === 'supplied') ? (
        <EffectiveDepositRow effectiveDeposit={effectiveDeposit} />
      ) : null}
    </YStack>
  );
}

/**
 * A lending reward's Claim, the rows' small secondary button, opening the
 * market's rewards window; the rows' Pending badge while its claim is out
 */
export function LendingRewardAction({
  row,
  rewards,
}: {
  row: IEarnLendingRewardRow;
  rewards: NonNullable<ReturnType<typeof useLendingCardRewards>>;
}) {
  const intl = useIntl();
  if (rewards.isPending(row)) {
    return (
      <Badge badgeType="info" badgeSize="sm">
        <Badge.Text>
          {intl.formatMessage({ id: ETranslations.global_pending })}
        </Badge.Text>
      </Badge>
    );
  }
  const label = rewards.rewards.viewOnly
    ? intl.formatMessage({ id: ETranslations.global_view })
    : rewards.rewards.buttonText ||
      intl.formatMessage({ id: ETranslations.earn_claim });
  return (
    <Button
      testID="earn-portfolio-lending-claim"
      size="small"
      variant="secondary"
      disabled={!rewards.isAvailable}
      hitSlop={ROW_ACTION_HIT_SLOP}
      aria-label={`${label} ${row.symbol}`}
      onPress={rewards.open}
    >
      {label}
    </Button>
  );
}

/**
 * A lending market's rewards as the phone card's last panel (demo 11-10):
 * a line per reward as the panels above have theirs, its amount over what
 * it is worth and Claim at its end, then OneKey's bonus with its
 * explanation (PORT-16). Amounts hide with the balances. Nothing while
 * there is nothing to claim and no bonus
 */
export function LendingRewardsPanel() {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const rewards = useLendingCardRewards();
  const bonus = useLendingPlatformBonus();
  if (!rewards && !bonus) {
    return null;
  }
  return (
    <YStack
      testID="earn-portfolio-lending-rewards"
      gap="$1"
      px="$3"
      py="$2"
      borderRadius="$3"
      bg="$bgSubdued"
    >
      <SizableText size="$bodySmMedium" color="$textSubdued" py="$1">
        {rewards?.rewards.title ||
          intl.formatMessage({ id: ETranslations.earn_rewards })}
      </SizableText>
      {rewards?.rewards.rows.map((row) => (
        <XStack key={row.key} ai="center" gap="$3" minHeight={36} my="$1">
          <XStack ai="center" gap="$2" flex={1} minWidth={0}>
            <Token
              size="md"
              tokenImageUri={row.logoURI}
              showNetworkIcon
              networkId={rewards.networkId}
            />
            <YStack flexShrink={1} minWidth={0}>
              <EarnText
                size="$bodyMdMedium"
                color="$text"
                numberOfLines={1}
                text={hideValue ? { text: '****' } : row.amount}
              />
              {row.value ? (
                <EarnText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                  text={hideValue ? { text: '****' } : row.value}
                />
              ) : null}
            </YStack>
          </XStack>
          <LendingRewardAction row={row} rewards={rewards} />
        </XStack>
      ))}
      {bonus ? (
        <XStack
          testID="earn-portfolio-lending-bonus"
          ai="center"
          gap="$3"
          minHeight={36}
          my="$1"
        >
          <XStack ai="center" gap="$2" flex={1} minWidth={0}>
            <Stack
              w="$8"
              h="$8"
              ai="center"
              jc="center"
              borderRadius="$full"
              bg="$bgStrong"
            >
              <Icon name="GiftOutline" size="$5" color="$iconSubdued" />
            </Stack>
            <YStack flexShrink={1} minWidth={0}>
              <SizableText size="$bodyMdMedium" numberOfLines={1}>
                {bonus.title}
              </SizableText>
              <EarnText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
                text={hideValue ? { text: '****' } : bonus.received}
              />
            </YStack>
          </XStack>
          <LendingPlatformBonusAction />
        </XStack>
      ) : null}
    </YStack>
  );
}

/**
 * A holding's panels, shared by the My portfolio card and the detail
 * page's Portfolio tab (product 10-14: the two must be the same): Deposited
 * or Supplied with the effective deposit under it, Pending activation (a
 * stake not earning yet, D392), Borrowed, Rewards,
 * Pending withdrawal and Claimable, each row with what can be done with it
 * right there (product 10-15: every row the user can act on carries its
 * action). The card hands in its Redeem (`redeem`), the detail page its
 * footer's, so the row opens the position picker where the provider redeems
 * per position. Claims, Check and Cancel
 * run through the buttons the server sent, and refresh through the
 * PortfolioPendingTxsProvider the page wraps this in. The card also hands in
 * the change it plays when its stake starts earning (D393); the detail page
 * shows the new state as it loads (D396).
 */
export function EarnHoldingSections({
  position,
  redeem,
  reveal,
}: {
  position: IEarnPositionView;
  redeem?: IEarnHoldingRedeem;
  reveal?: IEarnActivationReveal;
}) {
  return (
    <YStack gap="$3">
      {position.sections.map((section) => (
        <HoldingSection
          key={section.key}
          section={section}
          position={position}
          redeem={redeem}
          reveal={section.kind === 'deposited' ? reveal : undefined}
        />
      ))}
    </YStack>
  );
}
