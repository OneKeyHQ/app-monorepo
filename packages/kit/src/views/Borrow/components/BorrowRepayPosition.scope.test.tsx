/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import { getServerApiErrorMessage } from '@onekeyhq/shared/src/errors/utils/serverApiErrorMessage';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { BorrowRepayPosition } from './BorrowRepayPosition';

const mockQuote = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockConfirmation = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockCheckAmount = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockManagePosition = jest.fn<void, [Record<string, unknown>]>();
let mockActionInline = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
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
    FooterActions: () => null,
  });
  return {
    NoticeGroup: Box,
    Notice: ({ title }: { title?: string }) =>
      React.createElement('div', null, title),
    Dialog: {},
    Divider: () =>
      React.createElement('hr', { 'data-testid': 'repay-divider' }),
    Icon: Box,
    IconButton: Box,
    Image: Box,
    NumberSizeableText: Box,
    Page,
    Popover: Box,
    SegmentControl: ({ onChange }: { onChange: (value: string) => void }) =>
      React.createElement(
        'button',
        { onClick: () => onChange('collateral') },
        'collateral',
      ),
    SizableText: Box,
    Skeleton: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowRepayWithCollateralQuote: (args: Record<string, unknown>) =>
        mockQuote(args),
      getBorrowTransactionConfirmation: (args: Record<string, unknown>) =>
        mockConfirmation(args),
      getBorrowCheckAmount: (args: Record<string, unknown>) =>
        mockCheckAmount(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: {} }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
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
    <div data-testid="in-app-keypad">
      {`${balance} ${tokenSymbol ?? ''}, ${maxDecimals ?? ''} decimals`}
      {[25, 100].map((stage) => (
        <button key={stage} type="button" onClick={() => onSelectStage(stage)}>
          {`${stage}%`}
        </button>
      ))}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/SlippageSettingDialog', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingFormWrapper',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: import('react').ReactNode }) => (
      <div>{children}</div>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    StakingAmountInput: ({
      title,
      value,
      onChange,
      onKeypadFocusChange,
      inAppKeypad,
    }: {
      title: string;
      value: string;
      onChange: (value: string) => void;
      onKeypadFocusChange?: (focused: boolean) => void;
      inAppKeypad?: boolean;
    }) => (
      <div>
        <span data-testid="amount-title">{title}</span>
        <input
          aria-label="amount"
          data-in-app-keypad={inAppKeypad}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => onKeypadFocusChange?.(true)}
          onBlur={() => onKeypadFocusChange?.(false)}
        />
      </div>
    ),
  }),
);
jest.mock('@onekeyhq/kit/src/components/EarnAlertContent', () => ({
  EarnText: ({ text }: { text?: { text?: string } }) => (
    <span>{text?.text}</span>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({ EarnTooltip: () => null }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  useIsEarnActionInline: () => mockActionInline,
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
    keypad,
    keypadRaised,
  }: {
    confirmText: string;
    confirmButtonProps: { onPress?: () => void; disabled?: boolean };
    keypad?: import('react').ReactNode;
    keypadRaised?: boolean;
  }) => (
    <div>
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={confirmButtonProps.onPress}
      >
        {confirmText}
      </button>
      {keypadRaised ? keypad : null}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/StakeProgress', () => ({
  StakeProgress: () => null,
}));
jest.mock('./BorrowInfoItem', () => ({
  BorrowInfoItem: ({
    title,
    children,
  }: {
    title?: import('react').ReactNode;
    children?: import('react').ReactNode;
  }) => (
    <div>
      {title}
      {children}
    </div>
  ),
}));
jest.mock('./ManagePosition', () => ({
  ManagePosition: (props: Record<string, unknown>) => {
    mockManagePosition(props);
    return null;
  },
}));
jest.mock('./ManagePosition/hooks/useAmountInput', () => ({
  useAmountInput: ({
    balance,
    setAmountValue,
  }: {
    balance: string;
    setAmountValue: (v: string) => void;
  }) => ({
    onChangeAmountValue: setAmountValue,
    onMax: () => setAmountValue(`${balance}.000000`),
    onSelectPercentageStage: (percent: number) =>
      setAmountValue(String((Number(balance) * percent) / 100)),
  }),
}));
jest.mock('./ManagePosition/hooks/useTokenSelector', () => ({
  useTokenSelector: () => ({}),
}));
jest.mock(
  './ManagePosition/modules/InfoDisplaySection/HealthFactorInfo',
  () => ({
    HealthFactorInfo: () => <div data-testid="collateral-repay-health" />,
  }),
);
jest.mock('./ManagePosition/modules/InfoDisplaySection/PositionInfo', () => ({
  PositionInfo: () => <div data-testid="collateral-repay-my-borrow" />,
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const collateral = [
  {
    reserveAddress: 'reserve',
    token: {
      address: 'token',
      name: 'Bitcoin',
      symbol: 'BTC',
      decimals: 8,
      logoURI: '',
    },
    supplied: { title: { text: '10' }, description: { text: '' } },
  },
];

it('keeps the new quote when a same-account A→B→A request finishes late', async () => {
  const oldQuote = deferred<{ swapIn: string; fillPrice: string }>();
  const newQuote = deferred<{ swapIn: string; fillPrice: string }>();
  const oldConfirmation = deferred<{
    fee: { title: { text: string }; description: { text: string } };
  }>();
  const newConfirmation = deferred<{
    fee: { title: { text: string }; description: { text: string } };
  }>();
  const oldCheck = deferred<{ code: number; message: string }>();
  const newCheck = deferred<{ code: number; data: { result: boolean } }>();
  mockQuote
    .mockReset()
    .mockReturnValueOnce(oldQuote.promise)
    .mockResolvedValueOnce({ swapIn: '2', fillPrice: '2' })
    .mockReturnValueOnce(newQuote.promise);
  mockConfirmation
    .mockReset()
    .mockReturnValueOnce(oldConfirmation.promise)
    .mockResolvedValueOnce({})
    .mockReturnValueOnce(newConfirmation.promise);
  mockCheckAmount
    .mockReset()
    .mockReturnValueOnce(oldCheck.promise)
    .mockResolvedValueOnce({ code: 0, data: { result: true } })
    .mockReturnValueOnce(newCheck.promise);
  const props = {
    accountId: 'same-account',
    networkId: 'sol--101',
    providerName: 'kamino',
    accountAddress: 'address-A',
    borrowMarketAddress: 'market',
    borrowReserveAddress: 'debt',
    balance: '10',
    debtBalance: '10',
    decimals: 6,
    price: '1',
    tokenSymbol: 'USDC',
    collateralAssets: collateral,
    onRepayWithCollateralConfirm: jest.fn(),
  };
  const { rerender } = render(<BorrowRepayPosition {...props} />);
  fireEvent.click(screen.getByText('collateral'));
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '1' } });
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1));
  rerender(<BorrowRepayPosition {...props} accountAddress="address-B" />);
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2));
  rerender(<BorrowRepayPosition {...props} />);
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(3));
  for (const request of [mockQuote, mockConfirmation, mockCheckAmount]) {
    expect(
      request.mock.calls.map(([params]) => params.expectedAccountAddress),
    ).toEqual(['address-A', 'address-B', 'address-A']);
  }
  await act(async () => {
    newQuote.resolve({ swapIn: '3', fillPrice: '3' });
    newConfirmation.resolve({
      fee: { title: { text: 'fee' }, description: { text: 'current-fee' } },
    });
    newCheck.resolve({ code: 0, data: { result: true } });
    await Promise.all([
      newQuote.promise,
      newConfirmation.promise,
      newCheck.promise,
    ]);
  });
  expect(screen.getByText('1 BTC = 3 USDC')).toBeTruthy();
  expect(screen.getByText('current-fee')).toBeTruthy();
  await act(async () => {
    oldQuote.resolve({ swapIn: '9', fillPrice: '9' });
    oldConfirmation.resolve({
      fee: { title: { text: 'fee' }, description: { text: 'stale-fee' } },
    });
    oldCheck.resolve({ code: 1, message: 'stale-check' });
    await Promise.all([
      oldQuote.promise,
      oldConfirmation.promise,
      oldCheck.promise,
    ]);
  });
  expect(screen.getByText('1 BTC = 3 USDC')).toBeTruthy();
  expect(screen.getByText('current-fee')).toBeTruthy();
  expect(screen.queryByText('1 BTC = 9 USDC')).toBeNull();
  expect(screen.queryByText('stale-fee')).toBeNull();
  expect(screen.queryByText('stale-check')).toBeNull();
});

