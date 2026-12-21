/** @jest-environment jsdom */

import * as React from 'react';

import { act, render } from '@testing-library/react';

import { useScrollContentRegistration } from '../../../components/src/composite/ScrollContentRegistration';
import { Table } from '../../../components/src/composite/Table';
import { TabsContext } from '../../../components/src/composite/Tabs/context';
import { Tab } from '../../../components/src/composite/Tabs/Tab';

import { AppPager } from './AppPager';
import { AppPagerContent } from './AppPager/AppPagerContent';
import { useAppPager } from './AppPager/context';
import { useAppPagerPage } from './AppPager/useAppPagerPage';

import type { IAppPagerRef } from './AppPager/types';
import type { IRegisterScrollContent } from '../../../components/src/composite/ScrollContentRegistration';

function mockBox({
  children,
  ref,
}: React.PropsWithChildren<{ ref?: React.Ref<HTMLDivElement> }>) {
  return <div ref={ref}>{children}</div>;
}

jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<
    typeof import('../../../components/src/composite/ScrollContentRegistration')
  >('../../../components/src/composite/ScrollContentRegistration'),
  YStack: mockBox,
  useMedia: () => ({ gtMd: true }),
  getTokenValue: () => 0,
  useThemeName: () => 'light',
  withStaticProperties: Object.assign,
}));
jest.mock('react-native', () => ({
  View: mockBox,
  Pressable: mockBox,
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../../components/src/primitives', () => ({
  YStack: mockBox,
  XStack: mockBox,
  Stack: mockBox,
  SizableText: mockBox,
}));
jest.mock('../../../components/src/primitives/Haptics', () => ({
  Haptics: {},
  ImpactFeedbackStyle: {},
}));
jest.mock('../../../components/src/actions/IconButton', () => ({
  IconButton: () => null,
}));
jest.mock('../../../components/src/layouts/ListView', () => ({
  ListView: () => null,
}));
jest.mock('../../../components/src/composite/Table/components', () => ({
  Column: () => null,
  MemoHeaderColumn: () => null,
}));
jest.mock('react-native-reanimated', () => ({
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
}));
const mockRegisterContent = jest.fn(() => jest.fn());
const mockRestoreScrollPosition = jest.fn(() => true);
let mockRouteActive = true;
let mockScrollOwner: HTMLElement | null = null;
const mockPageIndex = React.createContext(0);
let mockFocusedIndex = 0;
jest.mock('react-native-pager-view', () => ({
  WebCollapsiblePagerView: ({
    children,
    ref,
    header,
    stickyHeader,
    isActive,
  }: React.PropsWithChildren<{
    ref?: React.Ref<unknown>;
    header?: React.ReactNode;
    stickyHeader?: React.ReactNode;
    isActive?: boolean;
  }>) => {
    mockRouteActive = isActive ?? true;
    React.useImperativeHandle(ref, () => ({
      setPage: () => {},
      setPageWithoutAnimation: () => {},
      restoreScrollPosition: mockRestoreScrollPosition,
    }));
    return (
      <>
        {header}
        {stickyHeader}
        {React.Children.map(children, (child, index) => (
          <mockPageIndex.Provider value={index}>{child}</mockPageIndex.Provider>
        ))}
      </>
    );
  },
  useWebCollapsiblePagerPage: () => ({
    isFocused: React.useContext(mockPageIndex) === mockFocusedIndex,
    isRouteActive: mockRouteActive,
    owner: mockScrollOwner,
    content: null,
    contentHeight: undefined,
    width: 800,
    height: 400,
    scrollTop: 70,
    pendingRouteScrollTop: null,
    registerContent: mockRegisterContent,
  }),
  NativeScroller: ({
    children,
    ref,
    pagerScrollKey,
  }: React.PropsWithChildren<{
    ref?: React.Ref<unknown>;
    pagerScrollKey?: string;
  }>) => {
    const node = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
      node.current?.setAttribute('data-collapsible-pager-active', 'true');
      node.current?.style.setProperty(
        '--ok-collapsible-pager-header-inset',
        '0px',
      );
      node.current?.style.setProperty(
        '--ok-collapsible-pager-sticky-inset',
        '0px',
      );
    }, []);
    React.useImperativeHandle(
      ref,
      () => ({
        getScrollableNode: () => node.current,
        scrollTo: ({ y }: { y: number }) => {
          if (node.current) node.current.scrollTop = y;
        },
      }),
      [],
    );
    return (
      <div
        ref={node}
        data-testid="pager-owner"
        data-scroll-key={pagerScrollKey}
      >
        {children}
      </div>
    );
  },
}));

