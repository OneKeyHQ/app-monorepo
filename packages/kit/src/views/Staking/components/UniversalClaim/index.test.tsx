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
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';

const mockCheckAmount = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockConfirm = jest.fn<Promise<void>, [string]>();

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
  const Page = Object.assign(Box, {
    Footer: Box,
    FooterActions: ({
      onConfirmText,
      confirmButtonProps,
    }: {
      onConfirmText?: string;
      confirmButtonProps?: {
        onPress?: () => void;
        disabled?: boolean;
        loading?: boolean;
      };
    }) =>
      React.createElement(
        'button',
        {
          type: 'button',
          disabled: confirmButtonProps?.disabled,
          'data-loading': String(Boolean(confirmButtonProps?.loading)),
          onClick: confirmButtonProps?.onPress,
        },
        onConfirmText,
      ),
  });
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
    Page,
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
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
  calcPercentBalance: () => '0',
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({
    useAmountInputFocus: () => ({
      isAmountFocused: false,
      onAmountFocusChange: () => undefined,
    }),
  }),
);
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
  EARN_FULL_WIDTH_BUTTONS: {},
  EARN_HALF_BUTTON: {},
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
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label="amount"
      value={value}
      onChange={(event) => onChange(event.target.value)}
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
