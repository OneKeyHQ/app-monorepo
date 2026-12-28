/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useAmountKeypadRaise } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { deriveGuideFlow, getEarnGuideNetworkId } from './earnGuide.utils';
import { useEarnGuideWindow } from './useEarnGuideWindow';

import type { IEarnGuide, IEarnGuideLive } from './earnGuideStore';
import type { IEarnWaysState } from '../EarnWaysRow/earnWays.types';
import type { IUseEarnWaysParams } from '../EarnWaysRow/useEarnWays';

type IWindowProps = Parameters<typeof useEarnGuideWindow>[0];
type ITestPay = {
  isLoaded: boolean;
  heldTokens: unknown[];
  refresh: jest.Mock<Promise<void>, []>;
};
type ITestActionsParams = { enabled: boolean };

const mockNavigation = { pop: jest.fn(), popStack: jest.fn() };
const mockPushPositions = jest.fn<void, [unknown, unknown]>();
const mockPopToHome = jest.fn<Promise<void>, [unknown, unknown]>();
const mockSave = jest.fn<void, [string, unknown]>();
const mockRelease = jest.fn<void, []>();
const mockOpenWindowCard = jest.fn<() => void, []>();
const mockActionsParams = jest.fn<void, [ITestActionsParams]>();
const mockPayParams = jest.fn<void, [unknown]>();
const mockWaysParams = jest.fn<void, [IUseEarnWaysParams]>();
const mockScopeParams = jest.fn<void, [unknown]>();
let mockGuide: IEarnGuide;
let mockIsDesktop = false;
let mockKeyboard = false;
let mockSelectorCurrent = true;
let mockFeeWays: IEarnWaysState;
let mockUsdcWays: IEarnWaysState;
let mockPay: ITestPay;
let mockAccount:
  | { accountId: string; walletId: string; indexedAccountId?: string }
  | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => `translated:${id}`,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  useIsKeyboardShown: () => mockKeyboard,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: 'account-a' },
      indexedAccount: { id: 'a' },
    },
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockIsDesktop,
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnPositions: (navigation: unknown, params: unknown) =>
      mockPushPositions(navigation, params),
    popToEarnHome: (navigation: unknown, params: unknown) =>
      mockPopToHome(navigation, params),
  },
}));
jest.mock('../../pages/EarnRouter/EarnRouterPayWith', () => ({
  usePayTokens: (params: unknown) => {
    mockPayParams(params);
    return mockPay;
  },
}));
jest.mock('../EarnWaysRow/useEarnWays', () => ({
  useEarnWays: (params: IUseEarnWaysParams) => {
    mockWaysParams(params);
    return mockUsdcWays;
  },
}));
jest.mock('./earnGuideStore', () => ({
  useEarnGuide: () => mockGuide,
  earnGuideStore: {
    save: (scope: string, patch: unknown) => mockSave(scope, patch),
    openWindowCard: () => mockOpenWindowCard(),
  },
}));
jest.mock('./useEarnDesktopGuideScope', () => ({
  useEarnDesktopGuideScope: (params: unknown) => {
    mockScopeParams(params);
    return { scope: 'a', isPending: false };
  },
}));
jest.mock('./useEarnGuideSelectorGuard', () => ({
  useEarnGuideSelectorGuard: () => ({
    isCurrent: () => mockSelectorCurrent,
    isOwnerCurrent: () => true,
  }),
}));
jest.mock('./useEarnFloatingGuideActions', () => ({
  useEarnFloatingGuideActions: (params: ITestActionsParams) => {
    mockActionsParams(params);
    return { feeWays: mockFeeWays, account: mockAccount };
  },
}));

const ways = (patch: Partial<IEarnWaysState> = {}): IEarnWaysState => ({
  need: undefined,
  purpose: 'fee',
  ways: [],
  picked: undefined,
  pick: jest.fn(),
  phase: 'idle',
  locked: false,
  funding: undefined,
  visible: false,
  active: false,
  button: undefined,
  run: jest.fn(async () => undefined),
  networkNames: {},
  ...patch,
});
const live: IEarnGuideLive = {
  scope: 'a',
  hasWallet: true,
  isWatching: false,
  hasPositions: false,
  isLoading: false,
  hasGas: false,
};
const guideAt = (
  step: 'fee' | 'deposit' | 'view',
  patch: Partial<IEarnGuide> = {},
): IEarnGuide => {
  const hasGas = step !== 'fee';
  const hasPositions = step === 'view';
  return {
    scope: 'a',
    saved: { started: true, feeStep: true },
    flow: deriveGuideFlow({ feeStep: true, hasGas, hasPositions }),
    hasGas,
    isShown: true,
    isCollapsed: true,
    isCardOpen: false,
    live: { ...live, hasGas, hasPositions },
    ...patch,
  };
};
const renderWindow = (props: Partial<IWindowProps> = {}) =>
  renderHook((p: IWindowProps) => useEarnGuideWindow(p), {
    initialProps: { isGuide: true, isGuideOffer: true, ...props },
  });
