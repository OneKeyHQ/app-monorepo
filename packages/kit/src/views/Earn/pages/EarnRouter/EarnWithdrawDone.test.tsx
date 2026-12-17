/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnWithdrawDone } from './EarnWithdrawDone';
import { EarnPhoneContentWidthContext } from './phone/earnSheetPageContext';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

let mockIsDesktopDesign = true;
const mockUseWarmOfferForm = jest.fn();
const mockWarmOfferForm = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id} ${Object.values(values).join(' ')}` : id,
    formatDate: (date: Date, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
        date,
      ),
  }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsDesktopDesign,
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    'aria-label': label,
    maxWidth,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: 'group';
    'aria-label'?: string;
    maxWidth?: number;
  }) => (
    <div
      data-testid={testID}
      data-max-width={maxWidth}
      role={role}
      aria-label={label}
    >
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
jest.mock('./EarnOffersDeposit', () => ({
  useWarmOfferForm: (args: unknown) => {
    mockUseWarmOfferForm(args);
    return mockWarmOfferForm;
  },
}));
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

beforeEach(() => {
  platformEnv.isNative = false;
  mockUseWarmOfferForm.mockClear();
  mockWarmOfferForm.mockClear();
});

it('keeps Done available when the deposit continuation is disabled', () => {
  mockIsDesktopDesign = true;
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
  mockIsDesktopDesign = true;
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

// Below 768 px the done view has the receipt and the network row; the old
// description line and source rate are gone on every non-native platform
it('shows the receipt and network instead of the description and rate in a narrow window', () => {
  mockIsDesktopDesign = false;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      fromOffer={offer}
      networkId="evm--56"
      networkName="BNB Chain"
      onDone={jest.fn()}
      onDeposit={jest.fn()}
    />,
  );
  const row = screen.getByTestId('earn-done-receipt-row');
  expect(
    screen.getByRole('group', {
      name: '1.0063 USDT from Lista Pangolins USDT',
    }),
  ).toBe(row);
  expect(within(row).getByText('1.0063 USDT')).toBeTruthy();
  expect(screen.getByText('BNB Chain')).toBeTruthy();
  expect(
    screen.queryByText('1.0063 USDT from Lista Pangolins USDT'),
  ).toBeNull();
  expect(screen.queryByText('Lista pays 1.24%')).toBeNull();
});

it('names a queued withdrawal as requested in a narrow window', () => {
  mockIsDesktopDesign = false;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      fromOffer={offer}
      isQueued
      networkId="evm--56"
      networkName="BNB Chain"
      onDone={jest.fn()}
      onDeposit={jest.fn()}
    />,
  );
  expect(screen.getByText('earn.withdrawal_requested')).toBeTruthy();
  expect(screen.queryByText('BNB Chain')).toBeNull();
});

it('still shows the amount if the source offer is unavailable', () => {
  mockIsDesktopDesign = true;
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

// The phone design's done view has the same rows (P268): native shows the
// receipt and the network, not the old description line and source rate
// (GLOBAL-06, WD-01)
it('shows the receipt and network instead of the description and rate on native', () => {
  platformEnv.isNative = true;
  mockIsDesktopDesign = false;
  const done = jest.fn();
  const deposit = jest.fn();
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      fromOffer={offer}
      networkId="evm--56"
      networkName="BNB Chain"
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
  expect(within(row).getByText('1.0063 USDT')).toBeTruthy();
  expect(screen.getByText('BNB Chain')).toBeTruthy();
  expect(
    screen.queryByText('1.0063 USDT from Lista Pangolins USDT'),
  ).toBeNull();
  expect(screen.queryByText('Lista pays 1.24%')).toBeNull();
  expect(screen.getByText('better offer')).toBeTruthy();
  fireEvent.click(screen.getByText('done'));
  fireEvent.click(screen.getByText('deposit'));
  expect(done).toHaveBeenCalledTimes(1);
  expect(deposit).toHaveBeenCalledTimes(1);
});

it('names a queued withdrawal as requested on native', () => {
  platformEnv.isNative = true;
  mockIsDesktopDesign = false;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      fromOffer={offer}
      isQueued
      networkId="evm--56"
      networkName="BNB Chain"
      onDone={jest.fn()}
    />,
  );
  expect(
    within(screen.getByTestId('earn-done-receipt-row')).getByText(
      '1.0063 USDT',
    ),
  ).toBeTruthy();
  expect(screen.getByText('earn.withdrawal_requested')).toBeTruthy();
  expect(screen.queryByText('BNB Chain')).toBeNull();
});

// G1.9 (B7, P269): the day the claim opens, only from the server's own ms
// date, written as My portfolio's Withdrawal requested row writes it
it('gives a queued withdrawal the day its claim opens', () => {
  mockIsDesktopDesign = true;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      isQueued
      claimableAt={Date.UTC(2026, 11, 13, 12)}
      networkId="evm--56"
      onDone={jest.fn()}
    />,
  );
  const row = screen.getByTestId('earn-withdraw-claimable-at');
  expect(within(row).getByText('earn.claimable')).toBeTruthy();
  expect(
    within(row).getByText('perp_unifold_estimated_time__value 13 Dec'),
  ).toBeTruthy();
  expect(screen.getByText('earn.withdrawal_requested')).toBeTruthy();
});

// 12-06 Q6: a wide native screen keeps the phone's column, the footer too
it("keeps the footer to the phone's column", () => {
  mockIsDesktopDesign = false;
  const { unmount } = render(
    <EarnPhoneContentWidthContext.Provider value={640}>
      <EarnWithdrawDone
        symbol="USDT"
        amount="1"
        networkId="evm--56"
        onDone={jest.fn()}
      />
    </EarnPhoneContentWidthContext.Provider>,
  );
  expect(
    screen.getByText('done').closest('[data-max-width="640"]'),
  ).toBeTruthy();
  unmount();

  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1"
      networkId="evm--56"
      onDone={jest.fn()}
    />,
  );
  expect(screen.getByText('done').closest('[data-max-width]')).toBeNull();
});

it.each([
  ['no date', undefined],
  ['a date in seconds', 1_765_627_200],
  ['a date that is not a number', Number.NaN],
])('gives no claim day for %s', (_name, claimableAt) => {
  mockIsDesktopDesign = true;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      isQueued
      claimableAt={claimableAt}
      networkId="evm--56"
      onDone={jest.fn()}
    />,
  );
  expect(screen.getByText('earn.withdrawal_requested')).toBeTruthy();
  expect(screen.queryByTestId('earn-withdraw-claimable-at')).toBeNull();
});

it('gives no claim day to a withdrawal paid at once', () => {
  mockIsDesktopDesign = true;
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      claimableAt={Date.UTC(2026, 11, 13, 12)}
      networkId="evm--56"
      networkName="BNB Chain"
      onDone={jest.fn()}
    />,
  );
  expect(screen.queryByTestId('earn-withdraw-claimable-at')).toBeNull();
  expect(screen.getByText('BNB Chain')).toBeTruthy();
});

// A source no offer names (Lido, a lending market) keeps its own logo
// beside its name (WD-15, GLOBAL-15)
it('shows the source logo where no offer names the source', () => {
  mockIsDesktopDesign = true;
  render(
    <EarnWithdrawDone
      symbol="ETH"
      amount="0.5"
      fromName="Aave V3 Ethereum"
      fromLogoURI="https://example.test/aave.png"
      networkId="evm--1"
      onDone={jest.fn()}
    />,
  );
  const row = screen.getByTestId('earn-done-receipt-row');
  expect(within(row).getByText('Aave V3 Ethereum')).toBeTruthy();
  expect(within(row).getByRole('presentation').getAttribute('src')).toBe(
    'https://example.test/aave.png',
  );
});

it('shows Done alone without a Deposit for the better offer', () => {
  mockIsDesktopDesign = true;
  const done = jest.fn();
  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      networkId="evm--56"
      onDone={done}
    />,
  );
  expect(screen.queryByText('better offer')).toBeNull();
  // The one button the footer holds is Done
  fireEvent.click(screen.getByText('deposit'));
  expect(done).toHaveBeenCalledTimes(1);
});

// Deposit's form is read ahead only for the better offer it opens: a done
// view without one (a queued order, a loan's collateral) reads no account
it('reads the better offer ahead only when Deposit can take it', () => {
  mockIsDesktopDesign = true;
  const { unmount } = render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      networkId="evm--56"
      logoURI="https://example.test/usdt.png"
      onDone={jest.fn()}
      onDeposit={jest.fn()}
    />,
  );
  expect(mockUseWarmOfferForm).toHaveBeenCalledWith({
    networkId: 'evm--56',
    symbol: 'USDT',
    logoURI: 'https://example.test/usdt.png',
  });
  expect(mockWarmOfferForm).toHaveBeenCalledWith(offer);
  unmount();
  mockUseWarmOfferForm.mockClear();
  mockWarmOfferForm.mockClear();

  render(
    <EarnWithdrawDone
      symbol="USDT"
      amount="1.0063"
      offer={offer}
      networkId="evm--56"
      onDone={jest.fn()}
    />,
  );
  expect(mockUseWarmOfferForm).not.toHaveBeenCalled();
  expect(mockWarmOfferForm).not.toHaveBeenCalled();
});
