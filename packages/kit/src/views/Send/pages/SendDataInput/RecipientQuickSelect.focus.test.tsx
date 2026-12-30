/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ActionList } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import RecipientQuickSelect from './RecipientQuickSelect';

import type {
  NativeListProps,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

const mockScrollHeaderToOffset = jest.fn();
const mockScrollHeaderBy = jest.fn();
const mockSetPageWithoutAnimation = jest.fn();
let mockInitialPage: number | undefined;
let mockNativeRowAction: NativeListProps['onRowAction'];
let mockNativeRows: NativeListProps['snapshot']['rows'] | undefined;
let mockNativeListMounts = 0;
let mockHeaderLayout:
  | ((event: { nativeEvent: { layout: { height: number } } }) => void)
  | undefined;
let mockStickyHeaderLayout: typeof mockHeaderLayout;
// Untransformed DOM height of a mocked Stack, as `offsetHeight` reports it.
let mockStackOffsetHeight: number | undefined;
let mockPagerHeights:
  | { headerHeight?: number; stickyHeaderHeight?: number }
  | undefined;
let mockShowWalletAccounts = false;
const mockWalletGroups = [
  {
    walletId: 'hd-1',
    walletName: 'Wallet 1',
    wallet: { id: 'hd-1' },
    accounts: [
      {
        account: { id: 'account-legacy', name: 'Legacy', address: '1abc' },
        deriveType: 'bip44',
        deriveInfo: { label: 'Legacy' },
      },
      {
        account: { id: 'account-segwit', name: 'Segwit', address: 'bc1abc' },
        deriveType: 'bip84',
        deriveInfo: { label: 'Segwit' },
      },
    ],
  },
];
let mockPageSelected:
  | ((event: { nativeEvent: { position: number } }) => void)
  | undefined;
let mockPageScrollStateChanged:
  | ((event: { nativeEvent: { pageScrollState: string } }) => void)
  | undefined;
let mockNativeTabBar:
  | {
      items: { key: string; title: string; testID?: string }[];
      style: {
        variant?: string;
        height?: number;
        contentPaddingVertical?: number;
      };
    }
  | undefined;
let mockRecentMatchStatus:
  | ((hasMatches: boolean, matchCount: number) => void)
  | undefined;
const mockKeyboardListeners = new Map<
  string,
  (event: { endCoordinates: { screenY: number; height: number } }) => void
>();
let mockRequestFocus:
  | ((field: {
      measureInWindow: (callback: (...bounds: number[]) => void) => void;
    }) => void)
  | undefined;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true, isNativeAndroid: false },
}));

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ height: 900 }) },
  Keyboard: {
    addListener: (
      name: string,
      callback: (event: {
        endCoordinates: { screenY: number; height: number };
      }) => void,
    ) => {
      mockKeyboardListeners.set(name, callback);
      return { remove: () => mockKeyboardListeners.delete(name) };
    },
  },
}));

