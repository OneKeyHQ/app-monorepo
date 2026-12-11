/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import {
  EARN_GUIDE_VAULT,
  deriveGuideFlow,
  getDesktopGuideScope,
} from './earnGuide.utils';
import {
  getExternalGuideScopeSnapshot,
  verifyExternalGuideScope,
} from './externalGuideScopeRegistry';
import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope';
import { useEarnFloatingGuideActions as useRealEarnFloatingGuideActions } from './useEarnFloatingGuideActions';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';

import type { IEarnGuide, IEarnGuideLive } from './earnGuideStore';
import type { IUseEarnWaysParams } from '../EarnWaysRow/useEarnWays';

// The hook keeps what the guide's window reads (GUIDE-08, GUIDE-09): the fee
// step's ETH, the sponsorship read and the account Pay with reads. The USDC
// reads, the offers and the Buy/Receive/Bridge builders went with the panel
const testSelectorGuard = {
  isCurrent: () => true,
  isOwnerCurrent: () => true,
};
function useEarnFloatingGuideActions(
  args: Omit<
    Parameters<typeof useRealEarnFloatingGuideActions>[0],
    'selectorGuard'
  >,
) {
  return useRealEarnFloatingGuideActions({
    ...args,
    selectorGuard: testSelectorGuard,
  });
}

const mockSelectorStore = createStore();
const mockNative = jest.fn();
const mockGas = jest.fn();
const mockGetEarnAccount = jest.fn();
const mockSponsor = jest.fn();
const mockCustomRpc = jest.fn();
let mockUseGasAccountByDefault: boolean | undefined;
const mockUseEarnWays = jest.fn();
let mockActiveIndexedOverride: string | undefined;
const mockSelection = {
  indexedAccountId: 'a' as string | undefined,
  othersWalletAccountId: undefined as string | undefined,
};
let mockAccount = {
  walletId: 'wallet',
  accountId: 'account-a',
  accountAddress: '0xaaaa',
  account: { id: 'account-a' },
};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      getNativeToken: (...args: unknown[]): unknown =>
        mockNative(...args) as unknown,
    },
    serviceStaking: {
      getEarnAccount: (...args: unknown[]): unknown =>
        mockGetEarnAccount(...args) as unknown,
      getSponsorEligibility: (...args: unknown[]): unknown =>
        mockSponsor(...args) as unknown,
    },
    serviceCustomRpc: {
      getCustomRpcForNetwork: (...args: unknown[]): unknown =>
        mockCustomRpc(...args) as unknown,
    },
    serviceAccountProfile: {
      fetchAccountNativeBalance: (...args: unknown[]): unknown =>
        mockGas(...args) as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsPersistAtom: () => [
    { useGasAccountByDefault: mockUseGasAccountByDefault },
  ],
}));
jest.mock('@onekeyhq/components', () => ({ Toast: { error: jest.fn() } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'error' }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockSelectorStore }),
  useActiveAccount: () => ({
    activeAccount: {
      ready: true,
      wallet: { id: 'wallet' },
      account: {
        id: mockAccount.accountId,
        address: mockAccount.accountAddress,
      },
      indexedAccount: {
        id: mockActiveIndexedOverride ?? mockSelection.indexedAccountId,
      },
      vaultSettings: { disabledSwapAction: false },
    },
  }),
  useSelectedAccount: () => ({ selectedAccount: mockSelection }),
}));
jest.mock('../../../Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: ({ networkId }: { networkId?: string }) => ({
    earnAccount: networkId ? mockAccount : undefined,
    isLoading: false,
  }),
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    setPolledGas: jest.fn(),
    setSponsor: jest.fn(),
  },
}));
// The ways row has its own tests: here only what the guide asks of it
jest.mock('../EarnWaysRow/useEarnWays', () => ({
  useEarnWays: (params: unknown): unknown => mockUseEarnWays(params) as unknown,
}));
const lastWaysParams = () =>
  mockUseEarnWays.mock.calls.at(-1)?.[0] as IUseEarnWaysParams;

const liveOf = (scope: string): IEarnGuideLive => ({
  scope,
  hasWallet: true,
  isWatching: false,
  hasPositions: false,
  isLoading: false,
  hasGas: true,
});
const guide: IEarnGuide = {
  scope: 'a',
  saved: { started: true, feeStep: true },
  flow: deriveGuideFlow({ feeStep: true, hasGas: true, hasPositions: false }),
  hasGas: true,
  isShown: true,
  isCollapsed: false,
  isCardOpen: false,
  live: liveOf('a'),
};
const guideFor = (scope: string): IEarnGuide => ({
  ...guide,
  scope,
  live: liveOf(scope),
});
const ethToken = {
  name: 'Ethereum',
  symbol: 'ETH',
  address: '',
  decimals: 18,
  isNative: true,
  networkId: 'evm--8453',
};
const feeGuide = (hasGas: boolean, polledGas?: number): IEarnGuide => ({
  ...guide,
  hasGas,
  polledGas,
  flow: deriveGuideFlow({ feeStep: true, hasGas, hasPositions: false }),
});
const guideStore = () =>
  (
    jest.requireMock('./earnGuideStore') as {
      earnGuideStore: { setPolledGas: jest.Mock; setSponsor: jest.Mock };
    }
  ).earnGuideStore;
