/** @jest-environment jsdom */
import { UniversalClaim } from '.';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';

const mockCheckAmount = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockConfirm = jest.fn<Promise<void>, [string]>();
// What the form answered to the last amount typed
let mockAmountAnswer: boolean | void;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
// Runs at once; the form drops what an older request answers by itself
jest.mock('use-debounce', () => ({
  useDebouncedCallback: (callback: (...args: unknown[]) => unknown) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const ref = React.useRef(callback);
    ref.current = callback;
    return React.useMemo(() => {
      const fn = (...args: unknown[]) => ref.current(...args);
      fn.cancel = () => undefined;
      return fn;
    }, []);
  },
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: import('react').ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Image: Box,
    Notice: ({
      title,
      action,
    }: {
      title?: string;
      action?: { primary: string; onPrimaryPress?: () => void };
    }) =>
      React.createElement(
        'div',
        null,
        title,
        action
          ? React.createElement(
              'button',
              { type: 'button', onClick: action.onPrimaryPress },
              action.primary,
            )
          : null,
      ),
    NoticeGroup: Box,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      checkAmount: (args: Record<string, unknown>) => mockCheckAmount(args),
    },
  },
}));
// The in-app keypad's own suites cover its keys: here, what it types into
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children?: import('react').ReactNode }) =>
    children,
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
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  calcPercentBalance: ({
    balance,
    percent,
  }: {
    balance: string;
    percent: number;
  }) => String((Number(balance) * percent) / 100),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: { handleOpenWebSite: () => undefined } }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('../CalculationList', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: import('react').ReactNode }) =>
    React.createElement('div', null, children);
  return {
    CalculationList: Box,
    CalculationListItem: Object.assign(Box, { Label: Box, Value: Box }),
  };
});
jest.mock('../EarnFormFooter', () => ({
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
    keypad,
    keypadRaised,
  }: {
    confirmText?: string;
    confirmButtonProps: {
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
    };
    keypad?: import('react').ReactNode;
    keypadRaised?: boolean;
  }) => (
    <div>
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        data-loading={String(Boolean(confirmButtonProps.loading))}
        onClick={confirmButtonProps.onPress}
      >
        {confirmText}
      </button>
      {keypadRaised ? keypad : null}
    </div>
  ),
}));
jest.mock('../EstimateNetworkFee', () => ({ EstimateNetworkFee: () => null }));
jest.mock('../ProtocolDetails/EarnText', () => ({
  getCheckAmountAlertProps: (alert: { text: { text: string } }) => ({
    title: alert.text.text,
  }),
}));
jest.mock('../StakingAmountInput', () => ({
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
      aria-label="amount"
      data-in-app-keypad={inAppKeypad}
      value={value}
      onChange={(event) => {
        mockAmountAnswer = onChange(event.target.value);
      }}
      onFocus={() => onKeypadFocusChange?.(true)}
      onBlur={() => onKeypadFocusChange?.(false)}
    />
  ),
  useOnBlurAmountValue: () => () => undefined,
}));
jest.mock('../StakingFormWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: import('react').ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../ValuePriceListItem', () => ({ ValuePriceListItem: () => null }));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const props = {
  accountId: 'account',
  networkId: 'aptos--1',
  balance: '10',
  price: '1',
  tokenSymbol: 'APT',
  providerName: 'everstake',
  decimals: 8,
  onConfirm: mockConfirm,
};

const claimButton = () =>
  screen.getByRole('button', { name: ETranslations.earn_claim });
const typeAmount = (value: string) =>
  fireEvent.change(screen.getByLabelText('amount'), { target: { value } });
const expectClaimBlocked = () => {
  expect(claimButton().hasAttribute('disabled')).toBe(true);
  fireEvent.click(claimButton());
  expect(mockConfirm).not.toHaveBeenCalled();
};

beforeEach(() => {
  mockCheckAmount
    .mockReset()
    .mockResolvedValue({ code: 0, data: { alerts: [] } });
  mockConfirm.mockReset().mockResolvedValue(undefined);
});

it('waits for the check of the typed amount and claims once it passes', async () => {
  const check = deferred<unknown>();
  mockCheckAmount.mockReturnValueOnce(check.promise);
  render(<UniversalClaim {...props} />);
  typeAmount('1.');
  expect(mockCheckAmount).toHaveBeenCalledTimes(1);
  expect(mockCheckAmount).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'account',
      networkId: 'aptos--1',
      symbol: 'APT',
      provider: 'everstake',
      action: ECheckAmountActionType.CLAIM,
      amount: '1',
      withdrawAll: false,
    }),
  );
  expect(claimButton().getAttribute('data-loading')).toBe('true');
  expectClaimBlocked();

  await act(async () => check.resolve({ code: 0, data: { alerts: [] } }));
  expect(claimButton().hasAttribute('disabled')).toBe(false);
  expect(claimButton().getAttribute('data-loading')).toBe('false');
  fireEvent.click(claimButton());
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith('1.'));
});

it('checks a preset amount before it can be claimed', async () => {
  render(<UniversalClaim {...props} initialAmount="2" />);
  expect(mockCheckAmount).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '2' }),
  );
  await waitFor(() =>
    expect(claimButton().hasAttribute('disabled')).toBe(false),
  );
});

// Number() reads each of these as 0, which let the claim through
it.each<{ label: string; code: unknown }>([
  { label: 'null', code: null },
  { label: 'an empty string', code: '' },
  { label: 'an empty list', code: [] },
  { label: 'missing', code: undefined },
  { label: 'a decimal zero', code: '0.0' },
])('blocks the claim when the check code is $label', async ({ code }) => {
  mockCheckAmount.mockResolvedValue({
    code,
    message: '',
    data: { alerts: [] },
  });
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  expect(
    await screen.findByText(ETranslations.global_an_error_occurred),
  ).toBeTruthy();
  expectClaimBlocked();
});

