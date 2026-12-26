/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { TabKeeper } from './TabKeeper';

const mockCloseTab = jest.fn();
const mockOpenStartTab = jest.fn();
const mockPause = jest.fn();
const mockResume = jest.fn();
const mockSite = { id: 'a', url: 'https://app.aave.com/', title: 'Aave' };

// Everything under this package is one mock here (jest.config.js).
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: undefined },
  switchTab: jest.fn(),
  useShortcuts: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      pauseDappInteraction: mockPause,
      resumeDappInteraction: mockResume,
    },
  }),
  useBrowserDataReadyAtom: () => [true],
  useBrowserTabActions: () => ({ current: { closeWebTab: jest.fn() } }),
}));
jest.mock('../../Intercom/client/supportPanel', () => ({
  isSupportPanelFocused: () => false,
}));
jest.mock('../components/HandleData/HandleRebuildBrowserTabData', () => ({
  HandleRebuildBrowserData: () => null,
}));
jest.mock('../hooks/useDesktopNewWindow', () => ({
  useDesktopNewWindow: jest.fn(),
}));
jest.mock('../hooks/useShortcuts.desktop', () => ({
  useDiscoveryShortcuts: jest.fn(),
}));
jest.mock('../pages/Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (component: unknown) => component,
}));
jest.mock('./useAskAddress', () => ({ useAskAddress: () => jest.fn() }));
jest.mock('./useTabs', () => ({
  useTabs: () => ({
    byId: new Map([[mockSite.id, mockSite]]),
    sites: [mockSite],
    activeTabId: mockSite.id,
    closeTab: mockCloseTab,
    openStartTab: mockOpenStartTab,
  }),
}));

describe('TabKeeper', () => {
  beforeEach(() => jest.clearAllMocks());

  it('closes the open tab when the page that warns of it asks to', () => {
    render(<TabKeeper focused={ETabRoutes.MultiTabBrowser} />);
    act(() => {
      appEventBus.emit(EAppEventBusNames.CloseCurrentBrowserTab, undefined);
    });
    expect(mockCloseTab).toHaveBeenCalledWith(mockSite.id);
  });

  it('opens the one start tab for a new tab asked from the menu', () => {
    render(<TabKeeper focused={ETabRoutes.Home} />);
    act(() => {
      appEventBus.emit(EAppEventBusNames.CreateNewBrowserTab, undefined);
    });
    expect(mockOpenStartTab).toHaveBeenCalledTimes(1);
  });

  it('answers nothing once it is gone', () => {
    render(<TabKeeper focused={ETabRoutes.Home} />).unmount();
    appEventBus.emit(EAppEventBusNames.CloseCurrentBrowserTab, undefined);
    expect(mockCloseTab).not.toHaveBeenCalled();
  });

  it('lets the site rest off the browser, and wakes it on the way back', () => {
    const { rerender } = render(
      <TabKeeper focused={ETabRoutes.MultiTabBrowser} />,
    );
    expect(mockResume).toHaveBeenCalledWith(mockSite.id);
    expect(mockPause).not.toHaveBeenCalled();
    rerender(<TabKeeper focused={ETabRoutes.Market} />);
    expect(mockPause).toHaveBeenCalledWith(mockSite.id);
    mockResume.mockClear();
    rerender(<TabKeeper focused={ETabRoutes.MultiTabBrowser} />);
    expect(mockResume).toHaveBeenCalledWith(mockSite.id);
  });
});