const EXTERNAL = 'external--eth--injected--example';
const ADDRESS_A = '0x1111111111111111111111111111111111111111';
const ADDRESS_B = '0x2222222222222222222222222222222222222222';
const externalGuide = (address: string) =>
  guideFor(
    getDesktopGuideScope({
      accountId: EXTERNAL,
      baseAccountId: EXTERNAL,
      baseAddress: address,
    }).scope,
  );
const selectExternal = (address: string) => {
  mockSelection.indexedAccountId = undefined;
  mockSelection.othersWalletAccountId = EXTERNAL;
  mockAccount = {
    ...mockAccount,
    accountId: EXTERNAL,
    accountAddress: address,
    account: { id: EXTERNAL },
  };
};

beforeEach(() => {
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet',
      indexedAccountId: 'a',
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet: {
        id: 'wallet',
        name: 'wallet',
        type: 'hd',
        backuped: true,
        accounts: [],
        nextIds: {},
        walletNo: 0,
      },
      indexedAccount: {
        id: 'a',
        name: 'a',
        walletId: 'wallet',
        index: 0,
        idHash: 'a',
      },
    },
  });
  mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
  mockSelection.indexedAccountId = 'a';
  mockSelection.othersWalletAccountId = undefined;
  mockActiveIndexedOverride = undefined;
  mockAccount = {
    walletId: 'wallet',
    accountId: 'account-a',
    accountAddress: '0xaaaa',
    account: { id: 'account-a' },
  };
  mockNative.mockReset().mockResolvedValue(null);
  mockGas.mockReset();
  mockGetEarnAccount.mockReset();
  mockSponsor.mockReset().mockResolvedValue(undefined);
  mockCustomRpc.mockReset().mockResolvedValue(undefined);
  mockUseGasAccountByDefault = undefined;
  mockUseEarnWays.mockReset().mockReturnValue({ run: jest.fn() });
});

test('hands out the account only for the account the guide shows', () => {
  const { result, rerender } = renderHook(
    ({ enabled, currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled }),
    { initialProps: { enabled: true, currentGuide: guide } },
  );
  expect(result.current.account).toEqual({
    accountId: 'account-a',
    walletId: 'wallet',
    indexedAccountId: 'a',
  });
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({ enabled: true, currentGuide: guide });
  expect(result.current.account).toBeUndefined();
  rerender({ enabled: true, currentGuide: guideFor('b') });
  expect(result.current.account?.accountId).toBe('account-b');
});

test('reads nothing and keeps the polled gas in a window the guide is not on', async () => {
  const store = guideStore();
  store.setPolledGas.mockClear();
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide: feeGuide(false), enabled: false }),
  );
  await act(async () => {});
  expect(result.current.account).toBeUndefined();
  expect(store.setPolledGas).not.toHaveBeenCalled();
  expect(mockNative).not.toHaveBeenCalled();
  expect(mockGas).not.toHaveBeenCalled();
  expect(mockSponsor).not.toHaveBeenCalled();
});

test('asks the fee ways for the suggested ETH on Base until the fee is covered (GUIDE-09)', async () => {
  mockNative.mockResolvedValue(ethToken);
  mockGas.mockResolvedValue({ balanceParsed: '0.00002' });
  const { rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: feeGuide(false, 0.000_02) } },
  );
  await waitFor(() => expect(lastWaysParams().need).toBeDefined());
  expect(lastWaysParams()).toMatchObject({
    purpose: 'fee',
    enabled: true,
    need: {
      token: ethToken,
      networkId: 'evm--8453',
      accountId: 'account-a',
      walletId: 'wallet',
      indexedAccountId: 'a',
      amount: '0.0005',
      held: '0.00002',
    },
  });
  // A way that ran checks the balance through the guide's own read
  const store = guideStore();
  store.setPolledGas.mockClear();
  mockGas.mockResolvedValueOnce({ balanceParsed: '0.001' });
  await act(async () => {
    await lastWaysParams().refresh?.();
  });
  expect(store.setPolledGas).toHaveBeenCalledWith({
    scope: 'a',
    amount: 0.001,
  });
  // Covered: the need stays, at nothing, so a way that ran can say it landed
  rerender({ currentGuide: feeGuide(true, 0.001) });
  expect(lastWaysParams().need).toMatchObject({ amount: '0', held: '0.001' });
});

