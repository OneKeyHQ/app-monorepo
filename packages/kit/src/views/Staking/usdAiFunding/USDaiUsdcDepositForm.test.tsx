/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { DEFAULT_USD_AI_ROUTE_LOGOS as mockLogos } from './usdAiFundingStore';
import { USDaiUsdcDepositForm } from './USDaiUsdcDepositForm';

let mockActionInline = false;
// What the form answered to the last amount typed
let mockAmountAnswer: boolean | void;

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
// The in-app keypad's own suites cover its keys: here, what it types into
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad/EarnAmountKeypad', () => ({
  EarnAmountKeypad: ({
    balance,
    maxDecimals,
    tokenSymbol,
    onSelectStage,
  }: {
    balance: string;
    maxDecimals?: number;
    tokenSymbol?: string;
    onSelectStage: (stage: number) => void;
  }) => (
    <button
      type="button"
      data-testid="in-app-keypad"
      onClick={() => onSelectStage(25)}
    >
      {`${balance} ${tokenSymbol ?? ''}, ${maxDecimals ?? ''} decimals`}
    </button>
  ),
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
  useIsEarnActionInline: () => mockActionInline,
  EarnFormFooter: ({
    keypad,
    keypadRaised,
    progress,
  }: {
    keypad?: ReactNode;
    keypadRaised?: boolean;
    progress?: ReactNode;
  }) => (
    <div>
      {progress}
      {keypadRaised ? keypad : null}
    </div>
  ),
}));
jest.mock('../components/ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: () => null,
}));
jest.mock('../components/ProtocolDetails/EarnSwapRoute', () => ({
  EarnSwapRoute: () => <div data-testid="route" />,
}));
jest.mock('../components/StakeProgress', () => ({
  StakeTaskProgress: () => <div data-testid="progress" />,
}));
jest.mock('../components/StakingAmountInput', () => ({
  useOnBlurAmountValue: () => () => undefined,
  StakingAmountInput: ({
    value,
    onChange,
    onKeypadFocusChange,
    inAppKeypad,
  }: {
    value: string;
    onChange: (value: string) => boolean | void;
    onKeypadFocusChange?: (focused: boolean) => void;
    inAppKeypad?: boolean;
  }) => (
    <input
      data-testid="amount"
      data-in-app-keypad={inAppKeypad}
      value={value}
      onChange={(e) => {
        mockAmountAnswer = onChange(e.target.value);
      }}
      onFocus={() => onKeypadFocusChange?.(true)}
      onBlur={() => onKeypadFocusChange?.(false)}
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
jest.mock('./USDaiNetworkFees', () => ({
  USDaiNetworkFees: () => <div data-testid="fees" />,
}));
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

// This form kept the system keyboard, which hid its button from the start
// (OK-70031)
describe('the keypad under the amount', () => {
  const initialNative = platformEnv.isNative;
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const amount = () => screen.getByTestId<HTMLInputElement>('amount');
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockActionInline = false;
    mockAmountAnswer = undefined;
  });

  it('hides swap details for a carried amount beyond USDC precision', () => {
    render(<USDaiUsdcDepositForm {...props} initialAmount="0.0000001" />);
    expect(screen.queryByTestId('route')).toBeNull();
    expect(screen.queryByTestId('fees')).toBeNull();
    expect(screen.queryByTestId('progress')).toBeNull();
  });

  it('shows swap details and steps only for a positive new amount', () => {
    render(<USDaiUsdcDepositForm {...props} />);
    const visibleParts = () =>
      ['route', 'fees', 'progress'].filter((id) => screen.queryByTestId(id));
    expect(visibleParts()).toEqual([]);
    for (const value of ['1', '', '0', '2.5', '0.00']) {
      fireEvent.change(amount(), { target: { value } });
      expect(visibleParts()).toEqual(
        Number(value) > 0 ? ['route', 'fees', 'progress'] : [],
      );
    }
  });

  it("is the in-app one on native, up from a tap on the amount until it's locked", () => {
    platformEnv.isNative = true;
    const { rerender } = render(<USDaiUsdcDepositForm {...props} />);
    expect(amount().dataset.inAppKeypad).toBe('true');
    expect(keypad()).toBeNull();

    fireEvent.focus(amount());
    expect(keypad()?.textContent).toBe('10 USDC, 6 decimals');
    fireEvent.click(screen.getByTestId('in-app-keypad'));
    expect(amount().value).toBe('2.5');

    rerender(<USDaiUsdcDepositForm {...props} isDisabled />);
    expect(keypad()).toBeNull();
    rerender(<USDaiUsdcDepositForm {...props} />);
    expect(keypad()).not.toBeNull();
    fireEvent.blur(amount());
    expect(keypad()).toBeNull();
  });

  // Unanswered, the keypad moves its caret past a digit the amount never got
  it('hears of an amount the form refuses', () => {
    platformEnv.isNative = true;
    render(<USDaiUsdcDepositForm {...props} />);
    fireEvent.change(amount(), { target: { value: '1.5' } });
    expect(mockAmountAnswer).toBe(true);
    fireEvent.change(amount(), { target: { value: '1.1234567' } });
    expect(mockAmountAnswer).toBe(false);
    expect(amount().value).toBe('1.5');
  });

  it.each([
    { place: 'off native', isNative: false, isInline: false },
    { place: 'where the button stands inline', isNative: true, isInline: true },
  ])('is the system keyboard $place', ({ isNative, isInline }) => {
    platformEnv.isNative = isNative;
    mockActionInline = isInline;
    render(<USDaiUsdcDepositForm {...props} />);
    expect(amount().dataset.inAppKeypad).toBeUndefined();
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
  });
});