it('keeps the new quote when the same account and asset refresh during a request', async () => {
  const oldQuote = deferred<{ swapIn: string; fillPrice: string }>();
  const newQuote = deferred<{ swapIn: string; fillPrice: string }>();
  const oldConfirmation = deferred<{
    fee: { title: { text: string }; description: { text: string } };
  }>();
  const newConfirmation = deferred<{
    fee: { title: { text: string }; description: { text: string } };
  }>();
  const oldCheck = deferred<{ code: number; message: string }>();
  const newCheck = deferred<{ code: number; data: { result: boolean } }>();
  mockQuote
    .mockReset()
    .mockReturnValueOnce(oldQuote.promise)
    .mockReturnValueOnce(newQuote.promise);
  mockConfirmation
    .mockReset()
    .mockReturnValueOnce(oldConfirmation.promise)
    .mockReturnValueOnce(newConfirmation.promise);
  mockCheckAmount
    .mockReset()
    .mockReturnValueOnce(oldCheck.promise)
    .mockReturnValueOnce(newCheck.promise);
  const props = {
    accountId: 'same-account',
    networkId: 'sol--101',
    providerName: 'kamino',
    accountAddress: 'address-A',
    borrowMarketAddress: 'market',
    borrowReserveAddress: 'debt',
    balance: '10',
    debtBalance: '10',
    decimals: 6,
    price: '1',
    tokenSymbol: 'USDC',
    collateralAssets: collateral,
    onRepayWithCollateralConfirm: jest.fn(),
  };
  const { rerender } = render(<BorrowRepayPosition {...props} />);
  fireEvent.click(screen.getByText('collateral'));
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '1' } });
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1));
  rerender(
    <BorrowRepayPosition
      {...props}
      collateralAssets={[{ ...collateral[0] }]}
    />,
  );
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2));
  await act(async () => {
    newQuote.resolve({ swapIn: '3', fillPrice: '3' });
    newConfirmation.resolve({
      fee: { title: { text: 'fee' }, description: { text: 'current-fee' } },
    });
    newCheck.resolve({ code: 0, data: { result: true } });
    await Promise.all([
      newQuote.promise,
      newConfirmation.promise,
      newCheck.promise,
    ]);
  });
  expect(screen.getByText('1 BTC = 3 USDC')).toBeTruthy();
  expect(screen.getByText('current-fee')).toBeTruthy();
  await act(async () => {
    oldQuote.resolve({ swapIn: '9', fillPrice: '9' });
    oldConfirmation.resolve({
      fee: { title: { text: 'fee' }, description: { text: 'stale-fee' } },
    });
    oldCheck.resolve({ code: 1, message: 'stale-check' });
    await Promise.all([
      oldQuote.promise,
      oldConfirmation.promise,
      oldCheck.promise,
    ]);
  });
  expect(screen.getByText('1 BTC = 3 USDC')).toBeTruthy();
  expect(screen.getByText('current-fee')).toBeTruthy();
  expect(screen.queryByText('1 BTC = 9 USDC')).toBeNull();
  expect(screen.queryByText('stale-fee')).toBeNull();
  expect(screen.queryByText('stale-check')).toBeNull();
});

