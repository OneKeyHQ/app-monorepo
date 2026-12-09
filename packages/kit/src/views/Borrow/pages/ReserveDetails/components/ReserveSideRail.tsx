import { useIntl } from 'react-intl';

import { Button, SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IBorrowReserveSide } from '@onekeyhq/shared/src/routes';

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

/**
 * The wide page's right column (12-04, D340, D360, D361, D363): each side's
 * rate over its buttons, Supply's then Borrow's. Each button opens a window;
 * the page holds no form
 */
export function ReserveSideRail({
  sides,
  rates,
  onAction,
}: {
  sides: IReserveSideButtons[];
  rates: Record<IBorrowReserveSide, string | undefined>;
  onAction: (action: IReserveAction) => void;
}) {
  const { supplyApyLabel, borrowApyLabel } = useApyLabels();
  return (
    <YStack testID="borrow-reserve-side-rail">
      {sides.map(({ side, exit, main }, index) => (
        <YStack
          key={side}
          testID={`borrow-reserve-${side}-side`}
          {...(index > 0
            ? {
                mt: '$6',
                pt: '$4',
                borderTopWidth: '$px',
                borderTopColor: '$borderSubdued',
              }
            : null)}
        >
          <XStack mt="$2" px="$4" jc="space-between" ai="center" gap="$2">
            <SizableText size="$bodyMd" color="$textSubdued">
              {side === 'supply' ? supplyApyLabel : borrowApyLabel}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {formatReserveRate(rates[side])}
            </SizableText>
          </XStack>
          <XStack mt="$4" gap="$3">
            {exit ? (
              <ReserveActionButton button={exit} onAction={onAction} />
            ) : null}
            <ReserveActionButton button={main} onAction={onAction} />
          </XStack>
        </YStack>
      ))}
    </YStack>
  );
}
