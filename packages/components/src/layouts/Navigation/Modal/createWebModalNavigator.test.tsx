/** @jest-environment jsdom */

import {
  type ComponentType,
  type ReactNode,
  createContext,
  useContext,
  useMemo,
} from 'react';

import { act, render, within } from '@testing-library/react';

import { ERootRoutes } from '@onekeyhq/shared/src/routes/root';

import { RootModalRouteKeyContext } from '../../../hooks/useModalNavigatorContext';

import createWebModalNavigator from './createWebModalNavigator';

type IModalFixture = {
  key: string;
  stackBackdrop?: 'shared' | 'separate';
  instant?: boolean;
};

type IRootRoute = {
  key: string;
  name: string;
  params?: { presentation: string };
};
type IRootState = { index: number; routes: IRootRoute[] };
type IRootFixture = {
  getState: () => IRootState;
  addListener: (name: string, callback: () => void) => () => void;
};

const mockModalContext = createContext<{
  modal: IModalFixture;
  root: IRootFixture;
}>({
  modal: { key: '' },
  root: {
    getState: () => ({ routes: [], index: 0 }),
    addListener: () => () => undefined,
  },
});

function MockNavigationContent({ children }: { children: ReactNode }) {
  return children;
}

jest.mock('@react-navigation/core', () => ({
  StackRouter: () => undefined,
  createNavigatorFactory: (Navigator: ComponentType) => () => ({ Navigator }),
  useNavigationBuilder: () => {
    const { modal, root } = useContext(mockModalContext);
    return {
      state: { routes: [{ key: modal.key }], index: 0 },
      descriptors: {
        [modal.key]: {
          render: () => null,
          options: {
            stackBackdrop: modal.stackBackdrop,
            disableEnterExitAnimation: modal.instant,
          },
        },
      },
      navigation: {
        getParent: () => ({ getParent: () => root }),
        addListener: () => () => undefined,
      },
      NavigationContent: MockNavigationContent,
    };
  },
}));

jest.mock('@react-navigation/stack', () => ({
  StackView: () => null,
}));
jest.mock('../../../hooks', () => ({
  useBackHandler: () => undefined,
}));
let mockIsWide = true;
let mockScreenHeight = 800;
jest.mock('@onekeyhq/components/src/hooks/useStyle', () => ({
  useMedia: () => ({ gtMd: mockIsWide }),
}));
jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: mockScreenHeight }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({}));
jest.mock('../../../primitives/Stack', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Stack = React.forwardRef<
    HTMLDivElement,
    {
      children?: ReactNode;
      testID?: string;
      height?: string;
      style?: React.CSSProperties;
    }
  >(function TestStack({ children, testID, height, style }, ref) {
    return (
      <div data-testid={testID} ref={ref} data-height={height} style={style}>
        {children}
      </div>
    );
  });
  return { Stack, XStack: Stack, YStack: Stack };
});

const { Navigator } = createWebModalNavigator();
const FixtureNavigator = Navigator as ComponentType;

function TestModal({
  modal,
  root,
}: {
  modal: IModalFixture;
  root: IRootFixture;
}) {
  const value = useMemo(() => ({ modal, root }), [modal, root]);
  return (
    <div data-testid={modal.key}>
      <RootModalRouteKeyContext.Provider value={modal.key}>
        <mockModalContext.Provider value={value}>
          <FixtureNavigator />
        </mockModalContext.Provider>
      </RootModalRouteKeyContext.Provider>
    </div>
  );
}

function TestModals({
  root,
  modals,
}: {
  root: IRootFixture;
  modals: IModalFixture[];
}) {
  return modals.map((modal) => (
    <TestModal key={modal.key} modal={modal} root={root} />
  ));
}

