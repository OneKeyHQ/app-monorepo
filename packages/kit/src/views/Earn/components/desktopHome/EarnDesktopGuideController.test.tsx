/** @jest-environment jsdom */

import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnDesktopGuideController } from './EarnDesktopGuideController.desktop';

import type { IEarnGuide } from './earnGuideStore';

type ITestToast = {
  title: string;
  actions: { label: string; onPress: () => void }[];
};
const mockToast = jest.fn<{ close: () => void }, [ITestToast]>();
const mockClosers: jest.Mock<void, []>[] = [];
const mockSave = jest.fn<void, [string, unknown]>();
const mockSetSkipped = jest.fn<void, [string, boolean]>();
const mockSetCollapsed = jest.fn<void, [string, boolean]>();
const mockSetPreview = jest.fn<void, [undefined]>();
const mockConnect = jest.fn();
const mockBegin = jest.fn<string | undefined, [unknown]>();
const mockCancel = jest.fn<void, [string | undefined]>();
const mockNavigate = jest.fn<void, [unknown, unknown]>();
const mockCapture = jest.fn<{ scope: string } | undefined, []>();
const mockMount = jest.fn<void, []>();
const mockUnmount = jest.fn<void, []>();
let mockSkipped = false;
let mockReconciliation = false;
let mockPendingSubmitted = false;
const mockRetrySave = jest.fn<void, [string]>();
const mockOffer = { key: 'offer-a' };
const mockSelectorStore = createStore();
let mockRenderedActions: {
  onCollapse: () => void;
  onExpand: () => void;
  onSkip: () => void;
  onDeposit: (offer: typeof mockOffer) => void;
  onPortfolio: () => void;
  onConnectWallet: () => void;
};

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
jest.mock('./EarnDesktopGuidePortal', () => ({
  EarnDesktopGuidePortal: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('./EarnDesktopFloatingGuide', () => ({
  EarnDesktopFloatingGuide: ({
    onCollapse,
    onExpand,
    onConnectWallet,
    onSkip,
    onDeposit,
    onPortfolio,
    depositDisabled,
    submissionStatus,
    onRetrySave,
  }: {
    onCollapse: () => void;
    onExpand: () => void;
    onConnectWallet: () => void;
    onSkip: () => void;
    onDeposit: (offer: typeof mockOffer) => void;
    onPortfolio: () => void;
    depositDisabled?: boolean;
    submissionStatus?: string;
    onRetrySave: () => void;
  }) => {
    mockRenderedActions = {
      onCollapse,
      onExpand,
      onSkip,
      onDeposit,
      onPortfolio,
      onConnectWallet,
    };
    return (
      <div>
        <button type="button" onClick={onSkip}>
          skip
        </button>
        <button
          type="button"
          disabled={depositDisabled}
          onClick={() => onDeposit(mockOffer)}
        >
          deposit
        </button>
        {submissionStatus ? <span>pending</span> : null}
        {submissionStatus === 'failed' ? (
          <button type="button" onClick={onRetrySave}>
            retry save
          </button>
        ) : null}
        <button type="button" onClick={onPortfolio}>
          portfolio
        </button>
      </div>
    );
  },
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    setSkipped: (scope: string, skipped: boolean) =>
      mockSetSkipped(scope, skipped),
    setCollapsed: (scope: string, collapsed: boolean) =>
      mockSetCollapsed(scope, collapsed),
    setPreview: (value: undefined) => mockSetPreview(value),
    save: (scope: string, patch: unknown) => mockSave(scope, patch),
    retrySubmitted: (scope: string) => mockRetrySave(scope),
    getSnapshot: () => ({
      saved: { 'account-a': { skipped: mockSkipped } },
      pendingReconciliation: mockReconciliation ? { 'account-a': {} } : {},
      pendingSubmitted: mockPendingSubmitted
        ? { 'account-a': { status: 'failed' } }
        : {},
    }),
  },
}));
jest.mock('./guideDepositOrigin', () => ({
  beginGuideDepositOrigin: (origin: unknown) => mockBegin(origin),
  cancelGuideDepositOrigin: (token: string | undefined) => mockCancel(token),
}));
jest.mock('./useEarnFloatingGuideActions', () => ({
  useEarnFloatingGuideActions: () => {
    useEffect(() => {
      mockMount();
      return () => mockUnmount();
    }, []);
    return {
      captureDepositOrigin: mockCapture,
      depositReady: true,
      offer: mockOffer,
      usdcStatus: 'available',
      offerLoading: false,
      gasActions: {},
      usdcActions: {},
      onConnectWallet: mockConnect,
    };
  },
}));

const guide: IEarnGuide = {
  scope: 'account-a',
  saved: {},
  state: { current: 3, done: [true, true, false, false] },
  displayState: { current: 2, done: [true, false, false] },
  isShown: true,
  isSkipped: false,
  isCollapsed: false,
  isPreview: false,
  live: {
    scope: 'account-a',
    hasWallet: true,
    isWatching: false,
    hasPositions: false,
    isLoading: false,
    hasGas: true,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockClosers.length = 0;
  mockToast.mockImplementation(() => {
    const close = jest.fn<void, []>();
    mockClosers.push(close);
    return { close };
  });
  mockSkipped = false;
  mockReconciliation = false;
  mockPendingSubmitted = false;
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet-a',
      indexedAccountId: 'account-a',
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet: {
        id: 'wallet-a',
        name: 'A',
        type: 'hd',
        backuped: true,
        accounts: [],
        nextIds: {},
        walletNo: 0,
      },
      indexedAccount: {
        id: 'account-a',
        name: 'A',
        walletId: 'wallet-a',
        index: 0,
        idHash: 'a',
      },
    },
  });
  mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
  mockCapture.mockReturnValue({ scope: 'account-a' });
  mockBegin.mockReturnValue('origin-a');
});