const table = (
  <Table
    tabIntegrated
    scrollEnabled={false}
    columns={[]}
    dataSource={[{ id: '1' }]}
    keyExtractor={(item) => item.id}
  />
);

function RegistrationProbe({
  onRegister,
}: {
  onRegister: (register: IRegisterScrollContent | undefined) => void;
}) {
  onRegister(useScrollContentRegistration());
  return null;
}

const originalResizeObserver = globalThis.ResizeObserver;
const observerDisconnect = jest.fn();
const resizeCallbacks: Array<() => void> = [];
beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      resizeCallbacks.push(() => callback([], this));
    }
    observe() {}
    unobserve() {}
    disconnect = observerDisconnect;
  };
});

afterAll(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

function LegacyContainer({
  children,
  entries,
  remeasure,
}: React.PropsWithChildren<{
  entries: React.ContextType<
    typeof TabsContext
  >['scrollTabElementsRef']['current'];
  remeasure?: () => void;
}>) {
  const inherited = React.useContext(TabsContext);
  const value = React.useMemo(
    () => ({
      ...inherited,
      scrollTabElementsRef: { current: entries },
      requestRemeasure: remeasure,
    }),
    [inherited, entries, remeasure],
  );
  return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}

describe('Web pager header offsets', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    mockFocusedIndex = 0;
    mockScrollOwner = null;
  });

  function scroll(owner: HTMLElement, top: number) {
    owner.scrollTop = top;
    owner.dispatchEvent(new Event('scroll'));
  }

  function renderPager(
    props: Pick<
      React.ComponentProps<typeof AppPager>,
      'webPerPageHeaderOffset'
    >,
  ) {
    const pages = [
      { key: 'one', name: 'One', children: 'First' },
      { key: 'two', name: 'Two', children: 'Second' },
    ];
    const screen = render(<AppPager pages={pages} {...props} />);
    const owners = screen.getAllByTestId('pager-owner');
    function focus(index: number) {
      mockFocusedIndex = index;
      mockScrollOwner = owners[index];
      screen.rerender(<AppPager pages={pages} {...props} />);
    }
    return { focus, owners, unmount: screen.unmount };
  }

  it('restores each tab after both SDK header writes', () => {
    const { focus, owners } = renderPager({ webPerPageHeaderOffset: true });
    const [first, second] = owners;
    focus(0);
    jest.advanceTimersByTime(32);
    scroll(first, 120);
    focus(1);
    jest.advanceTimersByTime(32);
    scroll(second, 240);

    function expectRestored(index: number, expected: number) {
      const owner = owners[index];
      focus(index);
      scroll(owner, 40);
      requestAnimationFrame(() => scroll(owner, 60));
      jest.advanceTimersByTime(16);
      expect(owner.scrollTop).toBe(60);
      jest.advanceTimersByTime(16);
      expect(owner.scrollTop).toBe(expected);
    }
    expectRestored(0, 120);
    expectRestored(1, 240);
  });

  it.each([0, 16])(
    'keeps the last reading position when switching away %i ms into restoration',
    (delay) => {
      const { focus, owners } = renderPager({ webPerPageHeaderOffset: true });
      const [first] = owners;
      focus(0);
      jest.advanceTimersByTime(32);
      scroll(first, 120);
      focus(1);
      jest.advanceTimersByTime(32);

      focus(0);
      scroll(first, 40);
      const retry = requestAnimationFrame(() => scroll(first, 60));
      jest.advanceTimersByTime(delay);
      focus(1);
      cancelAnimationFrame(retry);
      jest.advanceTimersByTime(32);

      focus(0);
      jest.advanceTimersByTime(32);
      expect(first.scrollTop).toBe(120);
    },
  );

  it('cancels pending restoration on blur and unmount', () => {
    const { focus, owners, unmount } = renderPager({
      webPerPageHeaderOffset: true,
    });
    const [first, second] = owners;
    focus(0);
    scroll(first, 40);
    focus(1);
    jest.advanceTimersByTime(16);
    scroll(second, 60);
    unmount();
    jest.advanceTimersByTime(32);
    expect(first.scrollTop).toBe(40);
    expect(second.scrollTop).toBe(60);
  });

  it('leaves the shared SDK offset unchanged by default', () => {
    const { focus, owners } = renderPager({});
    focus(0);
    scroll(owners[0], 120);
    focus(1);
    scroll(owners[1], 40);
    jest.advanceTimersByTime(32);
    expect(owners[1].scrollTop).toBe(40);
  });
});

