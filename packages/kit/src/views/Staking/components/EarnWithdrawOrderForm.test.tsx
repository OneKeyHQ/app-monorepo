/** @jest-environment jsdom */
/* eslint-disable import/first */

import type { ReactNode } from 'react';

const mockWithdraw = jest.fn<
  Promise<boolean>,
  [
    {
      amount: string;
      identity?: string;
      signal?: AbortSignal;
      onSuccess?: (txs: unknown[], result?: { claimableAt?: number }) => void;
    },
  ]
>();
const mockGetWithdrawList = jest.fn<Promise<unknown>, [unknown]>();
const mockDevSettings: {
  enabled: boolean;
  settings?: { earnPhonePhases?: { sheets?: boolean } };
} = { enabled: false };
const mockGetStakingConfigs = jest.fn<Promise<unknown>, [unknown]>();
const mockFormMounts = { current: 0 };
// The list as the page would lay it out: 340 px of it in view, rows of 68 px
// standing 8 px apart, at the scale the window is drawn at
const mockListHeight = { current: 340 };
const mockListScroll = { current: 0 };
const mockWindowScale = { current: 1 };
const MOCK_LIST_TOP = 120;
const MOCK_ROW_HEIGHT = 68;
const MOCK_ROW_PITCH = 76;
const mockScrollTo = jest.fn<void, [{ y: number; animated: boolean }]>(
  ({ y }) => {
    mockListScroll.current = y;
  },
);
const mockRect = (top: number, height: number) =>
  ({ top, height, bottom: top + height }) as DOMRect;