const last = <T,>(fn: jest.Mock<void, [T]>): T => {
  const params = fn.mock.calls.at(-1)?.[0];
  if (!params) throw new OneKeyLocalError('not called');
  return params;
};
const setNative = (isNative: boolean) => {
  (platformEnv as { isNative: boolean }).isNative = isNative;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockOpenWindowCard.mockImplementation(() => mockRelease);
  mockPopToHome.mockResolvedValue(undefined);
  mockGuide = guideAt('deposit');
  mockIsDesktop = false;
  mockKeyboard = false;
  mockSelectorCurrent = true;
  mockFeeWays = ways();
  mockUsdcWays = ways({ purpose: 'balance' });
  mockPay = {
    isLoaded: true,
    heldTokens: [{ symbol: 'USDC' }],
    refresh: jest.fn(async () => undefined),
  };
  mockAccount = {
    accountId: 'account-a',
    walletId: 'wallet',
    indexedAccountId: 'a',
  };
  setNative(false);
});

it("shows nothing outside the guide's window, or for another account's guide", () => {
  const { result, rerender } = renderWindow({ isGuide: false });
  expect(result.current).toEqual({
    isGuidedDeposit: false,
    footerAction: undefined,
    footerSlot: undefined,
    stripCard: undefined,
    onStripPress: undefined,
  });
  expect(last(mockActionsParams).enabled).toBe(false);
  // Another window resolves no account for the guide
  expect(last(mockScopeParams)).toEqual({
    accountId: undefined,
    indexedAccountId: undefined,
  });
  mockGuide = guideAt('deposit', { scope: 'b' });
  rerender({ isGuide: true, isGuideOffer: true });
  expect(result.current.isGuidedDeposit).toBe(false);
  expect(last(mockScopeParams)).toEqual({
    accountId: 'account-a',
    indexedAccountId: 'a',
  });
  expect(result.current.footerSlot).toBeUndefined();
  mockGuide = guideAt('deposit', { isShown: false });
  rerender({ isGuide: true, isGuideOffer: true });
  expect(result.current.isGuidedDeposit).toBe(false);
  expect(result.current.footerSlot).toBeUndefined();
  expect(mockOpenWindowCard).not.toHaveBeenCalled();
});

it('limits the guided deposit to the target vault until submission or the view step', () => {
  const { result, rerender } = renderWindow();
  expect(result.current.isGuidedDeposit).toBe(true);
  rerender({ isGuide: true, isGuideOffer: false });
  expect(result.current.isGuidedDeposit).toBe(false);
  rerender({ isGuide: true, isGuideOffer: true, isDepositSent: true });
  expect(result.current.isGuidedDeposit).toBe(false);
  mockGuide = guideAt('view');
  rerender({ isGuide: true, isGuideOffer: true });
  expect(result.current.isGuidedDeposit).toBe(false);
});

it("runs the fee step's ways from the window's button and the card's Add ETH (D121, P457)", () => {
  mockGuide = guideAt('fee');
  const run = jest.fn(async () => undefined);
  mockFeeWays = ways({
    active: true,
    visible: true,
    button: { label: 'Buy ETH', loading: false, disabled: false },
    run,
  });
  const { result } = renderWindow();
  expect(last(mockActionsParams).enabled).toBe(true);
  expect(result.current.footerAction).toEqual(
    expect.objectContaining({
      text: 'Buy ETH',
      loading: false,
      disabled: false,
    }),
  );
  const card = result.current.footerSlot?.card;
  expect(card).toEqual(
    expect.objectContaining({
      testID: 'earn-guide-card-fee',
      title: `translated:${ETranslations.earn_guide_add_eth_step__title}`,
      step: { index: 1, total: 3 },
    }),
  );
  expect(card?.primary?.label).toBe(
    `translated:${ETranslations.earn_guide_add_eth__action}`,
  );
  expect(result.current.footerSlot?.ways).toBe(mockFeeWays);
  act(() => card?.primary?.onPress());
  act(() => result.current.footerAction?.onPress());
  expect(run).toHaveBeenCalledTimes(2);
  // Never for an account the window no longer shows
  mockSelectorCurrent = false;
  act(() => result.current.footerAction?.onPress());
  expect(run).toHaveBeenCalledTimes(2);
});

it('says ETH landed on the button before it turns into Deposit (D176, P503)', () => {
  mockFeeWays = ways({
    phase: 'added',
    active: true,
    visible: true,
    button: { label: 'ETH added', loading: false, disabled: false },
  });
  const { result } = renderWindow();
  expect(result.current.footerAction?.text).toBe('ETH added');
  expect(result.current.footerSlot?.card?.testID).toBe(
    'earn-guide-card-deposit',
  );
});