describe('Pager and legacy Table content registration', () => {
  it('keeps standalone Table and a Tab without a Container inert', () => {
    const plain = render(table);
    plain.unmount();
    const orphan = render(<Tab name="orphan">{table}</Tab>);
    orphan.unmount();
  });

  it('registers the real legacy Table element and explicit height, then cleans up', () => {
    const entries = {} as React.ContextType<
      typeof TabsContext
    >['scrollTabElementsRef']['current'];
    const remeasure = jest.fn();
    const screen = render(
      <LegacyContainer entries={entries} remeasure={remeasure}>
        <Tab name="legacy">{table}</Tab>
      </LegacyContainer>,
    );
    expect(entries.legacy.element).toBe(screen.container.firstElementChild);
    expect(entries.legacy.height).toBe(460);
    expect(remeasure).toHaveBeenCalledTimes(1);
    screen.unmount();
    expect(entries.legacy).toBeUndefined();
    expect(remeasure).toHaveBeenCalledTimes(2);
  });

  it('does not let a stale cleanup remove a new registration of the same element', () => {
    const entries = {} as React.ContextType<
      typeof TabsContext
    >['scrollTabElementsRef']['current'];
    let register: IRegisterScrollContent | undefined;
    render(
      <LegacyContainer entries={entries}>
        <Tab name="legacy">
          <RegistrationProbe
            onRegister={(value) => {
              register = value;
            }}
          />
        </Tab>
      </LegacyContainer>,
    );
    const element = document.createElement('div');
    const first = register?.(element, 400);
    const second = register?.(element, 600);
    first?.();
    expect(entries.legacy.height).toBe(600);
    second?.();
    expect(entries.legacy).toBeUndefined();
  });

  it('keeps the active page offset while vertical scrolling is locked', () => {
    const owner = document.createElement('div');
    owner.scrollTop = 120;
    mockScrollOwner = owner;
    const pages = [{ key: 'one', name: 'One', children: 'Page' }];
    const screen = render(<AppPager pages={pages} disableVerticalScroll />);
    try {
      owner.scrollTop = 200;
      owner.dispatchEvent(new Event('scroll'));
      expect(owner.scrollTop).toBe(120);

      screen.rerender(<AppPager pages={pages} />);
      owner.scrollTop = 220;
      owner.dispatchEvent(new Event('scroll'));
      expect(owner.scrollTop).toBe(220);
    } finally {
      mockScrollOwner = null;
    }
  });

  it('bridges SDK page geometry and content registration to existing page consumers', () => {
    let current: ReturnType<typeof useAppPagerPage> | undefined;
    function Probe() {
      current = useAppPagerPage();
      return null;
    }
    const screen = render(
      <AppPager
        pages={[
          {
            key: 'one',
            name: 'One',
            children: (
              <AppPagerContent>
                <Probe />
              </AppPagerContent>
            ),
          },
        ]}
      />,
    );
    expect(current).toEqual(
      expect.objectContaining({
        key: 'one',
        name: 'One',
        width: 800,
        height: 400,
        scrollTop: 70,
        isFocused: true,
      }),
    );
    expect(mockRegisterContent).toHaveBeenCalledWith(
      screen.getByTestId('pager-owner').firstElementChild,
    );
    screen.unmount();
  });

  it('forwards route activity and restore requests to the SDK while preserving business content', () => {
    const ref = React.createRef<IAppPagerRef>();
    let business: ReturnType<typeof useAppPager> | undefined;
    const mounts = jest.fn();
    function Content() {
      business = useAppPager();
      React.useEffect(mounts, []);
      return null;
    }
    const pages = [{ key: 'stable', name: 'One', children: <Content /> }];
    const screen = render(<AppPager ref={ref} pages={pages} />);
    expect(mockRouteActive).toBe(true);
    screen.rerender(
      <AppPager ref={ref} pages={pages} isRouteFocused={false} />,
    );
    expect(mockRouteActive).toBe(false);
    expect(ref.current?.restoreScrollPosition?.()).toBe(true);
    expect(mockRestoreScrollPosition).toHaveBeenCalledTimes(1);
    act(() => business?.scrollToTop());
    expect(
      screen.getByTestId('pager-owner').getAttribute('data-scroll-key'),
    ).toBe('stable:1');
    expect(mounts).toHaveBeenCalledTimes(1);
    expect(ref.current?.getFocusedTab()).toBe('One');
    screen.unmount();
  });
});