describe('repay with collateral amount check', () => {
  const props = {
    accountId: 'same-account',
    networkId: 'sol--101',
    providerName: 'kamino',
    accountAddress: 'address-A',
    borrowMarketAddress: 'market',
    borrowReserveAddress: 'debt',
    balance: '10',
    debtBalance: '10',
    decimals: 6,
    price: '1',
    tokenSymbol: 'USDC',
    collateralAssets: collateral,
    onRepayWithCollateralConfirm: jest.fn(),
  };
  const repayButton = () =>
    screen.getByRole('button', { name: ETranslations.defi_repay });
  const renderCollateralRepay = async (check: () => Promise<unknown>) => {
    mockQuote.mockReset().mockResolvedValue({ swapIn: '2', fillPrice: '2' });
    mockConfirmation.mockReset().mockResolvedValue({});
    mockCheckAmount.mockReset().mockImplementation(check);
    render(<BorrowRepayPosition {...props} />);
    fireEvent.click(screen.getByText('collateral'));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1' },
    });
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByText('1 BTC = 2 USDC')).toBeTruthy(),
    );
  };

  it.each([
    { code: 70_018, message: '', checkFails: false },
    {
      code: 70_004,
      message: 'No repay-with-collateral routes available',
      checkFails: false,
    },
    {
      code: 70_004,
      message: 'No repay-with-collateral routes available',
      checkFails: true,
    },
  ])(
    'shows quote failure $code once and recovers (checkFails=$checkFails, OK-70446)',
    async ({ checkFails, ...data }) => {
      // The native bridge keeps the server error fields but strips its data.
      const error = new OneKeyServerApiError({
        code: data.code,
        autoToast: Boolean(data.message),
        httpStatusCode: 200,
        message: getServerApiErrorMessage(data),
      });
      mockQuote
        .mockReset()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ swapIn: '2', fillPrice: '2' });
      mockConfirmation.mockReset().mockResolvedValue({});
      mockCheckAmount
        .mockReset()
        .mockResolvedValue({ code: 0, data: { result: true, alerts: [] } });
      if (checkFails) {
        mockConfirmation.mockRejectedValueOnce(
          new OneKeyServerApiError({
            code: 70_114,
            message: 'Try another collateral asset',
            httpStatusCode: 200,
            autoToast: true,
          }),
        );
        mockCheckAmount.mockRejectedValueOnce(
          new OneKeyServerApiError({
            ...data,
            httpStatusCode: 200,
            autoToast: true,
          }),
        );
      }
      render(<BorrowRepayPosition {...props} />);
      fireEvent.click(screen.getByText('collateral'));
      const input = screen.getByLabelText('amount');
      fireEvent.change(input, { target: { value: '1' } });
      const reason = data.message || ETranslations.defi_action_unavailable__msg;
      expect(await screen.findByText(reason)).toBeTruthy();
      if (checkFails) {
        expect(
          await screen.findByText('Try another collateral asset'),
        ).toBeTruthy();
        expect(screen.getAllByText(reason)).toHaveLength(1);
      }
      expect(error.autoToast).toBe(false);
      expect(screen.queryByText(ETranslations.global_network_error)).toBeNull();
      expect(screen.queryByText('0')).toBeNull();
      expect(repayButton().hasAttribute('disabled')).toBe(true);

      fireEvent.change(input, { target: { value: '2' } });
      expect(screen.queryByText(reason)).toBeNull();
      expect(await screen.findByText('1 BTC = 2 USDC')).toBeTruthy();
      expect(repayButton().hasAttribute('disabled')).toBe(false);
    },
  );

  it('keeps a late quote error out of both the new amount and the global toast', async () => {
    const pending = deferred<void>();
    const data = {
      code: 70_004,
      message: 'No repay-with-collateral routes available',
    };
    const error = new OneKeyServerApiError({
      data,
      ...data,
      autoToast: true,
      httpStatusCode: 200,
    });
    mockQuote
      .mockReset()
      .mockImplementationOnce(async () => {
        await pending.promise;
        throw error;
      })
      .mockResolvedValueOnce({ swapIn: '2', fillPrice: '2' });
    mockConfirmation.mockReset().mockResolvedValue({});
    mockCheckAmount
      .mockReset()
      .mockResolvedValue({ code: 0, data: { result: true, alerts: [] } });
    render(<BorrowRepayPosition {...props} />);
    fireEvent.click(screen.getByText('collateral'));
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '1' } });
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { value: '2' } });
    expect(await screen.findByText('1 BTC = 2 USDC')).toBeTruthy();
    await act(async () => pending.resolve());
    expect(error.autoToast).toBe(false);
    expect(screen.queryByText(data.message)).toBeNull();
    expect(repayButton().hasAttribute('disabled')).toBe(false);
  });

  it('preserves the HTTP 403 notification without using it as a quote', async () => {
    const error = new OneKeyServerApiError({
      code: 403,
      httpStatusCode: 403,
      autoToast: true,
      message: 'Region restricted',
    });
    mockQuote.mockReset().mockRejectedValueOnce(error);
    mockConfirmation.mockReset().mockResolvedValue({});
    mockCheckAmount
      .mockReset()
      .mockResolvedValue({ code: 0, data: { result: true } });
    render(<BorrowRepayPosition {...props} />);
    fireEvent.click(screen.getByText('collateral'));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1' },
    });
    expect(
      await screen.findByText(ETranslations.defi_action_unavailable__msg),
    ).toBeTruthy();
    expect(error.autoToast).toBe(true);
    expect(repayButton().hasAttribute('disabled')).toBe(true);
  });

  it('never shows a zero payment while waiting for the next quote', async () => {
    await renderCollateralRepay(async () => ({
      code: 0,
      data: { result: true, alerts: [] },
    }));
    const pending = deferred<unknown>();
    mockQuote.mockReturnValueOnce(pending.promise);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('1 BTC = 2 USDC')).toBeNull();
    expect(repayButton().hasAttribute('disabled')).toBe(true);
    await act(async () =>
      pending.resolve({ swapIn: '0.00044', fillPrice: '3' }),
    );
    expect(await screen.findByText('0.00044')).toBeTruthy();
    expect(repayButton().hasAttribute('disabled')).toBe(false);
  });

  it('explains a failed preview without discarding a valid quote and recovers', async () => {
    await renderCollateralRepay(async () => ({
      code: 0,
      data: { result: true, alerts: [] },
    }));
    const error = new OneKeyServerApiError({
      code: 70_018,
      message: getServerApiErrorMessage({}),
      httpStatusCode: 200,
      autoToast: true,
    });
    mockConfirmation.mockRejectedValueOnce(error);
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    expect(
      await screen.findByText(ETranslations.defi_action_unavailable__msg),
    ).toBeTruthy();
    expect(screen.getByText('1 BTC = 2 USDC')).toBeTruthy();
    expect(error.autoToast).toBe(false);
    expect(repayButton().hasAttribute('disabled')).toBe(true);
    fireEvent.change(input, { target: { value: '3' } });
    await waitFor(() =>
      expect(repayButton().hasAttribute('disabled')).toBe(false),
    );
    expect(
      screen.queryByText(ETranslations.defi_action_unavailable__msg),
    ).toBeNull();
  });

  it('lets a check that answered yes through', async () => {
    await renderCollateralRepay(async () => ({
      code: 0,
      data: { result: true, alerts: [] },
    }));
    await waitFor(() =>
      expect(repayButton().hasAttribute('disabled')).toBe(false),
    );
  });

  it('holds the repay while the check is out', async () => {
    const check = deferred<unknown>();
    await renderCollateralRepay(() => check.promise);
    expect(repayButton().hasAttribute('disabled')).toBe(true);
    await act(async () => check.resolve({ code: 0, data: { result: true } }));
    expect(repayButton().hasAttribute('disabled')).toBe(false);
  });

  // A success that never says yes used to pass, as did a code Number() reads
  // as 0
  it.each<{ label: string; response: unknown }>([
    { label: 'a success without a result', response: { code: 0, data: {} } },
    { label: 'a success without data', response: { code: 0 } },
    {
      label: 'a result that is not a boolean',
      response: { code: 0, data: { result: 'true' } },
    },
    {
      label: 'a null code',
      response: { code: null, data: { result: true, alerts: [] } },
    },
    {
      label: 'an empty code',
      response: { code: '', data: { result: true, alerts: [] } },
    },
    { label: 'a failure without a reason', response: { code: 1, message: '' } },
  ])('blocks the repay on $label', async ({ response }) => {
    await renderCollateralRepay(async () => response);
    expect(
      await screen.findByText(ETranslations.global_an_error_occurred),
    ).toBeTruthy();
    expect(repayButton().hasAttribute('disabled')).toBe(true);
  });

  it('keeps the reason of a failed check and blocks the repay', async () => {
    await renderCollateralRepay(async () => ({
      code: 1,
      message: 'Collateral too low',
    }));
    expect(await screen.findByText('Collateral too low')).toBeTruthy();
    expect(repayButton().hasAttribute('disabled')).toBe(true);
  });

  it.each([
    { alerts: [] },
    { alerts: [{ type: 'warning', text: { text: '  ' } }] },
  ])(
    'explains a negative check without a readable alert %#',
    async ({ alerts }) => {
      await renderCollateralRepay(async () => ({
        code: 0,
        data: { result: false, alerts },
      }));
      expect(
        await screen.findByText(ETranslations.defi_action_invalid_amount__msg),
      ).toBeTruthy();
      expect(repayButton().hasAttribute('disabled')).toBe(true);
      expect(
        screen.queryByText(ETranslations.global_an_error_occurred),
      ).toBeNull();
    },
  );
});