it("points the deposit step at Deposit, leaving the button to the window, once Pay with's candidates are read (D123)", () => {
  mockPay = { ...mockPay, isLoaded: false };
  const { result, rerender } = renderWindow();
  expect(result.current.footerSlot).toBeUndefined();
  expect(last(mockPayParams)).toEqual({
    accountId: 'account-a',
    indexedAccountId: 'a',
    networkId: getEarnGuideNetworkId(),
    depositSymbol: 'USDC',
    acrossNetworks: true,
    enabled: true,
  });
  mockPay = { ...mockPay, isLoaded: true };
  rerender({ isGuide: true, isGuideOffer: true });
  expect(result.current.footerAction).toBeUndefined();
  const card = result.current.footerSlot?.card;
  expect(card).toEqual(
    expect.objectContaining({
      testID: 'earn-guide-card-deposit',
      title: `translated:${ETranslations.earn_guide_deposit_usdc__title}`,
      step: { index: 2, total: 3 },
    }),
  );
  expect(card?.primary).toBeUndefined();
  expect(last(mockWaysParams)).toEqual(
    expect.objectContaining({ need: undefined, enabled: false }),
  );
  // A deposit went out: no card until its position lands (D170)
  rerender({ isGuide: true, isGuideOffer: true, isDepositSent: true });
  expect(result.current.footerSlot).toBeUndefined();
});

it('brings USDC in from outside when nothing in the wallet pays (GUIDE-08, GUIDE-09, D124, P460)', async () => {
  mockPay = { ...mockPay, heldTokens: [] };
  const run = jest.fn(async () => undefined);
  mockUsdcWays = ways({
    purpose: 'balance',
    active: true,
    visible: true,
    button: { label: 'Buy USDC', loading: false, disabled: false },
    run,
  });
  const { result } = renderWindow();
  expect(last(mockWaysParams)).toEqual(
    expect.objectContaining({
      purpose: 'balance',
      enabled: true,
      need: expect.objectContaining({
        token: expect.objectContaining({ symbol: 'USDC', decimals: 6 }),
        networkId: getEarnGuideNetworkId(),
        accountId: 'account-a',
        walletId: 'wallet',
        indexedAccountId: 'a',
        amount: '0',
        held: '0',
        open: true,
      }),
    }),
  );
  expect(result.current.footerAction?.text).toBe('Buy USDC');
  const card = result.current.footerSlot?.card;
  expect(card?.testID).toBe('earn-guide-card-usdc');
  expect(card?.primary?.label).toBe(
    `translated:${ETranslations.defi_emode_get_symbol__action}`,
  );
  expect(result.current.footerSlot?.ways).toBe(mockUsdcWays);
  act(() => card?.primary?.onPress());
  expect(run).toHaveBeenCalledTimes(1);
  // A way that ran reads the wallet again through Pay with's own read
  await act(async () => {
    await last(mockWaysParams).refresh?.();
  });
  expect(mockPay.refresh).toHaveBeenCalledTimes(1);
});

it('closes only the card with its X, and keeps it off the button under the keyboard', () => {
  mockGuide = guideAt('fee');
  mockFeeWays = ways({
    active: true,
    visible: true,
    button: { label: 'Buy ETH', loading: false, disabled: false },
  });
  const view = renderWindow();
  expect(view.result.current.isGuidedDeposit).toBe(true);
  act(() => view.result.current.footerSlot?.card?.onClose());
  expect(view.result.current.isGuidedDeposit).toBe(true);
  expect(view.result.current.footerSlot?.card).toBeUndefined();
  expect(view.result.current.footerSlot?.ways).toBe(mockFeeWays);
  expect(view.result.current.footerAction?.text).toBe('Buy ETH');
  view.unmount();
  mockKeyboard = true;
  const { result } = renderWindow();
  expect(result.current.isGuidedDeposit).toBe(true);
  expect(result.current.footerSlot?.card).toBeUndefined();
  expect(result.current.footerSlot?.ways).toBe(mockFeeWays);
});

// OK-70234: the form tops up the coin it deposits before the fee's
it('gives the button back to the form with the closed card on the desktop', () => {
  mockIsDesktop = true;
  mockGuide = guideAt('fee');
  mockFeeWays = ways({
    active: true,
    button: { label: 'Top up ETH', loading: false, disabled: false },
  });
  const { result, rerender } = renderWindow();
  expect(result.current.footerAction?.text).toBe('Top up ETH');
  act(() => result.current.footerSlot?.card?.onClose());
  expect(result.current.footerAction).toBeUndefined();
  expect(result.current.footerSlot).toBeUndefined();
  // Nothing in the wallet pays: the next step's card runs its own again
  mockGuide = guideAt('deposit');
  mockPay = { ...mockPay, heldTokens: [] };
  mockUsdcWays = ways({
    purpose: 'balance',
    active: true,
    button: { label: 'Top up USDC', loading: false, disabled: false },
  });
  rerender({ isGuide: true, isGuideOffer: true });
  expect(result.current.footerAction?.text).toBe('Top up USDC');
});

