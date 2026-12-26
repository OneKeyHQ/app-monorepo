import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ColorTokens } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { buildKeyboardPressProps } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable';
import {
  hasEarnTotalEarnedHistory,
  isEarnTotalEarnedDataUsable,
} from '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/earnTotalEarned.utils';
import { EarnTotalEarnedValue } from '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/EarnTotalEarnedValue';
import { EarnTotalEarnedWindow } from '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/EarnTotalEarnedWindow';
import type { IEarnPositionTotalEarned } from '@onekeyhq/kit/src/views/Earn/hooks/usePortfolioEarnings';
import {
  PROTOCOL_TABLE_COLUMN_GAP,
  positionTableColumns,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnPositions/desktop/positionTableLayout';
import { DottedUnderlineText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { useSettingsValuePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowBalance } from '@onekeyhq/shared/types/staking';

import { getBorrowBalanceRawAmount } from '../../../components/borrowBalance.utils';

import { RESERVE_ACTION_LABEL } from './reserveFormSides';
import { estimateReserveEarnings24h } from './reservePosition.utils';

import type { IReserveAction, IReserveActionButton } from './reserveFormSides';
import type { IReservePositionRow } from '../hooks/useReserveAccountPosition';

export type IReservePositionHealth = {
  text?: string;
  color?: ColorTokens;
};

type IReservePositionSectionProps = {
  isWide: boolean;
  networkId: string;
  supplied?: IReservePositionRow;
  borrowed?: IReservePositionRow;
  // Set where the account owes in the market: the Health Factor stands for
  // the position then, as a loan's does (P290, D363)
  health?: IReservePositionHealth;
  // The supply's Total earned once the server counts it; none keeps the 24h
  // estimate (12-06, states A and B)
  totalEarned?: IEarnPositionTotalEarned;
  onOpenPortfolio: () => void;
  // The wide page's ways out, each on the row of what it takes out (12-11):
  // Withdraw beside what is supplied, Repay beside what is borrowed
  exits?: Partial<Record<'withdraw' | 'repay', IReserveActionButton>>;
  onAction?: (action: IReserveAction) => void;
};

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

function AmountText({
  balance,
  symbol,
  size,
}: {
  balance: IBorrowBalance;
  symbol: string;
  size: '$bodyMd' | '$bodyMdMedium';
}) {
  const amount = getBorrowBalanceRawAmount(balance);
  if (amount === undefined) {
    return <EarnText text={balance.title} size={size} numberOfLines={1} />;
  }
  return (
    <NumberSizeableTextWrapper
      hideValue
      size={size}
      formatter="balance"
      formatterOptions={{ tokenSymbol: symbol }}
      numberOfLines={1}
    >
      {amount}
    </NumberSizeableTextWrapper>
  );
}

function FiatText({
  balance,
  currency,
  size,
  color,
}: {
  balance: IBorrowBalance;
  currency: string;
  size: '$bodyLgMedium' | '$bodyMd' | '$bodyMdMedium' | '$bodySm';
  color: '$text' | '$textSubdued';
}) {
  if (!balance.fiatValue) {
    return (
      <EarnText
        text={balance.description}
        size={size}
        color={color}
        numberOfLines={1}
      />
    );
  }
  return (
    <NumberSizeableTextWrapper
      hideValue
      size={size}
      color={color}
      formatter="value"
      formatterOptions={{ currency }}
      numberOfLines={1}
    >
      {balance.fiatValue}
    </NumberSizeableTextWrapper>
  );
}

function PortfolioLink({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  return (
    <XStack
      testID="borrow-reserve-my-portfolio"
      role="button"
      ml="auto"
      ai="center"
      cursor="pointer"
      onPress={onPress}
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <SizableText size="$bodyMdMedium" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.earn_my_portfolio__title })}
      </SizableText>
      <Icon
        size="$bodySmMedium"
        name="ChevronRightSmallOutline"
        color="$iconSubdued"
      />
    </XStack>
  );
}

type ICellProps =
  | { p: '$3'; width: '33.33%'; minWidth: 0 }
  | { flex: 1; minWidth: 0 };

/**
 * The supply's Total earned (P207's cell, as the vault page draws it): named
 * first, then the figure in the token. A press opens its periods, or says
 * why the figure waits while the server indexes the supply (D833); a supply
 * that has earned nothing yet reads a plain "+0" with nothing to open, and
 * nothing opens while amounts are hidden
 */
