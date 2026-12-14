/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  deriveGuideFlow,
  getEarnGuideNetworkId,
  getEarnGuideOfferKey,
} from './earnGuide.utils';
import { useEarnGuideHome } from './useEarnGuideHome';

import type { IEarnGuide, IEarnGuideLive } from './earnGuideStore';
import type { useEarnDesktopGuide } from './useEarnDesktopGuide';
import type { IEarnGuideHomeModel } from './useEarnGuideHome';

type ITestToast = {
  title: string;
  actions: { label: string; testID?: string; onPress: () => void }[];
};
type IGuideParams = Parameters<typeof useEarnDesktopGuide>[0];
type IHomeProps = {
  model: IEarnGuideHomeModel;
  isActive: boolean;
  enabled: boolean;
};

const mockToast = jest.fn<{ close: () => void }, [ITestToast]>();
const mockClosers: jest.Mock<void, []>[] = [];
const mockSetCollapsed = jest.fn<void, [string, boolean]>();
const mockHide = jest.fn<void, [string]>();
const mockShow = jest.fn<void, [string]>();
const mockNavigate = jest.fn<void, [unknown, unknown]>();
const mockShowSelector = jest.fn();
const mockGuideParams = jest.fn<void, [IGuideParams]>();
const mockSelectorStore = createStore();
let mockGuide: IEarnGuide;
let mockCurrentScope = 'account-a';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => `translated:${id}`,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { message: (toast: ITestToast) => mockToast(toast) },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => 'navigation',
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({
    useAccountSelectorTrigger: () => ({
      showAccountSelector: mockShowSelector,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockSelectorStore }),
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnOffersDeposit: (navigation: unknown, params: unknown) =>
      mockNavigate(navigation, params),
  },
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    setCollapsed: (scope: string, collapsed: boolean) =>
      mockSetCollapsed(scope, collapsed),
    hideForSession: (scope: string) => mockHide(scope),
    showForSession: (scope: string) => mockShow(scope),
  },
}));
jest.mock('./useEarnDesktopGuide', () => ({
  useEarnDesktopGuide: (params: IGuideParams) => {
    mockGuideParams(params);
    return { guide: mockGuide };
  },
}));
jest.mock('./useEarnDesktopGuideScope', () => ({
  useEarnDesktopGuideScope: () => ({
    scope: mockCurrentScope,
    isPending: false,
  }),
}));

const walletA = {
  id: 'wallet-a',
  name: 'A',
  type: 'hd' as const,
  backuped: true,
  accounts: [],
  nextIds: {},
  walletNo: 0,
};
const activeA = () => ({
  ...defaultActiveAccountInfo(),
  ready: true,
  wallet: walletA,
  indexedAccount: {
    id: 'account-a',
    name: 'A',
    walletId: 'wallet-a',
    index: 0,
    idHash: 'a',
  },
});
const live: IEarnGuideLive = {
  scope: 'account-a',
  hasWallet: true,
  isWatching: false,
  hasPositions: false,
  isLoading: false,
  hasGas: true,
};
const openGuide: IEarnGuide = {
  scope: 'account-a',
  saved: { started: true, feeStep: true },
  flow: deriveGuideFlow({ feeStep: true, hasGas: true, hasPositions: false }),
  hasGas: true,
  isShown: true,
  isCollapsed: false,
  isCardOpen: false,
  live,
};
const buildModel = (
  patch: Partial<IEarnGuideHomeModel> = {},
): IEarnGuideHomeModel => ({
  activeAccount: activeA(),
  hasNoWallet: false,
  hasPositions: false,
  hasCurrentDesktopOwner: true,
  isPortfolioSettled: true,
  isPrincipalVerified: true,
  accountMarkets: { hasPositionSnapshot: true },
  wallet: { isGuideBalanceReady: true, networkGroups: [] },
  ...patch,
});
const renderHome = (props: Partial<IHomeProps> = {}) =>
  renderHook((p: IHomeProps) => useEarnGuideHome(p), {
    initialProps: {
      model: buildModel(),
      isActive: true,
      enabled: true,
      ...props,
    },
  });