// What the list and its rows gave to hear of their layout and scroll, for a
// test to report them again
const mockRowLayouts: (() => void)[] = [];
const mockListEvents: {
  onLayout?: (height: number) => void;
  onScroll?: (y: number) => void;
} = {};
const mockFormProps: Array<{
  identity?: string;
  balance?: string;
  initialAmount?: string;
  preserveSubmittedAmount?: boolean;
  amountSlot?: ReactNode;
  isDisabled?: boolean;
  onConfirm?: (params: {
    amount: string;
    withdrawAll: boolean;
  }) => Promise<boolean>;
}> = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, string | number>,
    ) => (values?.time ? `${id}:${values.time}` : id),
    formatDate: (date: Date) => date.toISOString().slice(0, 10),
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getWithdrawList: (params: unknown) => mockGetWithdrawList(params),
      getStakingConfigs: (params: unknown) => mockGetStakingConfigs(params),
      fetchTokenAllowance: () => Promise.resolve(undefined),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (method: () => Promise<unknown>) => {
      const [state, setState] = ReactModule.useState<{
        result?: unknown;
        isLoading?: boolean;
      }>({ isLoading: true });
      ReactModule.useEffect(() => {
        let alive = true;
        method().then(
          (result) => {
            if (alive) setState({ result, isLoading: false });
          },
          () => {
            if (alive) setState({ result: undefined, isLoading: false });
          },
        );
        return () => {
          alive = false;
        };
        // Once per mount, as the form's reads are keyed by its props
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { ...state, run: jest.fn() };
    },
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: () => mockWithdraw,
}));
jest.mock('./EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: (props: (typeof mockFormProps)[number]) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      mockFormMounts.current += 1;
    }, []);
    mockFormProps.push(props);
    return (
      <>
        {props.amountSlot}
        <button
          type="button"
          data-testid="withdraw"
          disabled={props.isDisabled}
          onClick={() => {
            void props.onConfirm?.({
              amount: props.initialAmount ?? '0',
              withdrawAll: false,
            });
          }}
        >
          withdraw
        </button>
      </>
    );
  },
}));
jest.mock('@onekeyhq/components', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  type IMockLayout = (event: {
    nativeEvent: { layout: { y: number; height: number } };
  }) => void;
  const Box = ({
    children,
    testID,
    role,
    onPress,
    onLayout,
    'aria-checked': ariaChecked,
    'aria-disabled': ariaDisabled,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
    onLayout?: IMockLayout;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
  }) => {
    const ref = ReactModule.useRef<HTMLDivElement>(null);
    ReactModule.useEffect(() => {
      const node = ref.current;
      if (role !== 'radio' || !node?.parentElement) return;
      const top = () =>
        Array.prototype.indexOf.call(node.parentElement?.children, node) *
        MOCK_ROW_PITCH;
      node.getBoundingClientRect = () =>
        mockRect(
          MOCK_LIST_TOP +
            (top() - mockListScroll.current) * mockWindowScale.current,
          MOCK_ROW_HEIGHT * mockWindowScale.current,
        );
      if (onLayout) {
        const report = () =>
          onLayout({
            nativeEvent: { layout: { y: top(), height: MOCK_ROW_HEIGHT } },
          });
        mockRowLayouts.push(report);
        report();
      }
      // Laid out once, as it mounts
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return ReactModule.createElement(
      'div',
      {
        ref,
        'data-testid': testID,
        role,
        'aria-checked': ariaChecked,
        'aria-disabled': ariaDisabled,
        onClick: onPress,
      },
      children,
    );
  };
  const ScrollView = ReactModule.forwardRef(
    (
      {
        children,
        testID,
        maxHeight,
        onLayout,
        onScroll,
      }: {
        children?: ReactNode;
        testID?: string;
        maxHeight?: number;
        onLayout?: IMockLayout;
        onScroll?: (event: {
          nativeEvent: { contentOffset: { y: number } };
        }) => void;
      },
      ref: React.ForwardedRef<{
        scrollTo: typeof mockScrollTo;
        getScrollableNode: () => HTMLDivElement | null;
      }>,
    ) => {
      const nodeRef = ReactModule.useRef<HTMLDivElement>(null);
      // One handle a mount, given again as the list renders, as the
      // components' ScrollView gives its instance
      const handle = ReactModule.useMemo(
        () => ({
          scrollTo: mockScrollTo,
          getScrollableNode: () => nodeRef.current,
        }),
        [],
      );
      ReactModule.useImperativeHandle(ref, () => handle);
      ReactModule.useEffect(() => {
        // A list mounts at its top
        mockListScroll.current = 0;
        const node = nodeRef.current;
        if (node) {
          Object.defineProperties(node, {
            scrollTop: { get: () => mockListScroll.current },
            offsetHeight: { get: () => mockListHeight.current },
          });
          node.getBoundingClientRect = () =>
            mockRect(
              MOCK_LIST_TOP,
              mockListHeight.current * mockWindowScale.current,
            );
        }
        mockListEvents.onLayout = (height) =>
          onLayout?.({ nativeEvent: { layout: { y: 0, height } } });
        mockListEvents.onScroll = (y) => {
          mockListScroll.current = y;
          onScroll?.({ nativeEvent: { contentOffset: { y } } });
        };
        mockListEvents.onLayout(mockListHeight.current);
        // Laid out once, as it mounts
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div ref={nodeRef} data-testid={testID} data-max-height={maxHeight}>
          {children}
        </div>
      );
    },
  );
  ScrollView.displayName = 'ScrollView';
  const Text = ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  );
  const Badge = Object.assign(Text, { Text });
  return {
    Badge,
    Button: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Empty: ({ title }: { title?: string }) => <p>{title}</p>,
    Icon: ({ name }: { name: string }) => <i data-testid={name} />,
    NumberSizeableText: Text,
    ScrollView,
    SizableText: Text,
    Skeleton: () => null,
    XStack: Box,
    YStack: Box,
  };
});

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IClaimableListItem,
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import {
  EarnWithdrawOrderForm,
  WITHDRAW_ORDERS_MAX_HEIGHT,
} from './EarnWithdrawOrderForm';
import {
  isWithdrawOrderInWindow,
  useWithdrawOrderInWindow,
} from './EarnWithdrawOrderForm.utils';

const protocolInfo = {
  provider: 'Everstake',
  providerDetail: { name: 'Everstake', logoURI: '' },
  networkId: 'sol--101',
  symbol: 'SOL',
  vault: '',
  stakeTag: 'tag',
  earnAccount: {
    accountId: 'account-1',
    networkId: 'sol--101',
    accountAddress: 'sol-address',
  },
} as unknown as IProtocolInfo;
const tokenInfo = {
  token: { symbol: 'SOL', decimals: 9, logoURI: '', address: '' },
  price: '100',
  balanceParsed: '0',
} as unknown as IEarnTokenInfo;

const activating: IClaimableListItem = {
  id: 'stake-activating',
  amount: '1',
  extra: { activatesAt: 1_800_000_000_000 },
};
const pending: IClaimableListItem = {
  id: 'stake-pending',
  amount: '2',
  isPending: true,
};
const first: IClaimableListItem = {
  id: 'stake-first',
  amount: '3',
  fiatValue: '300',
};
const second: IClaimableListItem = {
  id: 'stake-second',
  amount: '4',
  fiatValue: '400',
};

// Without the stake rows the form gets in its amount box's place: a React
// tree is no value to compare, and Jest cannot print one in a failed match
const lastForm = () => {
  const last = mockFormProps[mockFormProps.length - 1];
  if (!last) return undefined;
  const { amountSlot, ...props } = last;
  return { ...props, listsStakesInPlace: amountSlot !== undefined };
};

function renderForm(
  items: IClaimableListItem[],
  onDone = jest.fn(),
  config: { allowPartialWithdraw?: boolean } = {},
) {
  mockGetWithdrawList.mockResolvedValue({
    token: { symbol: 'SOL', logoURI: '' },
    items,
  });
  mockGetStakingConfigs.mockResolvedValue(config);
  render(
    <EarnWithdrawOrderForm
      accountId="account-1"
      networkId="sol--101"
      protocolInfo={protocolInfo}
      tokenInfo={tokenInfo}
      onDone={onDone}
    />,
  );
  return onDone;
}

const originalIsNative = platformEnv.isNative;
afterAll(() => {
  platformEnv.isNative = originalIsNative;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFormProps.length = 0;
  mockFormMounts.current = 0;
  mockListHeight.current = 340;
  mockListScroll.current = 0;
  mockWindowScale.current = 1;
  mockRowLayouts.length = 0;
  platformEnv.isNative = false;
  mockWithdraw.mockImplementation(async ({ onSuccess }) => {
    onSuccess?.([], { claimableAt: 1_900_000_000_000 });
    return true;
  });
});

describe('EarnWithdrawOrderForm (STAKE-03)', () => {
  it('lists every stake, picks the first that can leave and withdraws it', async () => {
    const onDone = renderForm([activating, pending, first, second]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(4),
    );
    expect(mockGetWithdrawList).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account-1',
        networkId: 'sol--101',
        symbol: 'SOL',
        provider: 'Everstake',
      }),
    );
    const rows = screen.getAllByTestId('earn-withdraw-order-row');
    expect(rows[2].getAttribute('aria-checked')).toBe('true');
    // The activating stake shows the day it starts earning instead of a pick
    expect(
      screen.getByText('perp_unifold_estimated_time__value:2027-01-15'),
    ).toBeTruthy();
    expect(lastForm()).toEqual(
      expect.objectContaining({
        identity: 'stake-first',
        balance: '3',
        initialAmount: '3',
        preserveSubmittedAmount: true,
        isDisabled: false,
        // D397: the stakes stand where the amount box stands
        listsStakesInPlace: true,
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('withdraw'));
    });
    expect(mockWithdraw).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '3',
        identity: 'stake-first',
        provider: 'Everstake',
        symbol: 'SOL',
      }),
    );
    expect(onDone).toHaveBeenCalledWith({
      amount: '3',
      claimableAt: 1_900_000_000_000,
    });
  });

  it('moves the withdrawal to the stake picked, never to one that cannot leave', async () => {
    renderForm([activating, pending, first, second]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(4),
    );
    const rows = screen.getAllByTestId('earn-withdraw-order-row');
    fireEvent.click(rows[0]);
    fireEvent.click(rows[1]);
    expect(lastForm()?.identity).toBe('stake-first');
    fireEvent.click(rows[3]);
    expect(lastForm()).toEqual(
      expect.objectContaining({
        identity: 'stake-second',
        balance: '4',
        initialAmount: '4',
      }),
    );
  });

  // OK-69809: each pick opened a new form, so the button went grey and the
  // fee left with every pick, and the list in the form lost its place
  it('keeps one form through the picks: the stake picked is handed to it', async () => {
    renderForm([first, second]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(2),
    );
    expect(lastForm()?.identity).toBe('stake-first');
    expect(mockFormMounts.current).toBe(1);

    const rows = screen.getAllByTestId('earn-withdraw-order-row');
    fireEvent.click(rows[1]);
    expect(lastForm()).toEqual(
      expect.objectContaining({
        identity: 'stake-second',
        balance: '4',
        initialAmount: '4',
      }),
    );
    fireEvent.click(rows[0]);
    expect(lastForm()?.identity).toBe('stake-first');
    expect(mockFormMounts.current).toBe(1);
    // The rows are the same rows too: the list keeps its scroll
    expect(screen.getAllByTestId('earn-withdraw-order-row')[1]).toBe(rows[1]);
  });

  // A withdrawal being prepared is for the stake it was pressed for. Picking
  // another stake left it running, and its confirmation opened over the
  // stake then picked
  it('ends a withdrawal still being prepared when another stake is picked', async () => {
    let endPreparing: (started: boolean) => void = () => undefined;
    mockWithdraw.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          endPreparing = resolve;
        }),
    );
    renderForm([first, second]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(2),
    );
    const rows = screen.getAllByTestId('earn-withdraw-order-row');
    await act(async () => {
      fireEvent.click(screen.getByTestId('withdraw'));
    });
    const signal = mockWithdraw.mock.calls[0][0].signal;
    expect(signal?.aborted).toBe(false);

    // The stake already picked, pressed again, is the same withdrawal
    fireEvent.click(rows[0]);
    expect(signal?.aborted).toBe(false);

    fireEvent.click(rows[1]);
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      endPreparing(false);
    });
  });

  it('leaves a withdrawal whose confirmation has opened when another stake is picked', async () => {
    // Handed to its confirmation, not yet sent
    mockWithdraw.mockImplementationOnce(async () => true);
    renderForm([first, second]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(2),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('withdraw'));
    });
    const signal = mockWithdraw.mock.calls[0][0].signal;

    fireEvent.click(screen.getAllByTestId('earn-withdraw-order-row')[1]);
    expect(signal?.aborted).toBe(false);
  });

  // OK-69217, OK-69810: every stake stood in the form's own height, pushing
  // what the picked one brings, and on a page the button, out of view
  it('lists the stakes in a height of their own, however many there are', async () => {
    const many = Array.from({ length: 23 }, (_, index) => ({
      ...first,
      id: `stake-${index}`,
    }));
    renderForm(many);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(23),
    );
    const list = screen.getByTestId('earn-withdraw-orders-scroll');
    expect(list.getAttribute('data-max-height')).toBe(
      String(WITHDRAW_ORDERS_MAX_HEIGHT),
    );
    expect(
      list.contains(screen.getAllByTestId('earn-withdraw-order-row')[22]),
    ).toBe(true);
    // The first stake is picked and in view: nothing scrolls
    expect(mockScrollTo).not.toHaveBeenCalled();
  });

  describe('the picked stake in the list', () => {
    const waiting = Array.from({ length: 6 }, (_, index) => ({
      ...activating,
      id: `stake-activating-${index}`,
    }));
    const rowFoot = (index: number) => index * MOCK_ROW_PITCH + MOCK_ROW_HEIGHT;
    const openList = async () => {
      renderForm([...waiting, first, second]);
      await waitFor(() =>
        expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(
          8,
        ),
      );
      return screen.getAllByTestId('earn-withdraw-order-row');
    };

    it.each([
      { name: 'the web', isNative: false },
      { name: 'native', isNative: true },
    ])('is brought in by the least scroll on $name', async ({ isNative }) => {
      platformEnv.isNative = isNative;
      const rows = await openList();
      // The first that can leave stands under six that can't: its foot comes
      // to the list's foot, without motion as the list opens
      expect(mockScrollTo).toHaveBeenCalledTimes(1);
      expect(mockScrollTo).toHaveBeenLastCalledWith({
        y: rowFoot(6) - mockListHeight.current,
        animated: false,
      });

      // A press on the next row, cut by the list's foot, slides it in whole
      fireEvent.click(rows[7]);
      expect(mockScrollTo).toHaveBeenCalledTimes(2);
      expect(mockScrollTo).toHaveBeenLastCalledWith({
        y: rowFoot(7) - mockListHeight.current,
        animated: true,
      });

      // A row already in view stays where it is
      fireEvent.click(rows[6]);
      expect(mockScrollTo).toHaveBeenCalledTimes(2);
    });

    // The list followed its rows' layout, which the web reports again as the
    // list scrolls: scrolled away from the pick, it came straight back
    it.each([
      { name: 'the web', isNative: false },
      { name: 'native', isNative: true },
    ])('stays where it is scrolled by hand on $name', async ({ isNative }) => {
      platformEnv.isNative = isNative;
      await openList();
      expect(mockScrollTo).toHaveBeenCalledTimes(1);
      // On the web the rows are not followed at all
      expect(mockRowLayouts.length > 0).toBe(isNative);

      // Scrolled back to the top: the pick is out of view under the list.
      // Then everything reports its layout again
      act(() => {
        mockListEvents.onScroll?.(0);
        mockRowLayouts.forEach((report) => report());
        mockListEvents.onLayout?.(mockListHeight.current);
      });
      expect(mockScrollTo).toHaveBeenCalledTimes(1);
    });

    // A list that mounts again stands at its top: terms that came late move
    // it over the amount box, and its pick is brought in again, once
    it.each([
      { name: 'the web', isNative: false },
      { name: 'native', isNative: true },
    ])(
      'is brought into a list that mounts again on $name',
      async ({ isNative }) => {
        platformEnv.isNative = isNative;
        let lateTerms!: (config: { allowPartialWithdraw: boolean }) => void;
        mockGetStakingConfigs.mockReturnValueOnce(
          new Promise((resolve) => {
            lateTerms = resolve;
          }),
        );
        await openList();
        expect(mockScrollTo).toHaveBeenCalledTimes(1);

        await act(async () => {
          lateTerms({ allowPartialWithdraw: true });
        });
        expect(lastForm()?.listsStakesInPlace).toBe(false);
        expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(
          8,
        );
        expect(mockScrollTo).toHaveBeenCalledTimes(2);
        expect(mockScrollTo).toHaveBeenLastCalledWith({
          y: rowFoot(6) - mockListHeight.current,
          animated: false,
        });

        // Scrolled by hand after it, the list stays where it is put
        act(() => {
          mockListEvents.onScroll?.(0);
          mockRowLayouts.slice(-8).forEach((report) => report());
          mockListEvents.onLayout?.(mockListHeight.current);
        });
        expect(mockScrollTo).toHaveBeenCalledTimes(2);
      },
    );

    it('measures a window still opening at its scale', async () => {
      mockWindowScale.current = 0.95;
      await openList();
      expect(mockScrollTo).toHaveBeenCalledTimes(1);
      const [{ y, animated }] = mockScrollTo.mock.calls[0];
      expect(y).toBeCloseTo(rowFoot(6) - mockListHeight.current, 5);
      expect(animated).toBe(false);
    });

    it.each([
      { name: 'the web', isNative: false },
      { name: 'native', isNative: true },
    ])(
      'waits on $name for a list that is not laid out yet',
      async ({ isNative }) => {
        platformEnv.isNative = isNative;
        mockListHeight.current = 0;
        await openList();
        expect(mockScrollTo).not.toHaveBeenCalled();

        mockListHeight.current = 340;
        act(() => mockListEvents.onLayout?.(340));
        expect(mockScrollTo).toHaveBeenCalledTimes(1);
        expect(mockScrollTo).toHaveBeenLastCalledWith({
          y: rowFoot(6) - 340,
          animated: false,
        });
      },
    );
  });

  // B3: a day in seconds, not ms, would read as January 1970
  it('names no day for an activating stake whose date is not in ms', async () => {
    renderForm([
      { ...activating, extra: { activatesAt: 1_800_000_000 } },
      first,
    ]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(2),
    );
    expect(screen.getByText('earn.pending_activation')).toBeTruthy();
    expect(screen.queryByText(/perp_unifold_estimated_time__value/)).toBeNull();
  });

  it('holds the button while no stake can leave', async () => {
    renderForm([activating, pending]);
    await waitFor(() =>
      expect(screen.getAllByTestId('earn-withdraw-order-row')).toHaveLength(2),
    );
    expect(lastForm()).toEqual(
      expect.objectContaining({ identity: undefined, isDisabled: true }),
    );
  });

  it('offers a retry when the stakes cannot be read, with the button held', async () => {
    mockGetWithdrawList.mockRejectedValue(new Error('offline'));
    mockGetStakingConfigs.mockResolvedValue({});
    render(
      <EarnWithdrawOrderForm
        accountId="account-1"
        networkId="sol--101"
        protocolInfo={protocolInfo}
        tokenInfo={tokenInfo}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('earn-withdraw-orders-retry')).toBeTruthy(),
    );
    expect(lastForm()?.isDisabled).toBe(true);
  });

  it('lets a stake leave in part where the protocol allows it', async () => {
    renderForm([first], jest.fn(), { allowPartialWithdraw: true });
    await waitFor(() =>
      expect(lastForm()).toEqual(
        expect.objectContaining({
          identity: 'stake-first',
          balance: '3',
          initialAmount: undefined,
          preserveSubmittedAmount: false,
          // A partial withdrawal keeps the amount box, under the stakes
          listsStakesInPlace: false,
        }),
      ),
    );
  });
});

