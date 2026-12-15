/** @jest-environment jsdom */
// Navigation and layout primitives are stubbed; the page-overlay owner and its
// registry are the real ones.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import type { ReactNode } from 'react';

import { OverlayPageHostScope } from '@onekeyfe/react-native-native-overlay';
import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/native';
import { act, render } from '@testing-library/react';

import { ETabRoutes } from '@onekeyhq/shared/src/routes';

import { PerpTabNavigatorLayout } from './PerpTabNavigatorLayout';

import type { NavigationProp, ParamListBase } from '@react-navigation/native';

// The package alias maps to a component stub in Jest, so the real owner and
// registry are loaded by path.
const { PageOverlayOwner } =
  // eslint-disable-next-line import-path/parent-depth -- The package alias maps to a component stub in Jest.
  jest.requireActual<
    typeof import('@onekeyhq/components/src/layouts/Page/PageOverlayOwner')
  >('../../../../../components/src/layouts/Page/PageOverlayOwner');
const { mountImperativeOverlay } =
  // eslint-disable-next-line import-path/parent-depth -- The package alias maps to a component stub in Jest.
  jest.requireActual<
    typeof import('@onekeyhq/components/src/shared/imperativeOverlayMount')
  >('../../../../../components/src/shared/imperativeOverlayMount');

let mockIsTwoColumn = true;
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  ...(() => {
    const React = jest.requireActual<typeof import('react')>('react');
    const Scope = React.createContext<{
      hostKey?: string;
      ownerKey?: string;
    }>({});
    return {
      useOverlayPageScope: () => React.useContext(Scope),
      OverlayPageHostScope: ({
        children,
        hostKey,
      }: {
        children?: ReactNode;
        hostKey: string;
      }) => <Scope.Provider value={{ hostKey }}>{children}</Scope.Provider>,
      OverlayPageOwnerScope: ({
        children,
        ownerKey,
      }: {
        children?: ReactNode;
        ownerKey: string;
      }) => {
        const { hostKey } = React.useContext(Scope);
        return (
          <Scope.Provider value={{ hostKey, ownerKey }}>
            {children}
          </Scope.Provider>
        );
      },
      overlayStore: { setPageVisible: () => {}, removePage: () => {} },
    };
  })(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    useIsFocused: () => true,
    useNavigation: () => ({}),
    useRoute: () => ({ key: 'tab', name: 'Perp' }),
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    InPagePaneContext: React.createContext(undefined),
    YStack: Box,
    useIsInPageTwoColumn: () => mockIsTwoColumn,
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useScrollContentTabBarOffset: () => 0,
    rootNavigationRef: { current: undefined },
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 1200, height: 800 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
  useSharedValue: (value: unknown) => ({ value }),
}));
jest.mock('../../../components/InPageTwoColumn/useColumnPush', () => ({
  useColumnPush: () => ({ isRightWide: false }),
}));
jest.mock('../../../components/InPageTwoColumn/useScreensSlide', () => ({
  useScreensSlide: () => ({ isClosing: false }),
}));
jest.mock('../hooks/usePerpsTradingUiMode', () => ({
  usePerpsSavedTradingUiMode: () => 'pro',
}));
jest.mock('../router', () => ({ PagePerp: () => null }));
// The chart page renders a <Page>, which brings in a page-overlay owner.
jest.mock('../pages/MobilePerpMarketRoute', () => ({
  MobilePerpMarketRoute: () => {
    const { PageOverlayOwner: ChartPageOwner } =
      // eslint-disable-next-line import-path/parent-depth -- The package alias maps to a component stub in Jest.
      jest.requireActual<
        typeof import('@onekeyhq/components/src/layouts/Page/PageOverlayOwner')
      >('../../../../../components/src/layouts/Page/PageOverlayOwner');
    return (
      <ChartPageOwner>
        <div>chart</div>
      </ChartPageOwner>
    );
  },
}));

type INavigation = NavigationProp<ParamListBase>;

const route = { key: 'perp-1', name: ETabRoutes.Perp };
const navigation = {
  getState: () => ({ key: 'perp-stack', index: 0, routes: [route] }),
  getParent: () => undefined,
  addListener: () => () => {},
  setOptions: () => {},
} as unknown as INavigation;

function renderLayout() {
  const tree = () => (
    <OverlayPageHostScope hostKey="main">
      <PerpTabNavigatorLayout
        state={{ index: 0, routes: [route] } as never}
        descriptors={{ [route.key]: { navigation, route } } as never}
      >
        <NavigationContext.Provider value={navigation}>
          <NavigationRouteContext.Provider value={route}>
            <PageOverlayOwner>
              <div>trade form</div>
            </PageOverlayOwner>
          </NavigationRouteContext.Provider>
        </NavigationContext.Provider>
      </PerpTabNavigatorLayout>
    </OverlayPageHostScope>
  );
  const view = render(tree());
  return { rerender: () => view.rerender(tree()) };
}

async function openDialogFromTradeForm() {
  const onPageUnavailable = jest.fn();
  const handle = mountImperativeOverlay({
    target: 'page',
    page: { hostKey: 'main', ownerKey: route.key },
    node: <div>leverage</div>,
    onPageUnavailable,
  });
  await act(async () => {
    await Promise.resolve();
  });
  handle.destroy();
  return onPageUnavailable;
}

describe('PerpTabNavigatorLayout page overlays', () => {
  it('keeps the trade form able to open dialogs after the chart column goes away', async () => {
    mockIsTwoColumn = true;
    const { rerender } = renderLayout();

    // Rotating to portrait unmounts the chart column.
    mockIsTwoColumn = false;
    act(() => {
      rerender();
    });

    expect(await openDialogFromTradeForm()).not.toHaveBeenCalled();
  });
});