test('reads whether the deposit is sponsored as the guide shows, approval included (G1.6)', async () => {
  const store = guideStore();
  const eligibility = {
    sponsored: true,
    payer: 'gasAccount',
    expiresAt: Date.now() + 60_000,
    policyId: 'policy',
  };
  const run = async (answer: () => Promise<unknown>, enabled = true) => {
    store.setSponsor.mockClear();
    mockSponsor.mockReset().mockImplementation(answer);
    const view = renderHook(() =>
      useEarnFloatingGuideActions({ guide, enabled }),
    );
    await act(async () => {});
    view.unmount();
    return store.setSponsor.mock.calls.at(-1)?.[0] as unknown;
  };
  expect(
    await run(async () => ({ ...eligibility, coversApproval: true })),
  ).toEqual({ scope: 'a', sponsored: true });
  expect(mockSponsor).toHaveBeenCalledWith({
    networkId: 'evm--8453',
    accountAddress: '0xaaaa',
    provider: 'morpho',
    symbol: 'USDC',
    vault: EARN_GUIDE_VAULT,
    action: 'deposit',
  });
  // The approval a new depositor signs first is not covered
  expect(await run(async () => eligibility)).toEqual({
    scope: 'a',
    sponsored: false,
  });
  expect(await run(() => Promise.reject(new Error('offline')))).toEqual({
    scope: 'a',
    sponsored: false,
  });
  // Where the confirmation page would charge the fee anyway, as the form's
  // fee row reads it: a custom RPC serving Base, or Gas Account turned off
  const covering = async () => ({ ...eligibility, coversApproval: true });
  mockCustomRpc.mockResolvedValue({
    rpc: 'https://rpc.example',
    enabled: true,
  });
  expect(await run(covering)).toEqual({ scope: 'a', sponsored: false });
  expect(mockCustomRpc).toHaveBeenCalledWith('evm--8453');
  mockCustomRpc.mockResolvedValue({
    rpc: 'https://rpc.example',
    enabled: false,
  });
  mockUseGasAccountByDefault = false;
  expect(await run(covering)).toEqual({ scope: 'a', sponsored: false });
  mockUseGasAccountByDefault = true;
  expect(await run(covering)).toEqual({ scope: 'a', sponsored: true });
  expect(await run(async () => eligibility, false)).toBeUndefined();
  expect(mockSponsor).not.toHaveBeenCalled();
});

test('clears polled gas when the address changes even if the account ID is unchanged', async () => {
  const store = guideStore();
  store.setPolledGas.mockClear();
  const { rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  expect(store.setPolledGas).toHaveBeenCalledTimes(1);
  mockAccount = { ...mockAccount, accountAddress: '0xbbbb' };
  rerender();
  expect(store.setPolledGas).toHaveBeenCalledTimes(2);
  mockAccount = { ...mockAccount, accountAddress: '0xaaaa' };
  rerender();
  expect(store.setPolledGas).toHaveBeenCalledTimes(3);
  expect(store.setPolledGas).toHaveBeenLastCalledWith(undefined);
  await act(async () => {});
});

test('ignores a delayed gas result after the selection changes', async () => {
  let finishGas: (value: unknown) => void = () => {};
  mockGas.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishGas = resolve;
      }),
  );
  const store = guideStore();
  store.setPolledGas.mockClear();
  const gasGuide = feeGuide(false);
  renderHook(() => {
    const selectorGuard = useEarnGuideSelectorGuard({
      scope: 'a',
      currentScope: 'a',
    });
    return useRealEarnFloatingGuideActions({
      guide: gasGuide,
      enabled: true,
      selectorGuard,
    });
  });
  await waitFor(() => expect(mockGas).toHaveBeenCalledTimes(1));
  await act(async () => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'b',
      },
    });
    finishGas({ balanceParsed: '1' });
    await Promise.resolve();
  });
  expect(store.setPolledGas).not.toHaveBeenCalledWith(
    expect.objectContaining({ scope: 'a' }),
  );
});

test('does not restart gas polling when the same guide step is rendered again', async () => {
  mockGas.mockResolvedValue({ balanceParsed: '0' });
  const store = guideStore();
  store.setPolledGas.mockClear();
  const { rerender } = renderHook(
    ({ hasGas }) =>
      useEarnFloatingGuideActions({ guide: feeGuide(hasGas), enabled: true }),
    { initialProps: { hasGas: false } },
  );
  await waitFor(() =>
    expect(store.setPolledGas).toHaveBeenCalledWith({
      scope: 'a',
      amount: 0,
    }),
  );
  expect(mockGas).toHaveBeenCalledTimes(1);
  rerender({ hasGas: false });
  await act(async () => {});
  expect(mockGas).toHaveBeenCalledTimes(1);
  rerender({ hasGas: true });
  await act(async () => {});
  expect(mockGas).toHaveBeenCalledTimes(1);
});