describe('the amount box title (MANAGE-10)', () => {
  const props = {
    accountId: 'same-account',
    networkId: 'sol--101',
    providerName: 'kamino',
    accountAddress: 'address-A',
    borrowMarketAddress: 'market',
    borrowReserveAddress: 'debt',
    balance: '10',
    debtBalance: '10',
    decimals: 6,
    price: '1',
    tokenSymbol: 'USDC',
    collateralAssets: collateral,
    onRepayWithCollateralConfirm: jest.fn(),
  };

  beforeEach(() => {
    mockManagePosition.mockClear();
    mockQuote.mockReset().mockResolvedValue({ swapIn: '2', fillPrice: '2' });
    mockConfirmation.mockReset().mockResolvedValue({});
    mockCheckAmount
      .mockReset()
      .mockResolvedValue({ code: 0, data: { result: true } });
  });

  it('labels both repay boxes Amount, not the action', () => {
    render(<BorrowRepayPosition {...props} />);
    expect(mockManagePosition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'repay',
        inputTitle: ETranslations.content__amount,
      }),
    );
    fireEvent.click(screen.getByText('collateral'));
    expect(screen.getByTestId('amount-title').textContent).toBe(
      ETranslations.content__amount,
    );
  });

  it("keeps a caller's own title", () => {
    render(<BorrowRepayPosition {...props} inputTitle="Pay back" />);
    expect(mockManagePosition).toHaveBeenLastCalledWith(
      expect.objectContaining({ inputTitle: 'Pay back' }),
    );
    fireEvent.click(screen.getByText('collateral'));
    expect(screen.getByTestId('amount-title').textContent).toBe('Pay back');
  });

  // A loan's one-action window keeps the amount while the wallet is open:
  // the wallet's form gets the word, with collateral to repay from or none
  it.each<[string, typeof collateral]>([
    ['beside the collateral repay', collateral],
    ['alone', []],
  ])('keeps the wallet repay amount %s', (_case, collateralAssets) => {
    render(
      <BorrowRepayPosition
        {...props}
        collateralAssets={collateralAssets}
        preserveSubmittedAmount
      />,
    );
    expect(mockManagePosition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'repay',
        preserveSubmittedAmount: true,
      }),
    );
  });
});

