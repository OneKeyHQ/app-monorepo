import { useIntl } from 'react-intl';

import { Page, useScrollContentTabBarOffset } from '@onekeyhq/components';

import { RESERVE_ACTION_LABEL } from './reserveFormSides';

import type { IReserveAction, IReserveSideButtons } from './reserveFormSides';

/**
 * The narrow page's foot (12-04, P293, P295, P296): the open info tab's
 * side, its own action filled, with Withdraw or Repay beside it where the
 * account holds some. Each opens a window
 */
export function ReserveTabFooter({
  buttons,
  onAction,
}: {
  buttons: IReserveSideButtons;
  onAction: (action: IReserveAction) => void;
}) {
  const intl = useIntl();
  // The native tab bar lies over the page's foot on iOS
  const tabBarHeight = useScrollContentTabBarOffset();
  const { exit, main } = buttons;
  return (
    <Page.Footer
      onConfirmText={intl.formatMessage({
        id: RESERVE_ACTION_LABEL[main.action],
      })}
      confirmButtonProps={{
        testID: `borrow-reserve-footer-${main.action}`,
        variant: main.isPrimary ? 'primary' : 'secondary',
        disabled: main.isDisabled,
        onPress: () => onAction(main.action),
        mb: tabBarHeight,
      }}
      {...(exit
        ? {
            onCancelText: intl.formatMessage({
              id: RESERVE_ACTION_LABEL[exit.action],
            }),
            cancelButtonProps: {
              testID: `borrow-reserve-footer-${exit.action}`,
              variant: 'secondary',
              disabled: exit.isDisabled,
              onPress: () => onAction(exit.action),
              mb: tabBarHeight,
            },
          }
        : {})}
    />
  );
}