describe('isWithdrawOrderInWindow', () => {
  it('lists the stakes in the window for a standard per-stake provider off native', () => {
    expect(isWithdrawOrderInWindow('Everstake')).toBe(true);
    expect(isWithdrawOrderInWindow('Stakefish')).toBe(true);
  });

  it("keeps Babylon's early withdrawal and native on their own pages", () => {
    expect(isWithdrawOrderInWindow('Babylon')).toBe(false);
    platformEnv.isNative = true;
    expect(isWithdrawOrderInWindow('Everstake')).toBe(false);
  });

  // P252: the phone's withdraw sheet lists them too; Babylon keeps its pages
  it("lists them in the phone's withdraw sheet once it ships", () => {
    platformEnv.isNative = true;
    expect(isWithdrawOrderInWindow('Everstake', true)).toBe(true);
    expect(isWithdrawOrderInWindow('Stakefish', true)).toBe(true);
    expect(isWithdrawOrderInWindow('Babylon', true)).toBe(false);
  });
});

describe('useWithdrawOrderInWindow', () => {
  afterEach(() => {
    mockDevSettings.enabled = false;
    mockDevSettings.settings = undefined;
  });

  it("keeps native on the order picker while the phone's sheets are off", () => {
    platformEnv.isNative = true;
    mockDevSettings.enabled = true;
    mockDevSettings.settings = { earnPhonePhases: { sheets: false } };
    const { result } = renderHook(() => useWithdrawOrderInWindow());
    expect(result.current('Everstake')).toBe(false);
  });

  it('lists the stakes on native once dev settings turn the sheets on', () => {
    platformEnv.isNative = true;
    mockDevSettings.enabled = true;
    mockDevSettings.settings = { earnPhonePhases: { sheets: true } };
    const { result } = renderHook(() => useWithdrawOrderInWindow());
    expect(result.current('Everstake')).toBe(true);
    expect(result.current('Babylon')).toBe(false);
  });

  it('lists them off native on wide screens whatever the phase', () => {
    platformEnv.isNative = false;
    const { result } = renderHook(() => useWithdrawOrderInWindow());
    expect(result.current('Stakefish')).toBe(true);
  });

  it('keeps narrow web (< 768 px) on the order picker until sheets are on', () => {
    platformEnv.isNative = false;
    const originalMatchMedia = globalThis.matchMedia;
    globalThis.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 767px)',
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
    try {
      const offHook = renderHook(() => useWithdrawOrderInWindow());
      expect(offHook.result.current('Stakefish')).toBe(false);
      offHook.unmount();

      mockDevSettings.enabled = true;
      mockDevSettings.settings = { earnPhonePhases: { sheets: true } };
      const onHook = renderHook(() => useWithdrawOrderInWindow());
      expect(onHook.result.current('Stakefish')).toBe(true);
    } finally {
      globalThis.matchMedia = originalMatchMedia;
    }
  });
});
