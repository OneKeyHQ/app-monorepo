/** @jest-environment jsdom */
/* eslint-disable import/first */

import type { ReactNode } from 'react';

const mockWithdraw = jest.fn<
  Promise<boolean>,
  [
    {
      amount: string;
      identity?: string;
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
const mockFormProps: Array<{
  identity?: string;
  balance?: string;
  initialAmount?: string;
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
  const Box = ({
    children,
    testID,
    role,
    onPress,
    'aria-checked': ariaChecked,
    'aria-disabled': ariaDisabled,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
  }) =>
    ReactModule.createElement(
      'div',
      {
        'data-testid': testID,
        role,
        'aria-checked': ariaChecked,
        'aria-disabled': ariaDisabled,
        onClick: onPress,
      },
      children,
    );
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

import { EarnWithdrawOrderForm } from './EarnWithdrawOrderForm';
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