const lastGuideParams = () => {
  const params = mockGuideParams.mock.calls.at(-1)?.[0];
  if (!params) throw new OneKeyLocalError('the guide was not asked');
  return params;
};
const switchAccount = () =>
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet-b',
      indexedAccountId: 'account-b',
    },
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockClosers.length = 0;
  mockToast.mockImplementation(() => {
    const close = jest.fn<void, []>();
    mockClosers.push(close);
    return { close };
  });
  mockGuide = openGuide;
  mockCurrentScope = 'account-a';
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet-a',
      indexedAccountId: 'account-a',
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), { 0: activeA() });
  mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
});

it('shows the entry card until the guide folds, then the pill with its progress (D120, D125, P456, P402)', () => {
  const { result, rerender } = renderHome();
  expect(result.current.entry).toBe('wallet');
  expect(result.current.bar).toBeUndefined();
  mockGuide = { ...openGuide, isCollapsed: true };
  rerender({ model: buildModel(), isActive: true, enabled: true });
  expect(result.current.entry).toBeUndefined();
  expect(result.current.bar).toEqual({ done: 1, total: 3 });
});

it('shows the pill, not the entry card, once a position lands (P405, P461)', () => {
  mockGuide = {
    ...openGuide,
    flow: deriveGuideFlow({ feeStep: true, hasGas: true, hasPositions: true }),
    live: { ...live, hasPositions: true },
  };
  const { result } = renderHome();
  expect(result.current.entry).toBeUndefined();
  expect(result.current.bar).toEqual({ done: 2, total: 3 });
});

it('opens the guide offer in the Earn window with the guide on, folding the guide (GUIDE-01, GUIDE-07)', () => {
  const { result, rerender } = renderHome();
  act(() => result.current.onEarn());
  expect(mockSetCollapsed).toHaveBeenCalledWith('account-a', true);
  expect(mockNavigate).toHaveBeenCalledWith('navigation', {
    symbol: 'USDC',
    networkId: getEarnGuideNetworkId(),
    offerKey: getEarnGuideOfferKey(),
    allNetworks: true,
    guide: true,
  });
  // The pill opens the same window at the current step's card
  mockGuide = { ...openGuide, isCollapsed: true };
  rerender({ model: buildModel(), isActive: true, enabled: true });
  act(() => result.current.onOpenStep());
  expect(mockNavigate).toHaveBeenCalledTimes(2);
  expect(mockNavigate.mock.calls[1][1]).toEqual(mockNavigate.mock.calls[0][1]);
});

it('connects a wallet without one, and the pill brings the entry card back (D127, P463)', () => {
  mockCurrentScope = 'none';
  mockGuide = {
    ...openGuide,
    scope: 'none',
    live: { ...live, scope: 'none', hasWallet: false, hasGas: false },
  };
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: defaultSelectedAccount(),
  });
  const noWallet = { ...defaultActiveAccountInfo(), ready: true };
  mockSelectorStore.set(activeAccountsAtom(), { 0: noWallet });
  const { result } = renderHome({
    model: buildModel({ activeAccount: noWallet, hasNoWallet: true }),
  });
  expect(result.current.entry).toBe('noWallet');
  act(() => result.current.onConnectWallet());
  expect(mockShowSelector).toHaveBeenCalledTimes(1);
  act(() => result.current.onFold());
  expect(mockSetCollapsed).toHaveBeenLastCalledWith('none', true);
  act(() => result.current.onOpenStep());
  expect(mockSetCollapsed).toHaveBeenLastCalledWith('none', false);
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('shows nothing while the window shows a step card, while off, or under a covering screen', () => {
  mockGuide = { ...openGuide, isCardOpen: true };
  const { result, rerender } = renderHome();
  expect(result.current.entry).toBeUndefined();
  expect(result.current.bar).toBeUndefined();
  mockGuide = { ...openGuide, isCollapsed: true };
  rerender({ model: buildModel(), isActive: false, enabled: true });
  expect(result.current.bar).toBeUndefined();
  act(() => result.current.onEarn());
  expect(mockNavigate).not.toHaveBeenCalled();
  rerender({ model: buildModel(), isActive: true, enabled: false });
  expect(result.current.bar).toBeUndefined();
  // Off, the guide is told it is loading, so it saves nothing
  expect(lastGuideParams().isLoading).toBe(true);
  act(() => result.current.onHide());
  expect(mockHide).not.toHaveBeenCalled();
});

