/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnWithdrawDone } from './EarnWithdrawDone';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: 'group';
    'aria-label'?: string;
  }) => (
    <div data-testid={testID} role={role} aria-label={label}>
      {children}
    </div>
  );
  return {
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Image: ({ source }: { source: { uri: string } }) => (
      <img alt="" src={source.uri} />
    ),
    Page: {
      Footer: Box,
      FooterActions: ({
        onCancel,
        onConfirm,
        confirmButtonProps,
      }: {
        onCancel: () => void;
        onConfirm: () => void;
        confirmButtonProps?: { disabled?: boolean };
      }) => (
        <div>
          <button type="button" onClick={onCancel}>
            done
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirmButtonProps?.disabled}
          >
            deposit
          </button>
        </div>
      ),
    },
  };
});

jest.mock('../../../Staking/components/EarnFooterFade', () => ({
  EarnFooterFade: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EARN_FULL_WIDTH_BUTTONS: {},
  EARN_HALF_BUTTON: {},
}));
jest.mock('../../../Staking/components/UniversalStake', () => ({
  ProtocolSwitchRow: () => <div>better offer</div>,
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    withdrewFrom: (amount: string, target: string) =>
      `${amount} from ${target}`,
    earnMoreOn: (symbol: string) => `Earn more on ${symbol}`,
    paysRate: (name: string, rate: string) => `${name} pays ${rate}`,
  }),
}));
jest.mock('./EarnDepositDone', () => ({
  EarnDoneHeader: ({ line }: { line?: string }) => (
    <div>{line || 'Transaction submitted'}</div>
  ),
  formatDoneAmount: (amount: string, symbol: string) => `${amount} ${symbol}`,
}));
jest.mock('./EarnOffersDeposit', () => ({ useWarmOfferForm: () => () => {} }));
jest.mock('./EarnRouterOffer', () => ({
  buildOfferRowProps: () => ({}),
  getOfferName: () => 'Lista',
  getOfferTarget: () => 'Lista Pangolins USDT',
  getOfferLogo: () => 'https://example.test/lista.png',
}));

const offer = {
  kind: 'protocol',
  key: 'offer',
  apr: 1.24,
} as IEarnDesktopHoldOffer;

it('keeps Done available when the deposit continuation is disabled', () => {
  platformEnv.isDesktop = true;
  const done = jest.fn();
  const deposit = jest.fn();
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      networkId="evm--56"
      onDone={done}
      onDeposit={deposit}
      depositDisabled
    />,
  );
  fireEvent.click(screen.getByText('deposit'));
  fireEvent.click(screen.getByText('done'));
  expect(deposit).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledTimes(1);
});
it('shows the submitted amount and source as a desktop receipt, keeping both actions', () => {
  platformEnv.isDesktop = true;
  const done = jest.fn();
  const deposit = jest.fn();
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      fromOffer={offer}
      networkId="evm--56"
      onDone={done}
      onDeposit={deposit}
    />,
  );
  const row = screen.getByTestId('earn-done-receipt-row');
  expect(
    screen.getByRole('group', {
      name: '1.0063 USDT from Lista Pangolins USDT',
    }),
  ).toBe(row);
  expect(within(row).getByText('Lista Pangolins USDT')).toBeTruthy();
  expect(within(row).getByText('1.0063 USDT')).toBeTruthy();
  expect(within(row).getByRole('presentation').getAttribute('src')).toBe(
    'https://example.test/lista.png',
  );
  expect(screen.queryByText('Lista pays 1.24%')).toBeNull();
  fireEvent.click(screen.getByText('done'));
  fireEvent.click(screen.getByText('deposit'));
  expect(done).toHaveBeenCalledTimes(1);
  expect(deposit).toHaveBeenCalledTimes(1);
});

it('retains the previous non-desktop description and rate', () => {
  platformEnv.isDesktop = false;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      fromOffer={offer}
      networkId="evm--56"
      onDone={jest.fn()}
      onDeposit={jest.fn()}
    />,
  );
  expect(screen.queryByTestId('earn-done-receipt-row')).toBeNull();
  expect(
    screen.getByText('1.0063 USDT from Lista Pangolins USDT'),
  ).toBeTruthy();
  expect(screen.getByText('Lista pays 1.24%')).toBeTruthy();
});

it('still shows the amount if the source offer is unavailable', () => {
  platformEnv.isDesktop = true;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      networkId="evm--56"
      onDone={jest.fn()}
      onDeposit={jest.fn()}
    />,
  );
  expect(
    within(screen.getByTestId('earn-done-receipt-row')).getByText(
      '1.0063 USDT',
    ),
  ).toBeTruthy();
});