it('shows a generic error for a failure without a reason and keeps a readable one', async () => {
  mockCheckAmount
    .mockResolvedValueOnce({ code: 1, message: '  ' })
    .mockResolvedValueOnce({ code: 1, message: 'Above the claimable amount' });
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  expect(
    await screen.findByText(ETranslations.global_an_error_occurred),
  ).toBeTruthy();
  expectClaimBlocked();

  typeAmount('2');
  expect(await screen.findByText('Above the claimable amount')).toBeTruthy();
  expect(screen.queryByText(ETranslations.global_an_error_occurred)).toBeNull();
  expectClaimBlocked();
});

it('blocks a passed check whose alerts are not a list', async () => {
  mockCheckAmount.mockResolvedValue({ code: 0, data: { alerts: 'Heads up' } });
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  expect(
    await screen.findByText(ETranslations.global_an_error_occurred),
  ).toBeTruthy();
  expectClaimBlocked();
});

it('shows the alerts of a passed check', async () => {
  mockCheckAmount.mockResolvedValue({
    code: 0,
    data: { alerts: [{ type: 'info', text: { text: 'Arrives in 1 day' } }] },
  });
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  expect(await screen.findByText('Arrives in 1 day')).toBeTruthy();
  expect(claimButton().hasAttribute('disabled')).toBe(false);
});

it('blocks the claim when the check could not be made and retries it', async () => {
  mockCheckAmount.mockRejectedValueOnce(new Error('offline'));
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  const retry = await screen.findByRole('button', {
    name: ETranslations.global_retry,
  });
  expect(screen.getByText(ETranslations.global_an_error_occurred)).toBeTruthy();
  expectClaimBlocked();

  fireEvent.click(retry);
  await waitFor(() =>
    expect(claimButton().hasAttribute('disabled')).toBe(false),
  );
  expect(mockCheckAmount).toHaveBeenCalledTimes(2);
  expect(
    screen.queryByRole('button', { name: ETranslations.global_retry }),
  ).toBeNull();
});

it('only counts the check of the amount on screen', async () => {
  const first = deferred<unknown>();
  const second = deferred<unknown>();
  mockCheckAmount
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  typeAmount('2');
  expect(mockCheckAmount).toHaveBeenCalledTimes(2);

  // A pass for the earlier amount doesn't let the new one through
  await act(async () => first.resolve({ code: 0, data: { alerts: [] } }));
  expect(claimButton().hasAttribute('disabled')).toBe(true);
  await act(async () =>
    second.resolve({ code: 1, message: 'Above the claimable amount' }),
  );
  expect(screen.getByText('Above the claimable amount')).toBeTruthy();
  expectClaimBlocked();
});

it('clears the verdict with the amount', async () => {
  mockCheckAmount.mockResolvedValue({ code: 1, message: 'Too small' });
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  expect(await screen.findByText('Too small')).toBeTruthy();
  typeAmount('');
  expect(screen.queryByText('Too small')).toBeNull();
  expect(mockCheckAmount).toHaveBeenCalledTimes(1);
});

it('checks an amount typed again instead of reusing its earlier verdict', async () => {
  render(<UniversalClaim {...props} />);
  typeAmount('1');
  await waitFor(() =>
    expect(claimButton().hasAttribute('disabled')).toBe(false),
  );

  const again = deferred<unknown>();
  mockCheckAmount.mockReturnValueOnce(again.promise);
  typeAmount('');
  typeAmount('1');
  expect(mockCheckAmount).toHaveBeenCalledTimes(2);
  expectClaimBlocked();

  await act(async () => again.resolve({ code: 1, message: 'Claim paused' }));
  expect(screen.getByText('Claim paused')).toBeTruthy();
  expectClaimBlocked();
});

// This form kept the system keyboard, which hid its button from the start
// (OK-70031)
describe('the keypad under the amount', () => {
  const initialNative = platformEnv.isNative;
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const amount = () => screen.getByLabelText<HTMLInputElement>('amount');
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockAmountAnswer = undefined;
  });

  it('is the in-app one on native, up from a tap on the amount', async () => {
    platformEnv.isNative = true;
    render(<UniversalClaim {...props} />);
    expect(amount().dataset.inAppKeypad).toBe('true');
    expect(keypad()).toBeNull();

    fireEvent.focus(amount());
    expect(keypad()?.textContent).toBe('10 APT, 8 decimals');
    fireEvent.click(screen.getByTestId('in-app-keypad'));
    expect(amount().value).toBe('2.5');
    await waitFor(() =>
      expect(claimButton().hasAttribute('disabled')).toBe(false),
    );

    fireEvent.blur(amount());
    expect(keypad()).toBeNull();
  });

  // Unanswered, the keypad moves its caret past a digit the amount never got
  it('hears of an amount the form refuses', async () => {
    platformEnv.isNative = true;
    render(<UniversalClaim {...props} />);
    typeAmount('1.5');
    expect(mockAmountAnswer).toBe(true);
    typeAmount('1.123456789');
    expect(mockAmountAnswer).toBe(false);
    expect(amount().value).toBe('1.5');
    typeAmount('');
    expect(mockAmountAnswer).toBe(true);
    await act(async () => undefined);
  });

  it('is not there for a claim of a set amount', async () => {
    platformEnv.isNative = true;
    render(<UniversalClaim {...props} initialAmount="2" />);
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
    await act(async () => undefined);
  });

  it('is the system keyboard off native', () => {
    platformEnv.isNative = false;
    render(<UniversalClaim {...props} />);
    expect(amount().dataset.inAppKeypad).toBeUndefined();
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
  });
});
