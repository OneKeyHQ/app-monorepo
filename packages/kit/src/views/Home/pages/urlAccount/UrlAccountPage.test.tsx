/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { UrlAccountPageContainer } from './UrlAccountPage';

const mockGoBack = jest.fn<void, [unknown]>();
const mockAddWatchingAccount = jest.fn<Promise<unknown>, [unknown]>();
const mockRunAccountSelectorAction = jest.fn<
  Promise<unknown>,
  [string, unknown]
>();
const mockGetVaultSettings = jest.fn<
  Promise<{ watchingAccountEnabled: boolean }>,
  [unknown]
>();
const mockGetNetworkSafe = jest.fn<
  Promise<{ id: string; code: string } | undefined>,
  [unknown]
>();
const mockGetUrlDBAccountSafe = jest.fn<Promise<undefined>, []>();

let mockHeaderProps: {
  headerShown?: boolean;
  headerLeft?: () => ReactNode;
} | null = null;
let mockRouteParams: { address?: string; networkId?: string } | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const PageMock = ({ children }: { children?: ReactNode }) => (
    <div data-testid="page">{children}</div>
  );
  PageMock.Header = (props: {
    headerShown?: boolean;
    headerLeft?: () => ReactNode;
  }) => {
    mockHeaderProps = props;
    return (
      <div
        data-testid="page-header"
        data-shown={String(Boolean(props.headerShown))}
      >
        {props.headerLeft?.()}
      </div>
    );
  };
  return {
    Page: PageMock,
    NavBackButton: ({ onPress }: { onPress?: () => void }) => (
      <button type="button" data-testid="nav-back-btn" onClick={onPress}>
        Back
      </button>
    ),
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Spinner: () => <div data-testid="spinner" />,
    Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    rootNavigationRef: { current: { navigate: jest.fn() } },
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      router: {
        pageMounted: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDev: false,
    isDesktop: true,
    isWebDappMode: false,
  },
}));

jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => ({
  useDebugComponentRemountLog: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ dispatch: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: mockRouteParams,
    path: '/url-account/neon3/TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1',
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountOverview', () => ({
  ProviderJotaiContextAccountOverview: ({
    children,
  }: {
    children?: ReactNode;
  }) => <>{children}</>,
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({
    selectedAccount: {
      indexedAccountId: 'hd-1--0',
      othersWalletAccountId: undefined,
    },
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actionsLazy',
  () => ({
    useAccountSelectorLazyAction: () => mockRunAccountSelectorAction,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore',
  () => ({
    useJotaiContextRootStore: () => ({}),
  }),
);

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { urlAccountOverview: 'urlAccountOverview' },
}));

jest.mock('../HomePageView', () => ({
  HomePageView: () => <div data-testid="home-page-view" />,
}));

jest.mock('./UrlAccountAutoReplaceHistory', () => ({
  UrlAccountAutoReplaceHistory: () => null,
}));

jest.mock('./urlAccountUtils', () => ({
  getPrevUrlAccount: () => undefined,
  urlAccountNavigation: {
    goBack: (arg: unknown) => {
      mockGoBack(arg);
    },
    replaceHomePage: jest.fn(),
    pushUrlAccountPage: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getNetworkSafe: (arg: unknown) => mockGetNetworkSafe(arg),
      getVaultSettings: (arg: unknown) => mockGetVaultSettings(arg),
    },
    serviceAccount: {
      getUrlDBAccountSafe: () => mockGetUrlDBAccountSafe(),
      addWatchingAccount: (arg: unknown) => mockAddWatchingAccount(arg),
    },
  },
}));

describe('UrlAccountPage invalid state recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockHeaderProps = null;
    mockGetUrlDBAccountSafe.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('skips addWatchingAccount when watchingAccountEnabled is false and renders a working Back header', async () => {
    mockRouteParams = {
      address: 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1',
      networkId: 'neon3',
    };
    mockGetNetworkSafe.mockResolvedValue({ id: 'neo--3', code: 'neon3' });
    mockGetVaultSettings.mockResolvedValue({ watchingAccountEnabled: false });

    render(<UrlAccountPageContainer />);

    await act(async () => {
      jest.advanceTimersByTime(10);
      await Promise.resolve();
    });

    expect(mockAddWatchingAccount).not.toHaveBeenCalled();
    expect(mockHeaderProps?.headerShown).toBe(true);

    const backBtn = screen.getByTestId('nav-back-btn');
    fireEvent.click(backBtn);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('renders a working Back header when addWatchingAccount throws', async () => {
    mockRouteParams = {
      address: 'invalid-addr',
      networkId: 'trx',
    };
    mockGetNetworkSafe.mockResolvedValue({
      id: 'tron--0x2b6653dc',
      code: 'trx',
    });
    mockGetVaultSettings.mockResolvedValue({ watchingAccountEnabled: true });
    mockAddWatchingAccount.mockRejectedValue(new Error('Invalid address'));

    render(<UrlAccountPageContainer />);

    await act(async () => {
      jest.advanceTimersByTime(10);
      await Promise.resolve();
    });

    expect(mockHeaderProps?.headerShown).toBe(true);

    const backBtn = screen.getByTestId('nav-back-btn');
    fireEvent.click(backBtn);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('preserves the evm route alias when resolving and opening an external EVM URL account', async () => {
    const evmAddress = '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e';
    mockRouteParams = {
      address: evmAddress,
      networkId: 'evm',
    };
    mockGetNetworkSafe.mockImplementation(async (params) => {
      const p = params as { code?: string; networkId?: string };
      if (p.networkId === 'evm--1') {
        return { id: 'evm--1', code: 'eth' };
      }
      return undefined;
    });
    mockGetVaultSettings.mockResolvedValue({ watchingAccountEnabled: true });
    mockAddWatchingAccount.mockResolvedValue({
      accounts: [{ id: 'watching--evm-url-account' }],
    });
    mockRunAccountSelectorAction.mockResolvedValue(undefined);

    render(<UrlAccountPageContainer />);

    await act(async () => {
      jest.advanceTimersByTime(10);
      await Promise.resolve();
    });

    expect(mockGetVaultSettings).toHaveBeenCalledWith({
      networkId: 'evm--1',
    });
    expect(mockAddWatchingAccount).toHaveBeenCalledWith({
      input: evmAddress,
      networkId: 'evm',
      deriveType: undefined,
      isUrlAccount: true,
    });
    expect(mockRunAccountSelectorAction).toHaveBeenCalledWith(
      'updateSelectedAccountForSingletonAccount',
      expect.objectContaining({
        networkId: 'evm',
        othersWalletAccountId: 'watching--evm-url-account',
      }),
    );
    expect(screen.getByTestId('home-page-view')).toBeTruthy();
  });
});
