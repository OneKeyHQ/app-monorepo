/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import {
  EDiscoveryModalRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { useDiscoveryShortcuts } from './useShortcuts.desktop';

const mockWebview = {
  getURL: () => 'https://example.com',
  goBack: jest.fn(),
  goForward: jest.fn(),
  reload: jest.fn(),
};
const mockCloseWebTab = jest.fn();
const mockCopyText = jest.fn();
const mockPushModal = jest.fn();
const mockIsAtBrowserTab = { current: false };
let mockPress: (event: EShortcutEvents) => void;

jest.mock('@onekeyhq/components', () => ({
  useClipboard: () => ({ copyText: mockCopyText }),
  useShortcuts: (_: undefined, callback: typeof mockPress) => {
    mockPress = callback;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserTabActions: () => ({ current: { closeWebTab: mockCloseWebTab } }),
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  useShortcutsRouteStatus: () => ({ isAtBrowserTab: mockIsAtBrowserTab }),
}));
jest.mock('../utils/explorerUtils', () => ({
  webviewRefs: {
    get 'tab-1'() {
      return { innerRef: mockWebview };
    },
  },
}));
jest.mock('./useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: 'tab-1' }),
  useWebTabs: () => ({ tabs: [{ id: 'tab-1' }] }),
}));

const onTheTab = [
  EShortcutEvents.CopyAddressOrUrl,
  EShortcutEvents.GoBackHistory,
  EShortcutEvents.GoForwardHistory,
  EShortcutEvents.Refresh,
  EShortcutEvents.CloseTab,
];
const effects = [
  mockCopyText,
  mockWebview.goBack,
  mockWebview.goForward,
  mockWebview.reload,
  mockCloseWebTab,
];

it('leaves the browser tab alone on every other tab', () => {
  renderHook(() => useDiscoveryShortcuts());
  onTheTab.forEach((event) => mockPress(event));
  effects.forEach((effect) => expect(effect).not.toHaveBeenCalled());
  // Those of the app work from everywhere.
  mockPress(EShortcutEvents.ViewHistory);
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.DiscoveryModal, {
    screen: EDiscoveryModalRoutes.HistoryListModal,
  });

  mockIsAtBrowserTab.current = true;
  onTheTab.forEach((event) => mockPress(event));
  effects.forEach((effect) => expect(effect).toHaveBeenCalledTimes(1));
});