jest.mock('react-native-pager-view', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const CollapsiblePagerView = React.forwardRef(
    (
      {
        children,
        header,
        stickyHeader,
        onPageSelected,
        onPageScrollStateChanged,
        nativeTabBar,
        initialPage,
        headerHeight,
        stickyHeaderHeight,
      }: {
        children?: React.ReactNode;
        header?: React.ReactNode;
        stickyHeader?: React.ReactNode;
        onPageSelected?: typeof mockPageSelected;
        onPageScrollStateChanged?: typeof mockPageScrollStateChanged;
        nativeTabBar?: typeof mockNativeTabBar;
        initialPage?: number;
        headerHeight?: number;
        stickyHeaderHeight?: number;
      },
      ref,
    ) => {
      mockPageSelected = onPageSelected;
      mockPageScrollStateChanged = onPageScrollStateChanged;
      mockNativeTabBar = nativeTabBar;
      mockInitialPage = initialPage;
      mockPagerHeights = { headerHeight, stickyHeaderHeight };
      React.useImperativeHandle(ref, () => ({
        scrollHeaderToOffset: mockScrollHeaderToOffset,
        scrollHeaderBy: mockScrollHeaderBy,
        setPageWithoutAnimation: mockSetPageWithoutAnimation,
      }));
      return React.createElement('div', null, header, stickyHeader, children);
    },
  );
  CollapsiblePagerView.displayName = 'MockCollapsiblePagerView';
  return {
    __esModule: true,
    CollapsiblePagerView,
  };
});

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children);
  const Stack = React.forwardRef(
    (
      {
        children,
        onTouchStart,
        onWheel,
        onLayout,
        pt,
      }: {
        children?: React.ReactNode;
        onTouchStart?: React.TouchEventHandler;
        onWheel?: React.WheelEventHandler;
        onLayout?: typeof mockHeaderLayout;
        pt?: string;
      },
      ref,
    ) => {
      // Only the Web sticky tab bar pads its top; the header does not.
      if (onLayout && pt) mockStickyHeaderLayout = onLayout;
      else if (onLayout) mockHeaderLayout = onLayout;
      React.useImperativeHandle(ref, () => ({
        measureInWindow: (callback: (...bounds: number[]) => void) =>
          callback(0, 100, 320, 600),
        get offsetHeight() {
          return mockStackOffsetHeight;
        },
      }));
      return React.createElement(
        'div',
        {
          // The header Stacks hold refs too; only the viewport takes touches.
          'data-testid': onTouchStart ? 'pager-viewport' : undefined,
          onTouchStart,
          onWheel,
        },
        children,
      );
    },
  );
  Stack.displayName = 'MockStack';
  return {
    ActionList: Object.assign(Container, { show: jest.fn() }),
    Badge: Container,
    Button: Container,
    DashText: Container,
    Empty: Container,
    Icon: Container,
    Keyboard: { AwareScrollView: Container },
    MatchSizeableText: Container,
    KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET: 0,
    Popover: Container,
    SegmentControl: () =>
      React.createElement('div', { 'data-testid': 'react-segments' }),
    SizableText: Container,
    Stack,
    Tooltip: Container,
    XStack: Container,
    YStack: Container,
    useTheme: () => ({
      bgStrong: { val: '#ddd' },
      bgSegmentThumb: { val: '#fff' },
      bgApp: { val: '#fafafa' },
      text: { val: '#111' },
      textSubdued: { val: '#666' },
    }),
    BRAND_FONT_NATIVE_FAMILY: { medium: 'OneKeySans-Medium' },
  };
});

