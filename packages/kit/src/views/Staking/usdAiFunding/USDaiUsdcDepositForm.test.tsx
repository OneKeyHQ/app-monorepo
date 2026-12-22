/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';

import { DEFAULT_USD_AI_ROUTE_LOGOS as mockLogos } from './usdAiFundingStore';
import { USDaiUsdcDepositForm } from './USDaiUsdcDepositForm';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatNumber: String,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: Box,
    Divider: () => null,
    Icon: () => null,
    Notice: () => null,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
// As on Android: drawn only while the form says its amount has the focus
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: ({
    isAmountFocused,
  }: {
    isAmountFocused?: boolean;
  }) => (isAmountFocused ? <div data-testid="keyboard-percentages" /> : null),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  // The account's address, then its network
  usePromiseResult: (
    _load: unknown,
    _deps: unknown,
    options?: { initResult?: string },
  ) => ({ result: options ? '0xowner' : undefined }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy',
  () => ({ openFiatCryptoWidget: jest.fn() }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
}));
jest.mock('../../Earn/pages/EarnRouter/earnFormRunning', () => ({
  useReportEarnFormRunning: () => undefined,
}));
jest.mock('../components/EarnFormFooter', () => ({
  EarnFormFooter: ({ keyboardStage }: { keyboardStage?: ReactNode }) => (
    <div>{keyboardStage}</div>
  ),
}));
jest.mock('../components/ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: () => null,
}));
jest.mock('../components/ProtocolDetails/EarnSwapRoute', () => ({
  EarnSwapRoute: () => null,
}));
jest.mock('../components/StakeProgress', () => ({
  StakeTaskProgress: () => null,
}));
jest.mock('../components/StakingAmountInput', () => ({
  useOnBlurAmountValue: () => () => undefined,
  StakingAmountInput: ({
    onAmountFocusChange,
  }: {
    onAmountFocusChange?: (inputId: string, focused: boolean) => void;
  }) => (
    <input
      data-testid="amount"
      onFocus={() => onAmountFocusChange?.('amount', true)}
      onBlur={() => onAmountFocusChange?.('amount', false)}
    />
  ),
}));
jest.mock('../components/StakingFormWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../hooks/useHandleSwap', () => ({
  useHandleSwap: () => ({ handleSwap: jest.fn() }),
}));
jest.mock('./USDaiNetworkFees', () => ({ USDaiNetworkFees: () => null }));
jest.mock('./useUSDaiFundingExecution', () => ({
  useUSDaiFundingExecution: () => ({
    progress: { kind: 'new' },
    isRunning: false,
    execute: jest.fn(),
  }),
  useUSDaiTokenMetadata: () => ({ logos: mockLogos, sUSDaiPriceUsd: '1' }),
  useUSDaiUsdcQuote: () => ({
    activeRoute: 'route_a_direct_susdai',
    isQuoting: false,
    hasNoRoute: false,
    needsSwapApproval: false,
  }),
}));

const props: ComponentProps<typeof USDaiUsdcDepositForm> = {
  accountId: 'hd-1',
  networkId: 'evm--42161',
  payToken: {
    key: 'usdc',
    networkId: 'evm--42161',
    amount: '10',
    fiatValueUsd: '10',
    priceUsd: '1',
    isDepositToken: false,
    token: {
      $key: 'usdc',
      address: ArbitrumUSDC,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      isNative: false,
    },
  },
  isPaymentIntentCurrent: () => true,
  beforeSwap: jest.fn(),
  validateStakeAmount: jest.fn(),
  isInModalContext: true,
};

// Android's keyboard came up without them on this form (OK-70031)
it('has the percentages on the keyboard while the amount is typed, unless the form is locked', () => {
  const { rerender } = render(<USDaiUsdcDepositForm {...props} />);
  const percentages = () => screen.queryByTestId('keyboard-percentages');
  expect(percentages()).toBeNull();

  fireEvent.focus(screen.getByTestId('amount'));
  expect(percentages()).not.toBeNull();
  rerender(<USDaiUsdcDepositForm {...props} isDisabled />);
  expect(percentages()).toBeNull();
  rerender(<USDaiUsdcDepositForm {...props} />);
  expect(percentages()).not.toBeNull();

  fireEvent.blur(screen.getByTestId('amount'));
  expect(percentages()).toBeNull();
});
