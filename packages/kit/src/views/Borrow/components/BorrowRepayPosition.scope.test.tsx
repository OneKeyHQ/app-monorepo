/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { BorrowRepayPosition } from './BorrowRepayPosition';

const mockQuote = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockConfirmation = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockCheckAmount = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
const mockManagePosition = jest.fn<void, [Record<string, unknown>]>();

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
    Divider: Box,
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
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({ useAmountInputFocus: () => ({}) }),
);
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
    }: {
      title: string;
      value: string;
      onChange: (value: string) => void;
    }) => (
      <div>
        <span data-testid="amount-title">{title}</span>
        <input
          aria-label="amount"
          value={value}
          onChange={(event) => onChange(event.target.value)}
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
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
  }: {
    confirmText: string;
    confirmButtonProps: { onPress?: () => void; disabled?: boolean };
  }) => (
    <button
      type="button"
      disabled={confirmButtonProps.disabled}
      onClick={confirmButtonProps.onPress}
    >
      {confirmText}
    </button>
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
    setAmountValue,
  }: {
    setAmountValue: (v: string) => void;
  }) => ({ onChangeAmountValue: setAmountValue }),
}));
jest.mock('./ManagePosition/hooks/useTokenSelector', () => ({
  useTokenSelector: () => ({}),
}));
jest.mock(
  './ManagePosition/modules/InfoDisplaySection/HealthFactorInfo',
  () => ({ HealthFactorInfo: () => null }),
);
jest.mock('./ManagePosition/modules/InfoDisplaySection/PositionInfo', () => ({
  PositionInfo: () => null,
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

  it('blocks the repay when the check answers no', async () => {
    await renderCollateralRepay(async () => ({
      code: 0,
      data: { result: false, alerts: [] },
    }));
    await act(async () => undefined);
    expect(repayButton().hasAttribute('disabled')).toBe(true);
    expect(
      screen.queryByText(ETranslations.global_an_error_occurred),
    ).toBeNull();
  });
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