it('rejects old guide callbacks as soon as selection changes', () => {
  const open = jest.fn();
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={open}
    />,
  );
  const old = mockRenderedActions;
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'account-b',
      },
    });
    old.onCollapse();
    old.onExpand();
    old.onSkip();
    old.onPortfolio();
    old.onDeposit(mockOffer);
  });
  expect(mockSetCollapsed).not.toHaveBeenCalled();
  expect(mockSetSkipped).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
  expect(mockBegin).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('keeps connect, skip and display controls usable with no account', () => {
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: defaultSelectedAccount(),
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: { ...defaultActiveAccountInfo(), ready: true },
  });
  const noAccountGuide: IEarnGuide = {
    ...guide,
    scope: 'none',
    live: {
      scope: 'none',
      hasWallet: false,
      isWatching: false,
      hasPositions: false,
      isLoading: false,
      hasGas: false,
    },
  };
  render(
    <EarnDesktopGuideController
      guide={noAccountGuide}
      currentScope="none"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  act(() => {
    mockRenderedActions.onConnectWallet();
    mockRenderedActions.onCollapse();
    mockRenderedActions.onExpand();
    mockRenderedActions.onSkip();
  });
  expect(mockConnect).toHaveBeenCalledTimes(1);
  expect(mockSetCollapsed).toHaveBeenCalledWith('none', true);
  expect(mockSetCollapsed).toHaveBeenCalledWith('none', false);
  expect(mockSetSkipped).toHaveBeenCalledWith('none', true);
});

it('keeps preview actions local to the preview', () => {
  render(
    <EarnDesktopGuideController
      guide={{ ...guide, isPreview: true }}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  act(() => {
    mockRenderedActions.onCollapse();
    mockRenderedActions.onExpand();
    mockRenderedActions.onSkip();
  });
  expect(mockSetCollapsed).not.toHaveBeenCalled();
  expect(mockSetSkipped).not.toHaveBeenCalled();
  expect(mockSetPreview).toHaveBeenCalledWith(undefined);
});

it('undoes the originating skip after switching the selected account', () => {
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  act(() => mockRenderedActions.onSkip());
  const undo = mockToast.mock.calls[0][0].actions[0].onPress;
  mockSkipped = true;
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'account-b',
      },
    });
    undo();
  });
  expect(mockSetSkipped).toHaveBeenCalledWith('account-a', false);
  expect(mockSetSkipped).not.toHaveBeenCalledWith('account-b', false);
});