function TotalEarnedCell({
  totalEarned,
  cellProps,
}: {
  totalEarned: IEarnPositionTotalEarned;
  cellProps: ICellProps;
}) {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const { data, value, syncing } = totalEarned;
  const isPressable =
    syncing ||
    (!hideValue &&
      hasEarnTotalEarnedHistory({ data, value, ratePerDay: 0 }) &&
      isEarnTotalEarnedDataUsable(data));
  const label = intl.formatMessage({
    id: ETranslations.earn_referral_total_earned,
  });
  const cell = (
    <YStack gap="$2">
      {isPressable ? (
        <DottedUnderlineText size="$bodyMd" color="$textSubdued">
          {label}
        </DottedUnderlineText>
      ) : (
        <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
          {label}
        </SizableText>
      )}
      <EarnTotalEarnedValue
        testID="borrow-reserve-position-total-earned-value"
        value={value}
        unit={data.unit}
        syncing={syncing}
        size="$bodyLgMedium"
        numberOfLines={1}
      />
    </YStack>
  );
  return (
    <YStack {...cellProps} testID="borrow-reserve-position-total-earned">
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
 * The figures over the holdings (12-04): with a loan in the market, its
 * Health Factor; a supply alone, its value and what it earned: Total earned
 * once the server counts it, else what a day earns, never both
 */
function PositionCells({
  isWide,
  supplied,
  health,
  totalEarned,
}: Pick<
  IReservePositionSectionProps,
  'isWide' | 'supplied' | 'health' | 'totalEarned'
>) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const cellProps: ICellProps = isWide
    ? { p: '$3', width: '33.33%', minWidth: 0 }
    : { flex: 1, minWidth: 0 };
  const label = (id: ETranslations) => (
    <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
      {intl.formatMessage({ id })}
    </SizableText>
  );
  if (health) {
    return (
      <YStack {...cellProps} gap="$2" testID="borrow-reserve-position-health">
        {label(ETranslations.defi_health_factor)}
        <SizableText
          size="$bodyLgMedium"
          color={health.text ? health.color : '$textSubdued'}
          fontVariant={TABULAR_NUMS}
          numberOfLines={1}
        >
          {health.text || '–'}
        </SizableText>
      </YStack>
    );
  }
  const earnings24h = totalEarned
    ? undefined
    : estimateReserveEarnings24h(supplied);
  return (
    <>
      <YStack {...cellProps} gap="$2" testID="borrow-reserve-position-value">
        {label(ETranslations.global_value)}
        {supplied ? (
          <FiatText
            balance={supplied.balance}
            currency={currencyInfo.symbol}
            size="$bodyLgMedium"
            color="$text"
          />
        ) : null}
      </YStack>
      {totalEarned ? (
        <TotalEarnedCell totalEarned={totalEarned} cellProps={cellProps} />
      ) : (
        <YStack {...cellProps} gap="$2" testID="borrow-reserve-position-24h">
          {label(ETranslations.earn_24h_earnings)}
          {earnings24h ? (
            <NumberSizeableTextWrapper
              hideValue
              size="$bodyLgMedium"
              color={earnings24h.gt(0) ? '$textSuccess' : '$text'}
              formatter="value"
              formatterOptions={{
                currency: currencyInfo.symbol,
                showPlusMinusSigns: earnings24h.gt(0),
              }}
              numberOfLines={1}
            >
              {earnings24h.toFixed()}
            </NumberSizeableTextWrapper>
          ) : (
            <SizableText size="$bodyLgMedium" color="$textSubdued">
              –
            </SizableText>
          )}
        </YStack>
      )}
    </>
  );
}

// The wide table's columns (D340): My portfolio's and the vault page's own
// (positionTableLayout), so a holding reads the same on every page: the
// token, the amount and the value from the same x, and its way out as the
// row's last cell (12-11)
const COLUMN = positionTableColumns({
  hasActions: true,
  isUnderFigures: true,
});

function WideHolding({
  title,
  row,
  withColumnTitles,
  exit,
  onAction,
}: {
  title: string;
  row: IReservePositionRow;
  withColumnTitles: boolean;
  // The way out of this holding, on its own row
  exit?: IReserveActionButton;
  onAction?: (action: IReserveAction) => void;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const strip = (text?: string) =>
    text ? (
      <SizableText size="$bodySmMedium" color="$textSubdued" numberOfLines={1}>
        {text}
      </SizableText>
    ) : null;
  return (
    <YStack>
      <XStack
        h="$8"
        {...COLUMN.inset}
        gap={PROTOCOL_TABLE_COLUMN_GAP}
        ai="center"
      >
        <XStack {...COLUMN.first}>{strip(title)}</XStack>
        <XStack {...COLUMN.second}>
          {strip(
            withColumnTitles
              ? intl.formatMessage({ id: ETranslations.content__amount })
              : undefined,
          )}
        </XStack>
        <XStack {...COLUMN.value} jc="flex-end">
          {strip(
            withColumnTitles
              ? intl.formatMessage({ id: ETranslations.global_value })
              : undefined,
          )}
        </XStack>
        <XStack {...COLUMN.action} />
      </XStack>
      <XStack
        {...COLUMN.inset}
        py="$2"
        minHeight="$9"
        gap={PROTOCOL_TABLE_COLUMN_GAP}
        ai="center"
      >
        <XStack {...COLUMN.first} gap="$2" ai="center">
          <Token
            size="sm"
            tokenImageUri={row.token.logoURI}
            symbol={row.token.symbol}
          />
          <SizableText
            size="$bodyMdMedium"
            numberOfLines={1}
            flexShrink={1}
            minWidth={0}
          >
            {row.token.symbol}
          </SizableText>
        </XStack>
        <XStack {...COLUMN.second}>
          <AmountText
            balance={row.balance}
            symbol={row.token.symbol}
            size="$bodyMd"
          />
        </XStack>
        <XStack {...COLUMN.value} jc="flex-end">
          <FiatText
            balance={row.balance}
            currency={currencyInfo.symbol}
            size="$bodyMdMedium"
            color="$text"
          />
        </XStack>
        {/* As a holding's Redeem stands on its row in My portfolio and on a
            vault's page: the same button, the row's last cell */}
        <XStack {...COLUMN.action} ai="center" jc="flex-end">
          {exit && onAction ? (
            <Button
              testID={`borrow-reserve-${exit.action}`}
              size="small"
              variant="secondary"
              aria-label={`${intl.formatMessage({
                id: RESERVE_ACTION_LABEL[exit.action],
              })} ${row.token.symbol}`}
              disabled={exit.isDisabled}
              onPress={() => onAction(exit.action)}
            >
              {intl.formatMessage({ id: RESERVE_ACTION_LABEL[exit.action] })}
            </Button>
          ) : null}
        </XStack>
      </XStack>
    </YStack>
  );
}

function NarrowHolding({
  title,
  row,
  networkId,
}: {
  title: string;
  row: IReservePositionRow;
  networkId: string;
}) {
  const currencyInfo = useCurrency();
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" pt="$2" px="$3" pb="$3" gap="$4">
      <SizableText size="$bodySmMedium" color="$textSubdued">
        {title}
      </SizableText>
      <XStack gap="$2" ai="flex-start">
        <Token
          size="md"
          tokenImageUri={row.token.logoURI}
          symbol={row.token.symbol}
          networkId={networkId}
          showNetworkIcon
        />
        <YStack flex={1} minWidth={0}>
          <AmountText
            balance={row.balance}
            symbol={row.token.symbol}
            size="$bodyMdMedium"
          />
          <FiatText
            balance={row.balance}
            currency={currencyInfo.symbol}
            size="$bodySm"
            color="$textSubdued"
          />
        </YStack>
      </XStack>
    </YStack>
  );
}

/**
 * Your position (12-04, D340, D363, P290, P295): what the account holds of
 * this reserve, with the way to its market's card in My portfolio. On the
 * wide page each holding's way out stands on its own row (12-11): Withdraw
 * beside what is supplied, Repay beside what is borrowed; the narrow page
 * keeps them in its foot
 */
export function ReservePositionSection({
  isWide,
  networkId,
  supplied,
  borrowed,
  health,
  totalEarned,
  onOpenPortfolio,
  exits,
  onAction,
}: IReservePositionSectionProps) {
  const intl = useIntl();
  if (!supplied && !borrowed) {
    return null;
  }
  const title = intl.formatMessage({
    id: ETranslations.earn_loan_position__title,
  });
  const suppliedTitle = intl.formatMessage({
    id: ETranslations.wallet_defi_asset_type_supplied,
  });
  const borrowedTitle = intl.formatMessage({
    id: ETranslations.wallet_defi_asset_type_borrowed,
  });
  if (isWide) {
    return (
      <YStack testID="borrow-reserve-position">
        <XStack ai="center" pb="$2" gap="$3">
          <SizableText size="$headingXl">{title}</SizableText>
          <PortfolioLink onPress={onOpenPortfolio} />
        </XStack>
        <XStack flexWrap="wrap" mx="$-3">
          <PositionCells
            isWide
            supplied={supplied}
            health={health}
            totalEarned={totalEarned}
          />
        </XStack>
        {/* The rows' own inset sits outside the page's edges, so their text
            starts and ends with the title's */}
        <YStack mt="$6" gap="$2" mx="$-2">
          {supplied ? (
            <WideHolding
              title={suppliedTitle}
              row={supplied}
              withColumnTitles
              exit={exits?.withdraw}
              onAction={onAction}
            />
          ) : null}
          {borrowed ? (
            <WideHolding
              title={borrowedTitle}
              row={borrowed}
              withColumnTitles={!supplied}
              exit={exits?.repay}
              onAction={onAction}
            />
          ) : null}
        </YStack>
      </YStack>
    );
  }
  return (
    <YStack gap="$6" testID="borrow-reserve-position">
      <YStack gap="$2">
        <XStack ai="center" gap="$3">
          <SizableText size="$headingMd">{title}</SizableText>
          <PortfolioLink onPress={onOpenPortfolio} />
        </XStack>
        <XStack gap="$6">
          <PositionCells
            isWide={false}
            supplied={supplied}
            health={health}
            totalEarned={totalEarned}
          />
        </XStack>
      </YStack>
      <YStack gap="$3">
        {supplied ? (
          <NarrowHolding
            title={suppliedTitle}
            row={supplied}
            networkId={networkId}
          />
        ) : null}
        {borrowed ? (
          <NarrowHolding
            title={borrowedTitle}
            row={borrowed}
            networkId={networkId}
          />
        ) : null}
      </YStack>
    </YStack>
  );
}