jest.mock('@onekeyfe/react-native-native-list', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    NativeList: ({ onRowAction, snapshot }: Partial<NativeListProps>) => {
      mockNativeRowAction = onRowAction;
      if (snapshot) mockNativeRows = snapshot.rows;
      useEffect(() => {
        mockNativeListMounts += 1;
      }, []);
      return null;
    },
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/AccountAvatar', () => ({
  AccountAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelectorItem',
  () => ({
    addressTypeTooltipMap: {},
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebounce: (value: unknown) => value,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _callback: unknown,
    _deps: unknown,
    options?: { initResult?: unknown },
  ) => ({
    result:
      mockShowWalletAccounts && Array.isArray(options?.initResult)
        ? mockWalletGroups
        : options?.initResult,
    isLoading: false,
    run: jest.fn(),
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/accountSelectorNativeListV2',
  () => ({
    accountSelectorAccountVisualV2: jest.fn(),
    accountSelectorWalletVisualV2: jest.fn(),
    useAccountSelectorNativeListThemeV2: () => ({}),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/addressBooks', () => ({
  useAddressBookPersistAtom: () => [{ updateTimestamp: 0 }],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  __esModule: true,
  defaultLogger: {
    transaction: {
      send: {
        quickSelectTabSwitch: jest.fn(),
        quickSelectSearchNoResult: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    shortenAddress: () => '',
    getAddressPrefix: () => '',
    getComparableAddress: (address: string) => address,
    findSimilarAddresses: () => new Set<string>(),
    isInSimilarAddresses: () => false,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isLightningNetworkByNetworkId: (id: string) => id === 'lightning--0',
    isBTCNetwork: () => false,
  },
}));
jest.mock('./RecentRecipients', () => ({
  __esModule: true,
  default: ({
    onMatchStatusChange,
  }: {
    onMatchStatusChange?: typeof mockRecentMatchStatus;
  }) => {
    mockRecentMatchStatus = onMatchStatusChange;
    return null;
  },
}));
jest.mock('./QuickSelectListShared', () => ({
  QuickSelectListItemFrame: () => null,
  QuickSelectListSkeleton: () => null,
  RecipientDetailLine: () => null,
}));
jest.mock('./recipientNativeList', () => ({
  recipientIdentityRow: jest.fn((row: unknown) => row),
  // As the module writes it, read from the platform this file mocks.
  recipientSearchListKey: (appliedSearch: string) =>
    jest.requireMock<{ default: { isNativeAndroid: boolean } }>(
      '@onekeyhq/shared/src/platformEnv',
    ).default.isNativeAndroid
      ? `search:${appliedSearch}`
      : undefined,
  recipientSnapshot: jest.fn((rows: unknown[]) => ({ rows })),
  useRecipientNativeListTheme: () => ({}),
}));

const keyboardFrame = {
  endCoordinates: { screenY: 500, height: 400 },
};

function showKeyboard() {
  act(() => {
    mockKeyboardListeners.get('keyboardDidShow')?.(keyboardFrame);
  });
}

function renderPager(
  hideTabs: Array<'account' | 'addressBook'> = ['account', 'addressBook'],
  searchKey = '',
) {
  const rendered = render(
    <RecipientQuickSelect
      networkId="xrp--0"
      hideTabs={hideTabs}
      searchKey={searchKey}
      isSearchMode={Boolean(searchKey)}
      pagerHeader={(requestFocus) => {
        mockRequestFocus = requestFocus;
        return null;
      }}
    />,
  );
  const field = {
    measureInWindow: jest.fn((callback: (...bounds: number[]) => void) =>
      callback(0, 650, 320, 60),
    ),
  };
  act(() => {
    mockRequestFocus?.(field);
  });
  return { field, ...rendered };
}

describe('RecipientQuickSelect keyboard focus visibility', () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalVisualViewport = Object.getOwnPropertyDescriptor(
    globalThis,
    'visualViewport',
  );
  const originalInnerHeight = Object.getOwnPropertyDescriptor(
    globalThis,
    'innerHeight',
  );
  beforeEach(() => {
    platformEnv.isNative = true;
    platformEnv.isNativeIOS = true;
    platformEnv.isNativeAndroid = false;
    mockScrollHeaderToOffset.mockClear();
    mockScrollHeaderBy.mockClear();
    mockSetPageWithoutAnimation.mockClear();
    mockInitialPage = undefined;
    mockKeyboardListeners.clear();
    mockRequestFocus = undefined;
    mockPageSelected = undefined;
    mockPageScrollStateChanged = undefined;
    mockNativeTabBar = undefined;
    mockRecentMatchStatus = undefined;
    mockHeaderLayout = undefined;
    mockStickyHeaderLayout = undefined;
    mockStackOffsetHeight = undefined;
    mockPagerHeights = undefined;
    mockNativeRowAction = undefined;
    mockNativeRows = undefined;
    mockShowWalletAccounts = false;
    jest.mocked(ActionList.show).mockClear();
    globalThis.requestAnimationFrame = jest.fn(
      (callback: FrameRequestCallback) => {
        callback(0);
        return 1;
      },
    );
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalVisualViewport) {
      Object.defineProperty(
        globalThis,
        'visualViewport',
        originalVisualViewport,
      );
    } else {
      Reflect.deleteProperty(globalThis, 'visualViewport');
    }
    if (originalInnerHeight) {
      Object.defineProperty(globalThis, 'innerHeight', originalInnerHeight);
    }
  });

  it.each([
    ['iOS', true],
    ['Android', false],
  ])(
    'uses an idempotent positive native header target on %s',
    (_name, isIOS) => {
      platformEnv.isNativeIOS = isIOS;
      platformEnv.isNativeAndroid = !isIOS;
      const { field } = renderPager();
      showKeyboard();
      expect(mockScrollHeaderToOffset).toHaveBeenCalledTimes(1);
      expect(mockScrollHeaderToOffset).toHaveBeenLastCalledWith(222);
      showKeyboard();
      expect(mockScrollHeaderToOffset).toHaveBeenCalledTimes(2);
      expect(mockScrollHeaderToOffset).toHaveBeenLastCalledWith(222);
      act(() =>
        mockHeaderLayout?.({ nativeEvent: { layout: { height: 240 } } }),
      );
      expect(mockScrollHeaderToOffset).toHaveBeenLastCalledWith(222);
      field.measureInWindow.mockImplementation(
        (callback: (...bounds: number[]) => void) => callback(0, 470, 320, 60),
      );
      showKeyboard();
      expect(mockScrollHeaderToOffset).toHaveBeenLastCalledWith(42);
      field.measureInWindow.mockImplementation(
        (callback: (...bounds: number[]) => void) => callback(0, 428, 320, 60),
      );
      const scrollCount = mockScrollHeaderToOffset.mock.calls.length;
      showKeyboard();
      expect(mockScrollHeaderToOffset).toHaveBeenCalledTimes(scrollCount);
      expect(mockScrollHeaderBy).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'anchors an account derive menu with rect=%s and ignores a missing row',
    (hasAnchor) => {
      mockShowWalletAccounts = true;
      render(
        <RecipientQuickSelect
          networkId="btc--0"
          activeTab="account"
          hideTabs={['recent', 'addressBook']}
          pagerHeader={null}
        />,
      );
      const event: RowActionEvent = {
        actionKey: 'derive',
        rowKey: 'header-hd-1',
        windowPoint: { x: 300, y: 400 },
        anchor: hasAnchor
          ? {
              token: 'derive-menu',
              windowRect: { x: 100, y: 200, width: 40, height: 32 },
              source: 'trailingAccessory',
              generation: 1,
              layoutDirection: 'ltr',
            }
          : undefined,
      };
      act(() => mockNativeRowAction?.(event));
      expect(ActionList.show).toHaveBeenCalledWith(
        expect.objectContaining({
          triggerRect: event.anchor?.windowRect,
          triggerPosition: hasAnchor ? undefined : event.windowPoint,
        }),
      );
      act(() => mockNativeRowAction?.({ ...event, rowKey: 'missing-wallet' }));
      expect(ActionList.show).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the invoice form without showing reusable recipients on Lightning', () => {
    render(
      <RecipientQuickSelect
        networkId="lightning--0"
        pagerHeader={<div data-testid="invoice" />}
      />,
    );
    expect(screen.getByTestId('invoice')).toBeTruthy();
    expect(mockNativeTabBar).toBeUndefined();
    expect(mockRecentMatchStatus).toBeUndefined();
    expect(screen.queryByTestId('react-segments')).toBeNull();
  });

  it('uses the native segmented bar with the visible tab keys', () => {
    renderPager(['addressBook']);
    expect(mockNativeTabBar?.items.map(({ key }) => key)).toEqual([
      'recent',
      'account',
    ]);
    expect(mockNativeTabBar?.items[1]?.testID).toBe(
      'send-recipient-quick-account-tab',
    );
    expect(mockNativeTabBar?.style).toMatchObject({
      variant: 'segmented',
      height: 56,
      contentPaddingVertical: 12,
    });
    expect(screen.queryByTestId('react-segments')).toBeNull();
  });

  it('updates native tab titles when search counts change', () => {
    renderPager(['account', 'addressBook'], 'alice');
    expect(mockNativeTabBar?.items.map(({ key }) => key)).toEqual(['recent']);
    act(() => mockRecentMatchStatus?.(true, 7));
    expect(mockNativeTabBar?.items[0]?.title).toContain('(7)');
  });

  it.each(['iOS', 'Android'])(
    'keeps initialPage stable on %s swipes while syncing external tab changes',
    (platform) => {
      platformEnv.isNativeIOS = platform === 'iOS';
      platformEnv.isNativeAndroid = platform === 'Android';
      const { rerender } = render(
        <RecipientQuickSelect
          networkId="xrp--0"
          activeTab="recent"
          pagerHeader={null}
        />,
      );
      expect(mockSetPageWithoutAnimation).not.toHaveBeenCalled();
      expect(mockInitialPage).toBe(0);

      const tabKeys = ['recent', 'account', 'addressBook'] as const;
      [1, 2, 1, 0].forEach((position) => {
        act(() => mockPageSelected?.({ nativeEvent: { position } }));
        rerender(
          <RecipientQuickSelect
            networkId="xrp--0"
            activeTab={tabKeys[position]}
            pagerHeader={null}
          />,
        );
        expect(mockSetPageWithoutAnimation).not.toHaveBeenCalled();
        expect(mockInitialPage).toBe(0);
      });

      rerender(
        <RecipientQuickSelect
          networkId="xrp--0"
          activeTab="addressBook"
          pagerHeader={null}
        />,
      );
      expect(mockSetPageWithoutAnimation).toHaveBeenCalledTimes(1);
      expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(2);
      expect(mockInitialPage).toBe(0);

      rerender(
        <RecipientQuickSelect
          networkId="xrp--0"
          activeTab="addressBook"
          hideTabs={['recent']}
          pagerHeader={null}
        />,
      );
      expect(mockSetPageWithoutAnimation).toHaveBeenCalledTimes(2);
      expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(1);
      expect(mockInitialPage).toBe(0);
    },
  );

  it('initializes a new mount from its visible active tab', () => {
    const { rerender } = render(
      <RecipientQuickSelect
        key="first"
        networkId="xrp--0"
        activeTab="addressBook"
        pagerHeader={null}
      />,
    );
    expect(mockInitialPage).toBe(2);

    rerender(
      <RecipientQuickSelect
        key="second"
        networkId="xrp--0"
        activeTab="account"
        hideTabs={['recent']}
        pagerHeader={null}
      />,
    );
    expect(mockInitialPage).toBe(0);
    expect(mockSetPageWithoutAnimation).not.toHaveBeenCalled();
  });

  it('retains the focused field across touch and wheel invalidation', () => {
    platformEnv.isNativeIOS = true;
    platformEnv.isNativeAndroid = false;
    const { field } = renderPager();
    showKeyboard();
    const firstMeasureCount = field.measureInWindow.mock.calls.length;
    fireEvent.touchStart(screen.getByTestId('pager-viewport'));
    showKeyboard();
    expect(field.measureInWindow.mock.calls.length).toBeGreaterThan(
      firstMeasureCount,
    );
    const secondMeasureCount = field.measureInWindow.mock.calls.length;
    fireEvent.wheel(screen.getByTestId('pager-viewport'));
    showKeyboard();
    expect(field.measureInWindow.mock.calls.length).toBeGreaterThan(
      secondMeasureCount,
    );
  });

  it('keeps Web scrolling incremental and stops after the field fits', () => {
    platformEnv.isNative = false;
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = false;
    const viewportHandlers = new Map<string, () => void>();
    const visualViewport = {
      offsetTop: 0,
      height: 900,
      addEventListener: (name: string, callback: () => void) =>
        viewportHandlers.set(name, callback),
      removeEventListener: (name: string) => viewportHandlers.delete(name),
    };
    Object.defineProperty(globalThis, 'visualViewport', {
      configurable: true,
      value: visualViewport,
    });
    Object.defineProperty(globalThis, 'innerHeight', {
      configurable: true,
      value: 900,
    });
    const { field } = renderPager();
    expect(mockNativeTabBar).toBeUndefined();
    expect(screen.getByTestId('react-segments')).toBeTruthy();
    visualViewport.height = 500;
    act(() => viewportHandlers.get('resize')?.());
    expect(mockScrollHeaderBy).toHaveBeenLastCalledWith(222);
    expect(mockScrollHeaderToOffset).not.toHaveBeenCalled();
    field.measureInWindow.mockImplementation(
      (callback: (...bounds: number[]) => void) => callback(0, 428, 320, 60),
    );
    act(() => viewportHandlers.get('resize')?.());
    expect(mockScrollHeaderBy).toHaveBeenCalledTimes(1);
  });

  // A desktop modal mounts this page while it is still scaling in, and Web
  // layout events report the scaled box.
  it('sizes the Web pager from untransformed header heights', () => {
    platformEnv.isNative = false;
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = false;
    renderPager(['addressBook']);

    mockStackOffsetHeight = 128;
    act(() =>
      mockHeaderLayout?.({ nativeEvent: { layout: { height: 121.6 } } }),
    );
    expect(mockPagerHeights?.headerHeight).toBe(128);
    // The modal overshoots past 1x before it settles.
    act(() =>
      mockHeaderLayout?.({ nativeEvent: { layout: { height: 128.55 } } }),
    );
    expect(mockPagerHeights?.headerHeight).toBe(128);

    mockStackOffsetHeight = 56;
    act(() =>
      mockStickyHeaderLayout?.({ nativeEvent: { layout: { height: 53.2 } } }),
    );
    expect(mockPagerHeights?.stickyHeaderHeight).toBe(56);
  });

  it('sizes the native pager header from the layout event', () => {
    renderPager();
    mockStackOffsetHeight = 128;
    act(() =>
      mockHeaderLayout?.({ nativeEvent: { layout: { height: 239.2 } } }),
    );
    expect(mockPagerHeights?.headerHeight).toBe(240);
  });

  it.each(['touch', 'wheel', 'page', 'drag', 'unmount'])(
    'cancels queued focus work after %s',
    (interruption) => {
      const frames: FrameRequestCallback[] = [];
      globalThis.requestAnimationFrame = jest.fn(
        (callback: FrameRequestCallback) => {
          frames.push(callback);
          return frames.length;
        },
      );
      const { field, unmount } = renderPager(
        interruption === 'page' ? ['addressBook'] : undefined,
      );
      showKeyboard();
      expect(frames).toHaveLength(1);
      switch (interruption) {
        case 'touch':
          fireEvent.touchStart(screen.getByTestId('pager-viewport'));
          break;
        case 'wheel':
          fireEvent.wheel(screen.getByTestId('pager-viewport'));
          break;
        case 'page':
          act(() => mockPageSelected?.({ nativeEvent: { position: 1 } }));
          break;
        case 'drag':
          act(() =>
            mockPageScrollStateChanged?.({
              nativeEvent: { pageScrollState: 'dragging' },
            }),
          );
          break;
        default:
          unmount();
      }
      act(() => frames.shift()?.(0));
      expect(field.measureInWindow).not.toHaveBeenCalled();
      expect(mockScrollHeaderToOffset).not.toHaveBeenCalled();
      expect(mockScrollHeaderBy).not.toHaveBeenCalled();
      if (interruption === 'unmount') {
        expect(mockKeyboardListeners.size).toBe(0);
      }
      if (interruption !== 'unmount') {
        showKeyboard();
        if (interruption === 'touch' || interruption === 'wheel') {
          expect(frames).toHaveLength(1);
          act(() => frames.shift()?.(0));
          expect(field.measureInWindow).toHaveBeenCalledTimes(1);
          expect(mockScrollHeaderToOffset).toHaveBeenLastCalledWith(222);
        } else {
          expect(frames).toHaveLength(0);
          expect(field.measureInWindow).not.toHaveBeenCalled();
        }
      }
    },
  );
  // The private entries never arrive here (the read is mocked out), so only
  // the wait can end the hold.
  it.each(['private', undefined] as const)(
    'holds the Zcash account list only for a send from a private pool (%s)',
    (senderAddressForm) => {
      jest.useFakeTimers();
      try {
        mockShowWalletAccounts = true;
        render(
          <RecipientQuickSelect
            networkId="zec--0"
            senderAddressForm={senderAddressForm}
            activeTab="account"
            hideTabs={['recent', 'addressBook']}
            pagerHeader={null}
          />,
        );
        const isHeld = senderAddressForm === 'private';
        expect(mockNativeRows?.length === 0).toBe(isHeld);
        act(() => {
          jest.advanceTimersByTime(300);
        });
        expect(mockNativeRows?.length).toBeGreaterThan(0);
      } finally {
        jest.useRealTimers();
      }
    },
  );
  // OK-70577: Android's list keeps a row that stays in the list where it is on
  // screen. A search puts the wallets whose name matches above it, so the list
  // was left scrolled under the open pager header and its rows were drawn over
  // the address input. Each applied search has to start a new list there.
  it.each([
    { platform: 'Android', newLists: 1 },
    { platform: 'iOS', newLists: 0 },
  ])(
    'starts a new account list for a new search on Android only ($platform)',
    ({ platform, newLists }) => {
      platformEnv.isNativeIOS = platform === 'iOS';
      platformEnv.isNativeAndroid = platform === 'Android';
      mockShowWalletAccounts = true;
      const renderPicker = (searchKey?: string) => (
        <RecipientQuickSelect
          networkId="evm--1"
          activeTab="account"
          hideTabs={['recent', 'addressBook']}
          pagerHeader={null}
          searchKey={searchKey}
          isSearchMode={!!searchKey}
        />
      );
      const { rerender } = render(renderPicker());
      mockNativeListMounts = 0;

      rerender(renderPicker('a'));
      expect(mockNativeListMounts).toBe(newLists);

      // The same search keeps its list.
      rerender(renderPicker('a'));
      expect(mockNativeListMounts).toBe(newLists);
    },
  );
});