test("does not revive A's fee coin after switching A to B to A", async () => {
  const pending = () => new Promise(() => {});
  mockNative.mockResolvedValueOnce(ethToken).mockImplementation(pending);
  const { rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: guide } },
  );
  await waitFor(() => expect(lastWaysParams().need?.token.symbol).toBe('ETH'));
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({ currentGuide: guideFor('b') });
  mockSelection.indexedAccountId = 'a';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-a',
    accountAddress: '0xaaaa',
    account: { id: 'account-a' },
  };
  rerender({ currentGuide: guide });
  expect(lastWaysParams().need).toBeUndefined();
});

test('waits for the active account to catch up to the selection before handing out the account', async () => {
  mockSelection.indexedAccountId = 'b';
  mockActiveIndexedOverride = 'a';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  const { result, rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide: guideFor('b'), enabled: true }),
  );
  expect(result.current.account).toBeUndefined();
  expect(mockNative).not.toHaveBeenCalled();
  mockActiveIndexedOverride = 'b';
  rerender();
  expect(result.current.account?.accountId).toBe('account-b');
  await act(async () => {});
  expect(mockNative).toHaveBeenCalled();
});

test('requires both external Base address reads to agree before handing out the account', async () => {
  selectExternal(ADDRESS_B);
  const { result, rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: externalGuide(ADDRESS_A) } },
  );
  expect(result.current.account).toBeUndefined();
  act(() => {
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      externalGuide(ADDRESS_B).scope,
    );
  });
  rerender({ currentGuide: externalGuide(ADDRESS_B) });
  expect(result.current.account?.accountId).toBe(EXTERNAL);
  mockAccount = { ...mockAccount, accountAddress: ADDRESS_A };
  rerender({ currentGuide: externalGuide(ADDRESS_B) });
  expect(result.current.account).toBeUndefined();
  act(() => {
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      externalGuide(ADDRESS_A).scope,
    );
  });
  rerender({ currentGuide: externalGuide(ADDRESS_A) });
  expect(result.current.account?.accountId).toBe(EXTERNAL);
  await act(async () => {});
});

test("stops an external account's fee ways at once on an account update", async () => {
  selectExternal(ADDRESS_A);
  const currentGuide = externalGuide(ADDRESS_A);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
  );
  act(() => {
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      currentGuide.scope,
    );
  });
  await waitFor(() => expect(result.current.account).toBeDefined());
  const oldWays = lastWaysParams();
  expect(oldWays.isCurrent?.()).toBe(true);
  act(() => {
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    expect(oldWays.isCurrent?.()).toBe(false);
    // The same address verified again does not revive the old closure
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      currentGuide.scope,
    );
    expect(oldWays.isCurrent?.()).toBe(false);
  });
  await waitFor(() => expect(lastWaysParams().isCurrent?.()).toBe(true));
});

test('hands the external account out again only after a fresh Base address is resolved', async () => {
  let finishNext: (result: unknown) => void = () => {};
  selectExternal(ADDRESS_A);
  mockGetEarnAccount
    .mockResolvedValueOnce({ accountId: EXTERNAL, accountAddress: ADDRESS_A })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishNext = resolve;
        }),
    )
    .mockResolvedValue({ accountId: EXTERNAL, accountAddress: ADDRESS_B });
  const { result } = renderHook(() => {
    const resolved = useEarnDesktopGuideScope({ accountId: EXTERNAL });
    const currentGuide = {
      ...guideFor(resolved.scope),
      live: { ...liveOf(resolved.scope), isLoading: resolved.isPending },
    };
    return {
      resolved,
      actions: useEarnFloatingGuideActions({
        guide: currentGuide,
        enabled: !resolved.isPending,
      }),
    };
  });
  await waitFor(() => expect(result.current.actions.account).toBeDefined());
  act(() => {
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  });
  expect(result.current.resolved.isPending).toBe(true);
  expect(result.current.actions.account).toBeUndefined();
  mockAccount = { ...mockAccount, accountAddress: ADDRESS_B };
  await act(async () => {
    finishNext({ accountId: EXTERNAL, accountAddress: ADDRESS_B });
  });
  await waitFor(() => expect(result.current.resolved.isPending).toBe(false));
  expect(result.current.actions.account).toBeDefined();
});