it('keeps the action scope mounted while a modal hides the guide', () => {
  const { rerender } = render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  rerender(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive={false}
      onOpenPortfolio={jest.fn()}
    />,
  );
  expect(screen.queryByText('deposit')).toBeNull();
  expect(mockMount).toHaveBeenCalledTimes(1);
  expect(mockUnmount).not.toHaveBeenCalled();
});

it('opens the selected offer only with a captured origin', () => {
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  fireEvent.click(screen.getByText('deposit'));
  expect(mockBegin).toHaveBeenCalledWith({ scope: 'account-a' });
  expect(mockNavigate).toHaveBeenCalledWith(
    'navigation',
    expect.objectContaining({ offerKey: 'offer-a', guideOrigin: 'origin-a' }),
  );
  mockCapture.mockReturnValue(undefined);
  fireEvent.click(screen.getByText('deposit'));
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

it('undoes only the original skipped account and ignores an older toast', () => {
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  fireEvent.click(screen.getByText('skip'));
  fireEvent.click(screen.getByText('skip'));
  expect(mockSetSkipped).toHaveBeenCalledWith('account-a', true);
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: ETranslations.earn_guide_hidden__msg,
      actions: [
        expect.objectContaining({
          label: `translated:${ETranslations.menu_undo}`,
          testID: 'earn-floating-guide-undo',
        }),
      ],
    }),
  );
  mockSkipped = true;
  const first = mockToast.mock.calls[0][0].actions[0].onPress;
  const latest = mockToast.mock.calls[1][0].actions[0].onPress;
  first();
  expect(mockSetSkipped).not.toHaveBeenCalledWith('account-a', false);
  expect(mockClosers[0]).toHaveBeenCalledTimes(1);
  expect(mockClosers[1]).not.toHaveBeenCalled();
  latest();
  expect(mockSetSkipped).toHaveBeenCalledWith('account-a', false);
  expect(mockClosers[1]).toHaveBeenCalledTimes(1);
});

it('completes the originating account before opening the portfolio', () => {
  const open = jest.fn();
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={open}
    />,
  );
  fireEvent.click(screen.getByText('portfolio'));
  expect(mockSave).toHaveBeenCalledWith('account-a', {
    completed: true,
    flowVersion: 2,
  });
  expect(open).toHaveBeenCalledTimes(1);
});

it('opens the portfolio without completing an unconfirmed receipt', () => {
  mockPendingSubmitted = true;
  const open = jest.fn();
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={open}
    />,
  );
  fireEvent.click(screen.getByText('portfolio'));
  expect(mockSave).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(1);
});

it.each(['checking', 'pending'] as const)(
  'disables deposit and opens portfolio without marking completion while %s',
  (reconciliationStatus) => {
    mockReconciliation = true;
    const open = jest.fn();
    render(
      <EarnDesktopGuideController
        guide={{ ...guide, reconciliationStatus }}
        currentScope="account-a"
        isActive
        onOpenPortfolio={open}
      />,
    );
    expect(screen.getByText('pending')).toBeTruthy();
    expect(screen.getByText('deposit').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByText('deposit'));
    fireEvent.click(screen.getByText('portfolio'));
    expect(mockBegin).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  },
);

it('rejects a stale enabled deposit callback after reconciliation begins', () => {
  render(
    <EarnDesktopGuideController
      guide={guide}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  mockReconciliation = true;
  fireEvent.click(screen.getByText('deposit'));
  expect(mockBegin).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('retries only guide persistence after submission, while the scope still has a failed save', () => {
  mockPendingSubmitted = true;
  render(
    <EarnDesktopGuideController
      guide={{ ...guide, persistenceStatus: 'failed' }}
      currentScope="account-a"
      isActive
      onOpenPortfolio={jest.fn()}
    />,
  );
  expect(screen.getByText('deposit').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('retry save'));
  expect(mockRetrySave).toHaveBeenCalledWith('account-a');
  mockPendingSubmitted = false;
  fireEvent.click(screen.getByText('retry save'));
  expect(mockRetrySave).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});