// Repaying from the wallet types on the in-app keypad; this form beside it
// kept the system keyboard, which hid its button from the start (OK-70031)
describe('the keypad under the amount', () => {
  const props = {
    accountId: 'same-account',
    networkId: 'sol--101',
    providerName: 'kamino',
    accountAddress: 'address-A',
    borrowMarketAddress: 'market',
    borrowReserveAddress: 'debt',
    balance: '10',
    debtBalance: '10',
    decimals: 6,
    price: '1',
    tokenSymbol: 'USDC',
    collateralAssets: collateral,
    onRepayWithCollateralConfirm: jest.fn(),
  };
  const initialNative = platformEnv.isNative;
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const amount = () => screen.getByLabelText<HTMLInputElement>('amount');
  const renderCollateralRepay = (isNative: boolean) => {
    platformEnv.isNative = isNative;
    const view = render(<BorrowRepayPosition {...props} />);
    fireEvent.click(screen.getByText('collateral'));
    return view;
  };

  beforeEach(() => {
    mockQuote.mockReset().mockResolvedValue({ swapIn: '2', fillPrice: '2' });
    mockConfirmation.mockReset().mockResolvedValue({});
    mockCheckAmount
      .mockReset()
      .mockResolvedValue({ code: 0, data: { result: true } });
  });
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockActionInline = false;
  });

  it("is the in-app one on native, up from a tap on the amount until it's locked", async () => {
    const { rerender } = renderCollateralRepay(true);
    expect(amount().dataset.inAppKeypad).toBe('true');
    expect(keypad()).toBeNull();

    fireEvent.focus(amount());
    expect(keypad()?.textContent).toContain('10 USDC, 6 decimals');
    fireEvent.click(screen.getByText('25%'));
    expect(amount().value).toBe('2.5');
    // All of it is Max, which keeps every decimal of the debt
    fireEvent.click(screen.getByText('100%'));
    expect(amount().value).toBe('10.000000');

    rerender(<BorrowRepayPosition {...props} isDisabled />);
    expect(keypad()).toBeNull();
    rerender(<BorrowRepayPosition {...props} />);
    expect(keypad()).not.toBeNull();
    fireEvent.blur(amount());
    expect(keypad()).toBeNull();
    await act(async () => undefined);
  });

  it.each([
    { place: 'off native', isNative: false, isInline: false },
    { place: 'where the button stands inline', isNative: true, isInline: true },
  ])('is the system keyboard $place', ({ isNative, isInline }) => {
    mockActionInline = isInline;
    renderCollateralRepay(isNative);
    expect(amount().dataset.inAppKeypad).toBeUndefined();
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
  });

  it('separates primary position rows from secondary rows even when remainingCollateral is empty, and avoids leading dividers without position rows', async () => {
    mockQuote.mockResolvedValue({ swapIn: '', fillPrice: '' });
    mockConfirmation.mockResolvedValue({
      remainingCollateral: {
        title: { text: '' },
        description: { text: '' },
      },
    });

    renderCollateralRepay(false);
    fireEvent.change(amount(), { target: { value: '0.5' } });
    await waitFor(() => expect(mockConfirmation).toHaveBeenCalled());
    // Only Slippage Tolerance is visible (no quoteSummary, no position rows, empty remainingCollateral)
    expect(screen.queryAllByTestId('repay-divider')).toHaveLength(0);

    mockConfirmation.mockResolvedValue({
      remainingCollateral: {
        title: { text: 'Remaining Collateral' },
        description: { text: '8 BTC' },
      },
    });
    fireEvent.change(amount(), { target: { value: '1' } });
    await waitFor(() =>
      expect(screen.getByText('Remaining Collateral')).toBeTruthy(),
    );
    // Still no primary position rows above secondary rows -> no leading divider
    expect(screen.queryAllByTestId('repay-divider')).toHaveLength(0);

    mockConfirmation.mockResolvedValue({
      myBorrow: {
        current: { title: { text: '10 USDC' } },
      },
      remainingCollateral: {
        title: { text: '' },
        description: { text: '' },
      },
    });
    fireEvent.change(amount(), { target: { value: '1.5' } });
    await waitFor(() =>
      expect(screen.getByTestId('collateral-repay-my-borrow')).toBeTruthy(),
    );
    // Primary myBorrow row + secondary Slippage Tolerance row -> exactly one divider between them
    expect(screen.getAllByTestId('repay-divider')).toHaveLength(1);

    mockConfirmation.mockResolvedValue({
      myBorrow: {
        current: { title: { text: '10 USDC' } },
      },
      remainingCollateral: {
        title: { text: 'Remaining Collateral' },
        description: { text: '7 BTC' },
      },
    });
    fireEvent.change(amount(), { target: { value: '2' } });
    await waitFor(() => expect(screen.getByText('7 BTC')).toBeTruthy());
    expect(screen.getAllByTestId('repay-divider')).toHaveLength(1);
  });
});