it('keeps surviving depth after a separate picker and releases its route on unmount', () => {
  const first = { key: 'first' };
  const second = { key: 'second' };
  const flat: IModalFixture = { key: 'picker', stackBackdrop: 'separate' };
  const replacement = { key: 'replacement' };
  let state: IRootState;
  const listeners = new Set<() => void>();
  const root = {
    getState: () => state,
    addListener: (_name: string, callback: () => void) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  const frames: FrameRequestCallback[] = [];
  const originalRequestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) =>
    frames.push(callback);
  const activeState = (modals: IModalFixture[]) => ({
    index: modals.length,
    routes: [
      { key: 'main', name: ERootRoutes.Main },
      ...modals.map(({ key }) => ({ key, name: ERootRoutes.Modal })),
    ],
  });

  const renderModals = (testRoot: IRootFixture, modals: IModalFixture[]) => (
    <TestModals root={testRoot} modals={modals} />
  );
  state = activeState([first, second]);
  const view = render(renderModals(root, [first, second]));
  const update = (active: IModalFixture[], mounted = active) => {
    state = activeState(active);
    act(() => listeners.forEach((listener) => listener()));
    view.rerender(renderModals(root, mounted));
    act(() => frames.splice(0).forEach((frame) => frame(0)));
  };
  const inModal = (modal: IModalFixture) => within(view.getByTestId(modal.key));
  const screenFor = (modal: IModalFixture) =>
    inModal(modal).getByTestId('APP-Modal-Screen');
  const separateBackdrop = () =>
    inModal(flat).getByTestId('app-modal-stacked-backdrop');

  try {
    update([first, second, flat]);
    expect(listeners.size).toBe(1);
    expect(screenFor(first).style.transform).toBe(
      'translateY(-30px) scale(0.95)',
    );
    expect(screenFor(second).style.transform).toBe('');
    expect(separateBackdrop().style.opacity).toBe('1');

    update([first, second], [first, second, flat]);
    expect(screenFor(flat).style.opacity).toBe('0');
    expect(separateBackdrop().style.opacity).toBe('0');
    update([first, second]);
    update([first, second, replacement]);
    expect(screenFor(first).style.transform).toBe(
      'translateY(-60px) scale(0.9)',
    );
    expect(screenFor(second).style.transform).toBe(
      'translateY(-30px) scale(0.95)',
    );
    expect(screenFor(replacement).style.opacity).toBe('1');
    expect(view.queryByTestId('app-modal-stacked-backdrop')).toBeNull();

    update([]);
    expect(listeners.size).toBe(0);
  } finally {
    view.unmount();
    globalThis.requestAnimationFrame = originalRequestFrame;
  }
});

it('resyncs an open modal across the breakpoint and uses the latest layout when it closes', () => {
  const modal = { key: 'settings' };
  const mainRoute = { key: 'main', name: ERootRoutes.Main };
  let state: IRootState = {
    index: 1,
    routes: [mainRoute, { key: modal.key, name: ERootRoutes.Modal }],
  };
  const listeners = new Set<() => void>();
  const root: IRootFixture = {
    getState: () => state,
    addListener: (_name, callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  const frames: FrameRequestCallback[] = [];
  const originalRequestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) =>
    frames.push(callback);
  mockIsWide = false;
  const renderModal = (testRoot: IRootFixture, testModal: IModalFixture) => (
    <TestModal root={testRoot} modal={testModal} />
  );
  const view = render(renderModal(root, modal));

  try {
    act(() => frames.splice(0).forEach((frame) => frame(0)));
    const screen = view.getByTestId('APP-Modal-Screen');
    const backdrop = view.getByTestId('app-modal-stacks-backdrop');
    expect(screen.style.transform).toBe('translateY(0px)');
    expect(backdrop.style.opacity).toBe('0');
    expect(screen.dataset.height).toBe('100%');

    state = {
      index: 1,
      routes: [
        mainRoute,
        {
          key: modal.key,
          name: ERootRoutes.Modal,
          params: { presentation: 'formSheet' },
        },
      ],
    };
    view.rerender(renderModal(root, modal));
    expect(screen.dataset.height).toBe('72%');

    mockIsWide = true;
    view.rerender(renderModal(root, modal));
    expect(screen.style.transform).toBe('');
    expect(screen.style.opacity).toBe('1');
    expect(backdrop.style.opacity).toBe('1');
    expect(listeners.size).toBe(1);

    state = { index: 0, routes: [mainRoute] };
    act(() => listeners.forEach((listener) => listener()));
    expect(screen.style.opacity).toBe('0');
    expect(screen.style.transform).toBe('scale(0.95)');
    expect(backdrop.style.opacity).toBe('0');

    mockIsWide = false;
    mockScreenHeight = 750;
    view.rerender(renderModal(root, modal));
    expect(screen.style.opacity).toBe('');
    expect(screen.style.transform).toBe('translateY(750px)');
  } finally {
    view.unmount();
    globalThis.requestAnimationFrame = originalRequestFrame;
    mockIsWide = true;
    mockScreenHeight = 800;
  }
});