it('keeps the deposit guided after dismissing its card until submission', () => {
  const { result, rerender } = renderWindow();
  expect(result.current.footerSlot?.card?.testID).toBe(
    'earn-guide-card-deposit',
  );
  act(() => result.current.footerSlot?.card?.onClose());
  expect(result.current.footerSlot?.card).toBeUndefined();
  expect(result.current.isGuidedDeposit).toBe(true);
  rerender({ isGuide: true, isGuideOffer: true, isDepositSent: true });
  expect(result.current.isGuidedDeposit).toBe(false);
});

// OK-70031: Android reports no keyboard for the form's in-app keypad
it('keeps the card off the button under the in-app keypad too', () => {
  const { result } = renderWindow();
  const { result: keypad } = renderHook(() =>
    useAmountKeypadRaise({ blurAmount: jest.fn(), isLocked: false }),
  );
  expect(result.current.footerSlot?.card).toBeDefined();
  act(() => keypad.current.onKeypadFocusChange(true));
  expect(result.current.footerSlot?.card).toBeUndefined();
  act(() => keypad.current.onKeypadFocusChange(false));
  expect(result.current.footerSlot?.card).toBeDefined();
});

it('closes the card for its step alone: the next step brings its own', () => {
  mockGuide = guideAt('fee');
  mockFeeWays = ways({
    active: true,
    visible: true,
    button: { label: 'Buy ETH', loading: false, disabled: false },
  });
  const view = renderWindow();
  act(() => view.result.current.footerSlot?.card?.onClose());
  expect(view.result.current.footerSlot?.card).toBeUndefined();
  // ETH landed: the deposit step's card shows, never closed
  mockGuide = guideAt('deposit');
  view.rerender({ isGuide: true, isGuideOffer: true });
  expect(view.result.current.footerSlot?.card?.testID).toBe(
    'earn-guide-card-deposit',
  );
});

it("keeps the home's pill away while a card shows (D120)", () => {
  const { rerender } = renderWindow();
  expect(mockOpenWindowCard).toHaveBeenCalledTimes(1);
  expect(mockRelease).not.toHaveBeenCalled();
  rerender({ isGuide: true, isGuideOffer: true, isDepositSent: true });
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

it('ends the guide from the last card or the strip on a position, opening the portfolio at the vault (D172, P461)', () => {
  mockGuide = guideAt('view');
  const { result } = renderWindow();
  const strip = result.current.stripCard;
  expect(strip).toEqual(
    expect.objectContaining({
      testID: 'earn-guide-card-view',
      title: `translated:${ETranslations.earn_guide_view_your_portfolio__title}`,
      step: { index: 3, total: 3 },
    }),
  );
  expect(result.current.footerSlot).toBeUndefined();
  act(() => strip?.primary?.onPress());
  expect(mockSave).toHaveBeenCalledWith('a', { completed: true });
  expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  expect(mockPopToHome).toHaveBeenCalledWith(mockNavigation, {
    tab: 'portfolio',
    focusProtocols: ['morpho'],
  });
  mockSave.mockClear();
  act(() => result.current.onStripPress?.());
  expect(mockSave).toHaveBeenCalledWith('a', { completed: true });
});

it('opens My portfolio on a phone over the closed window', () => {
  setNative(true);
  mockGuide = guideAt('view');
  const { result } = renderWindow();
  act(() => result.current.stripCard?.primary?.onPress());
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockPushPositions).toHaveBeenCalledWith(mockNavigation, {
    focusProtocols: ['morpho'],
  });
  expect(mockPopToHome).not.toHaveBeenCalled();
});

it('does not end the guide without a position, nor on another offer (D172)', () => {
  mockGuide = {
    ...guideAt('view'),
    live: { ...live, hasGas: true, hasPositions: false },
  };
  const { result, rerender } = renderWindow();
  act(() => result.current.stripCard?.primary?.onPress());
  act(() => result.current.onStripPress?.());
  expect(mockSave).not.toHaveBeenCalled();
  expect(mockPopToHome).toHaveBeenCalledTimes(1);
  mockGuide = guideAt('view');
  rerender({ isGuide: true, isGuideOffer: false });
  expect(result.current.stripCard).toBeUndefined();
  expect(result.current.onStripPress).toBeUndefined();
});
