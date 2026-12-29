/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import type { ILocalWalletAccountBalance } from '@onekeyhq/kit-bg/src/vaults/localWallet/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { SwapTestIDs } from '../testIDs';

import { useSwapXmrBalanceDetails } from './useSwapXmrBalanceDetails';

const mockGetBalance = jest.fn<
  Promise<ILocalWalletAccountBalance | null>,
  [{ networkId: string; accountId: string }]
>();
const mockShowDialog = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/components', () => ({
  Keyboard: { dismissWithDelay: jest.fn() },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePrivacyChain: {
      getLocalWalletAccountBalance: (params: {
        networkId: string;
        accountId: string;
      }) => mockGetBalance(params),
    },
  },
}));
// The real hook waits for a focused navigation route. This stand-in reads on
// mount and whenever a dependency changes, as the real one does once focused.
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(method: () => Promise<T>, deps: unknown[]) => {
      const [result, setResult] = react.useState<T | undefined>();
      const methodRef = react.useRef(method);
      methodRef.current = method;
      const run = react.useCallback(async () => {
        setResult(await methodRef.current());
      }, []);
      react.useEffect(() => {
        void run();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result, run };
    },
  };
});
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/BalanceDetailsDialog',
  () => ({
    showBalanceDetailsDialog: (params: unknown) => mockShowDialog(params),
  }),
);

const account = { networkId: 'xmr--0', accountId: 'fixture-account' };
// The row shows spendable XMR; the wallet total is 0.33880113.
const spendableShown = '0.23541174';
const totalShown = '0.33880113';
const partlyUnavailable: ILocalWalletAccountBalance = {
  total: '338801130000',
  spendable: '235411740000',
  pools: [],
};
const unlocked: ILocalWalletAccountBalance = {
  total: '338801130000',
  spendable: '338801130000',
  pools: [],
};

function renderDetails(
  initialProps: Parameters<typeof useSwapXmrBalanceDetails>[0] = {
    enabled: true,
    ...account,
    balance: spendableShown,
  },
) {
  return renderHook((props) => useSwapXmrBalanceDetails(props), {
    initialProps,
    wrapper: ({ children }: { children: ReactNode }) => (
      <IntlProvider locale="en">
        <>{children}</>
      </IntlProvider>
    ),
  });
}

beforeEach(() => {
  mockGetBalance.mockReset();
  mockShowDialog.mockReset();
});

describe('useSwapXmrBalanceDetails', () => {
  it('opens the wallet balance details while the row shows less than the wallet total', async () => {
    mockGetBalance.mockResolvedValue(partlyUnavailable);
    const { result } = renderDetails();
    await waitFor(() => expect(result.current).toBeDefined());
    expect(result.current?.testID).toBe(SwapTestIDs.balanceDetailsButton);

    act(() => result.current?.onPress());

    expect(mockGetBalance).toHaveBeenCalledWith(account);
    expect(mockShowDialog).toHaveBeenCalledTimes(1);
    expect(mockShowDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        ...account,
        mergeDeriveAssetsEnabled: false,
      }),
    );
  });

  it('offers nothing while the row shows the whole wallet total', async () => {
    mockGetBalance.mockResolvedValue(unlocked);
    const { result } = renderDetails({
      enabled: true,
      ...account,
      balance: totalShown,
    });
    await waitFor(() => expect(mockGetBalance).toHaveBeenCalledTimes(1));
    await act(async () => {});

    expect(result.current).toBeUndefined();
  });

  it('does not read the balance while disabled', async () => {
    mockGetBalance.mockResolvedValue(partlyUnavailable);
    const { result } = renderDetails({
      enabled: false,
      ...account,
      balance: spendableShown,
    });
    await act(async () => {});

    expect(mockGetBalance).not.toHaveBeenCalled();
    expect(result.current).toBeUndefined();
  });

  it('withholds the previous account answer until the new account has its own', async () => {
    mockGetBalance.mockResolvedValueOnce(partlyUnavailable);
    const { result, rerender } = renderDetails();
    await waitFor(() => expect(result.current).toBeDefined());

    let resolveNext: (balance: ILocalWalletAccountBalance) => void = () => {};
    mockGetBalance.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveNext = resolve;
      }),
    );
    rerender({
      enabled: true,
      ...account,
      accountId: 'other-account',
      balance: spendableShown,
    });
    expect(result.current).toBeUndefined();

    await act(async () => resolveNext(partlyUnavailable));
    expect(result.current).toBeDefined();
  });

  it('stays until the row catches up with funds that just unlocked', async () => {
    // The wallet already reports everything spendable; the row still shows
    // the figure from before the unlock.
    mockGetBalance.mockResolvedValue(unlocked);
    const { result, rerender } = renderDetails();
    await waitFor(() => expect(result.current).toBeDefined());

    rerender({ enabled: true, ...account, balance: totalShown });

    expect(result.current).toBeUndefined();
    expect(mockGetBalance).toHaveBeenCalledTimes(1);
  });

  it('reads again when a new balance lands for this account only', async () => {
    mockGetBalance.mockResolvedValue({
      total: '235411740000',
      spendable: '235411740000',
      pools: [],
    });
    const { result } = renderDetails();
    await waitFor(() => expect(mockGetBalance).toHaveBeenCalledTimes(1));
    await act(async () => {});

    mockGetBalance.mockResolvedValue(partlyUnavailable);
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
        ...account,
        accountId: 'other-account',
      });
    });
    await act(async () => {});
    expect(mockGetBalance).toHaveBeenCalledTimes(1);
    expect(result.current).toBeUndefined();

    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, account);
    });
    await waitFor(() => expect(result.current).toBeDefined());
    expect(mockGetBalance).toHaveBeenCalledTimes(2);
  });
});
