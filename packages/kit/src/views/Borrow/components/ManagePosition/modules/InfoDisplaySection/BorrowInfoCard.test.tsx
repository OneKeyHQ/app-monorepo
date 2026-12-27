/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { BorrowInfoCard } from '../InfoDisplaySection';

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => ({
  Divider: () => <hr />,
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowHealthFactor', () => ({
  useBorrowHealthFactor: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => false,
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  useIsEarnWideDesktop: () => true,
}));
jest.mock('../../ManagePositionContext', () => ({
  useManagePositionContext: () => ({}),
}));
jest.mock('../../reserveFormScope', () => ({
  useBorrowReserveFormScope: () => undefined,
}));
jest.mock('./ApyInfo', () => ({ ApyInfo: () => <i>apy</i> }));
jest.mock('./BorrowInfoSectionSkeleton', () => ({
  BorrowInfoSectionSkeleton: () => null,
}));
jest.mock('./CollateralInfo', () => ({ CollateralInfo: () => null }));
jest.mock('./EarnLendingSummary', () => ({ EarnLendingSummary: () => null }));
jest.mock('./FeeInfo', () => ({ FeeInfo: () => null }));
jest.mock('./HealthFactorInfo', () => ({ HealthFactorInfo: () => null }));
jest.mock('./PositionInfo', () => ({ PositionInfo: () => <i>position</i> }));
jest.mock('./ReserveBorrowSummary', () => ({
  ReserveBorrowSummary: () => null,
}));
jest.mock('./SwapOrBridgeInfo', () => ({
  SwapOrBridgeInfo: () => <i>swap or bridge</i>,
}));

type ICardProps = ComponentProps<typeof BorrowInfoCard>;
const renderCard = (
  confirmation: object,
  props?: Partial<Pick<ICardProps, 'action' | 'showSwapOrBridge'>>,
) =>
  render(
    <BorrowInfoCard
      action="repay"
      isDisabled={false}
      token={{ symbol: 'ETH' } as ICardProps['token']}
      accountId="a"
      networkId="n"
      showApyDetail
      transactionConfirmation={
        confirmation as ICardProps['transactionConfirmation']
      }
      transactionConfirmationLoading={false}
      {...props}
    />,
  );

// The desktop's windows top up from the button and show no swap row, which
// left the repay's divider over nothing
it('draws no divider where nothing follows it', () => {
  renderCard({ myBorrow: {} }, { showSwapOrBridge: false });
  expect(screen.getByText('position')).toBeTruthy();
  expect(screen.queryByRole('separator')).toBeNull();
});

it('keeps the divider between two parts, and over the swap row', () => {
  const view = renderCard(
    { myBorrow: {}, apyDetail: {} },
    { showSwapOrBridge: false },
  );
  expect(screen.getByRole('separator')).toBeTruthy();
  view.unmount();
  renderCard({ myBorrow: {} });
  expect(screen.getByRole('separator')).toBeTruthy();
  expect(screen.getByText('swap or bridge')).toBeTruthy();
});
