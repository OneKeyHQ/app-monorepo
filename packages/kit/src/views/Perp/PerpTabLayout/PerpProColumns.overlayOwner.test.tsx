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

import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import { PerpProColumns } from './PerpProColumns.native';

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
const mockRoute = { key: 'perp-1', name: ETabRoutes.Perp };
const mockNavigation = {
  getState: () => ({ key: 'perp-stack', index: 0, routes: [mockRoute] }),
  getParent: () => undefined,
  addListener: () => () => {},
  setOptions: () => {},
} as unknown as INavigation;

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
    useNavigation: () => mockNavigation,
    useRoute: () => mockRoute,
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    InPagePaneContext: React.createContext(undefined),
    XStack: Box,
    YStack: Box,
    useIsInPageTwoColumn: () => mockIsTwoColumn,
    useTabSceneWindow: () => ({ width: 1200, height: 800 }),
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useScrollContentTabBarOffset: () => 0,
    rootNavigationRef: {
      current: {
        addListener: () => () => undefined,
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { index: 0, routes: [mockRoute] },
            },
          ],
        }),
      },
    },
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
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

function renderLayout() {
  const tree = () => (
    <OverlayPageHostScope hostKey="main">
      <NavigationContext.Provider value={mockNavigation}>
        <NavigationRouteContext.Provider value={mockRoute}>
          <PerpProColumns>
            <PageOverlayOwner>
              <div>trade form</div>
            </PageOverlayOwner>
          </PerpProColumns>
        </NavigationRouteContext.Provider>
      </NavigationContext.Provider>
    </OverlayPageHostScope>
  );
  const view = render(tree());
  return { rerender: () => view.rerender(tree()) };
}

async function openDialogFromTradeForm() {
  const onPageUnavailable = jest.fn();
  const handle = mountImperativeOverlay({
    target: 'page',
    page: { hostKey: 'main', ownerKey: mockRoute.key },
    node: <div>leverage</div>,
    onPageUnavailable,
  });
  await act(async () => {
    await Promise.resolve();
  });
  handle.destroy();
  return onPageUnavailable;
}

describe('PerpProColumns page overlays', () => {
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
