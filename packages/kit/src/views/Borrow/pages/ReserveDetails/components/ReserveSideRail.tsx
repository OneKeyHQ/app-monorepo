import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, XStack, YStack } from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import { EarnTooltip } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowReserveSide } from '@onekeyhq/shared/src/routes';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { useApyLabels } from '../hooks/useBorrowChartData';

import { RESERVE_ACTION_LABEL, formatReserveRate } from './reserveFormSides';

import type {
  IReserveAction,
  IReserveActionButton,
  IReserveSideButtons,
} from './reserveFormSides';

export function ReserveActionButton({
  button,
  onAction,
}: {
  button: IReserveActionButton;
  onAction: (action: IReserveAction) => void;
}) {
  const intl = useIntl();
  return (
    <Button
      flex={1}
      testID={`borrow-reserve-${button.action}`}
      variant={button.isPrimary ? 'primary' : 'secondary'}
      disabled={button.isDisabled}
      onPress={() => onAction(button.action)}
    >
      {intl.formatMessage({ id: RESERVE_ACTION_LABEL[button.action] })}
    </Button>
  );
}

type IReserveUserInfo = NonNullable<IBorrowReserveDetail['userInfo']>;
// What a side's button spends: the wallet's balance for Supply, what the
// account may still borrow for Borrow
type IReserveSideBalance =
  | IReserveUserInfo['walletBalance']
  | IReserveUserInfo['availableBorrowBalance'];

function RailRow({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <XStack jc="space-between" ai="flex-start" gap="$3" minHeight="$5">
      <XStack ai="center" gap="$1" flexShrink={0}>
        {label}
      </XStack>
      <YStack ai="flex-end" flexShrink={1} minWidth={0}>
        {children}
      </YStack>
    </XStack>
  );
}

/**
 * The wide page's right column: the ways in, each under what it spends
 * (12-11). Supply's rate, the wallet's balance of the token and Supply;
 * Borrow's rate, what the account may still borrow and Borrow. A way out is
 * not here: Withdraw and Repay stand on the rows of Your position, with what
 * they take out. Each button opens a window; the page holds no form
 */
export function ReserveSideRail({
  sides,
  rates,
  userInfo,
  symbol,
  onAction,
}: {
  sides: IReserveSideButtons[];
  rates: Record<IBorrowReserveSide, string | undefined>;
  // The account's own figures for the reserve; none for a guest
  userInfo?: IBorrowReserveDetail['userInfo'];
  symbol: string;
  onAction: (action: IReserveAction) => void;
}) {
  const intl = useIntl();
  const { supplyApyLabel, borrowApyLabel } = useApyLabels();
  const balances: Record<IBorrowReserveSide, IReserveSideBalance | undefined> =
    {
      supply: userInfo?.walletBalance,
      borrow: userInfo?.availableBorrowBalance,
    };
  const balanceLabels: Record<IBorrowReserveSide, string> = {
    supply: intl.formatMessage({ id: ETranslations.global_wallet_balance }),
    borrow: intl.formatMessage({ id: ETranslations.defi_available_to_borrow }),
  };
  return (
    <YStack testID="borrow-reserve-side-rail">
      {sides.map(({ side, main }, index) => {
        const balance = balances[side];
        const rawAmount = balance?.button?.data?.balance;
        return (
          <YStack
            key={side}
            testID={`borrow-reserve-${side}-side`}
            gap="$4"
            {...(index > 0
              ? {
                  mt: '$6',
                  pt: '$6',
                  borderTopWidth: '$px',
                  borderTopColor: '$borderSubdued',
                }
              : { pt: '$2' })}
          >
            {/* In line with the words of the form a vault page has here
                (their 14 px inset) */}
            <YStack px="$3.5" gap="$3">
              <RailRow
                label={
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {side === 'supply' ? supplyApyLabel : borrowApyLabel}
                  </SizableText>
                }
              >
                <SizableText size="$bodyMdMedium">
                  {formatReserveRate(rates[side])}
                </SizableText>
              </RailRow>
              {balance ? (
                <RailRow
                  label={
                    <>
                      <SizableText size="$bodyMd" color="$textSubdued">
                        {balanceLabels[side]}
                      </SizableText>
                      <EarnTooltip
                        title={balanceLabels[side]}
                        tooltip={balance.tooltip}
                      />
                    </>
                  }
                >
                  <XStack testID={`borrow-reserve-${side}-balance`}>
                    {rawAmount === undefined ? (
                      <EarnText
                        text={balance.title}
                        size="$bodyMdMedium"
                        numberOfLines={1}
                      />
                    ) : (
                      <NumberSizeableTextWrapper
                        hideValue
                        size="$bodyMdMedium"
                        formatter="balance"
                        formatterOptions={{ tokenSymbol: symbol }}
                        numberOfLines={1}
                      >
                        {rawAmount}
                      </NumberSizeableTextWrapper>
                    )}
                  </XStack>
                </RailRow>
              ) : null}
            </YStack>
            <XStack>
              <ReserveActionButton button={main} onAction={onAction} />
            </XStack>
          </YStack>
        );
      })}
    </YStack>
  );
}