it("waits for the account's positions and Base balance before the guide decides", () => {
  const { rerender } = renderHome();
  expect(lastGuideParams()).toEqual(
    expect.objectContaining({
      indexedAccountId: 'account-a',
      walletId: 'wallet-a',
      hasWallet: true,
      hasPositions: false,
      isLoading: false,
      resolvedScope: 'account-a',
      isScopePending: false,
    }),
  );
  const expectLoading = (model: IEarnGuideHomeModel, isLoading: boolean) => {
    rerender({ model, isActive: true, enabled: true });
    expect(lastGuideParams().isLoading).toBe(isLoading);
  };
  expectLoading(
    buildModel({ wallet: { isGuideBalanceReady: false, networkGroups: [] } }),
    true,
  );
  expectLoading(
    buildModel({ accountMarkets: { hasPositionSnapshot: false } }),
    true,
  );
  expectLoading(buildModel({ isPrincipalVerified: false }), true);
  expectLoading(
    buildModel({ activeAccount: { ...activeA(), ready: false } }),
    true,
  );
  // With no wallet there is nothing to read
  expectLoading(
    buildModel({
      activeAccount: { ...defaultActiveAccountInfo(), ready: true },
      hasNoWallet: true,
      isPortfolioSettled: false,
    }),
    false,
  );
});

it('hides until the next launch, Undo bringing it back from the latest hide only (D126, P462)', () => {
  const { result } = renderHome({
    model: buildModel(),
  });
  act(() => result.current.onHide());
  act(() => result.current.onHide());
  expect(mockHide).toHaveBeenCalledWith('account-a');
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: `translated:${ETranslations.earn_guide_hidden__msg}`,
      actions: [
        expect.objectContaining({
          label: `translated:${ETranslations.menu_undo}`,
          testID: 'earn-guide-undo',
        }),
      ],
    }),
  );
  const first = mockToast.mock.calls[0][0].actions[0].onPress;
  const latest = mockToast.mock.calls[1][0].actions[0].onPress;
  first();
  expect(mockShow).not.toHaveBeenCalled();
  expect(mockClosers[0]).toHaveBeenCalledTimes(1);
  latest();
  expect(mockShow).toHaveBeenCalledWith('account-a');
  expect(mockClosers[1]).toHaveBeenCalledTimes(1);
});

// QA 077: every press on the guide went through the account checks a send
// goes through, and one that lagged dropped the press with nothing said.
// None of these presses reads an account's state
it('acts on the guide a press was shown on, even when the selection changes under it', () => {
  const { result } = renderHome();
  const old = result.current;
  act(() => {
    switchAccount();
    old.onFold();
    old.onHide();
    old.onConnectWallet();
    old.onEarn();
  });
  expect(mockSetCollapsed).toHaveBeenCalledWith('account-a', true);
  expect(mockHide).toHaveBeenCalledWith('account-a');
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(mockShowSelector).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockSetCollapsed).not.toHaveBeenCalledWith('account-b', true);
});

it("undoes the originating account's hide after the selection changes", () => {
  const { result } = renderHome();
  act(() => result.current.onHide());
  const undo = mockToast.mock.calls[0][0].actions[0].onPress;
  act(() => {
    switchAccount();
    undo();
  });
  expect(mockShow).toHaveBeenCalledWith('account-a');
  expect(mockShow).not.toHaveBeenCalledWith('account-b');
});
