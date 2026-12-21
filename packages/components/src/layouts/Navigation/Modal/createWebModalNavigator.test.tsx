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
  dimsWhenCovered?: boolean;
  instant?: boolean;
};

type IRootRoute = { key: string; name: string };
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
            dimsWhenCovered: modal.dimsWhenCovered,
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
    { children?: ReactNode; testID?: string; style?: React.CSSProperties }
  >(function TestStack({ children, testID, style }, ref) {
    return (
      <div data-testid={testID} ref={ref} style={style}>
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

// QA 086: every modal that could open over an Earn window had to ask for the
// backdrop itself, and the wallet's confirmation never did
describe('a window that asks to be dimmed under whatever covers it', () => {
  const windowUnder: IModalFixture = { key: 'window', dimsWhenCovered: true };
  const confirmation: IModalFixture = { key: 'confirmation' };
  const activeState = (modals: IModalFixture[]) => ({
    index: modals.length,
    routes: [
      { key: 'main', name: ERootRoutes.Main },
      ...modals.map(({ key }) => ({ key, name: ERootRoutes.Modal })),
    ],
  });
  // The fixtures arrive as arguments, so no prop is made where it is passed
  const renderModals = (testRoot: IRootFixture, modals: IModalFixture[]) => (
    <TestModals root={testRoot} modals={modals} />
  );
  const mount = (initial: IModalFixture[]) => {
    let state: IRootState = activeState(initial);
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
    const view = render(renderModals(root, initial));
    act(() => frames.splice(0).forEach((frame) => frame(0)));
    return {
      view,
      update: (active: IModalFixture[], mounted = active) => {
        state = activeState(active);
        act(() => listeners.forEach((listener) => listener()));
        view.rerender(renderModals(root, mounted));
        act(() => frames.splice(0).forEach((frame) => frame(0)));
      },
      inModal: (modal: IModalFixture) => within(view.getByTestId(modal.key)),
      done: () => {
        view.unmount();
        globalThis.requestAnimationFrame = originalRequestFrame;
      },
    };
  };

  it('keeps the last backdrop through exit renders without relighting it on quick reopen', () => {
    const { update, inModal, done } = mount([windowUnder]);
    const replacement = { key: 'replacement' };
    try {
      const backdrop = inModal(windowUnder).getByTestId(
        'app-modal-stacks-backdrop',
      );
      // A closing route can still update its header while StackView keeps it mounted.
      update([], [windowUnder]);
      expect(
        inModal(windowUnder).getByTestId('APP-Modal-Screen').style.opacity,
      ).toBe('0');
      expect(
        inModal(windowUnder).queryByTestId('app-modal-stacks-backdrop'),
      ).toBe(backdrop);
      expect(backdrop.style.opacity).toBe('0');

      update([replacement], [windowUnder, replacement]);
      expect(backdrop.style.opacity).toBe('0');
      const next = inModal(replacement).getByTestId(
        'app-modal-stacks-backdrop',
      );
      expect(next.style.opacity).toBe('1');
      update([replacement]);
      expect(backdrop.isConnected).toBe(false);
      expect(next.isConnected).toBe(true);
    } finally {
      done();
    }
  });

  it('preserves an inherited backdrop and flat geometry while both windows close', () => {
    const both = [windowUnder, confirmation];
    const { update, inModal, done } = mount(both);
    try {
      const under = inModal(windowUnder).getByTestId('APP-Modal-Screen');
      Object.defineProperties(under, {
        offsetWidth: { value: 1040 },
        offsetHeight: { value: 700 },
      });
      const top = inModal(confirmation);
      const screen = top.getByTestId('APP-Modal-Screen');
      const dimmer = top.getByTestId('app-modal-stacked-backdrop');
      update([windowUnder], both);
      expect(top.queryByTestId('app-modal-stacked-backdrop')).toBe(dimmer);
      expect(dimmer.style.opacity).toBe('0');
      expect(screen.style.maxWidth).toBe('');
      expect(screen.style.maxHeight).toBe('');
      expect(under.style.transform).toBe('');

      update([], both);
      expect(dimmer.isConnected).toBe(true);
      expect(
        inModal(windowUnder).getByTestId('app-modal-stacks-backdrop').style
          .opacity,
      ).toBe('0');
      update([]);
      expect(dimmer.isConnected).toBe(false);
    } finally {
      done();
    }
  });

  it('gives a modal with no flag of its own the backdrop, and keeps the window in place', () => {
    const { update, inModal, done } = mount([windowUnder]);
    try {
      update([windowUnder, confirmation]);
      expect(
        inModal(confirmation).getByTestId('app-modal-stacked-backdrop').style
          .opacity,
      ).toBe('1');
      // Under a window over it, as under a page: no step back, no shrink
      expect(
        inModal(windowUnder).getByTestId('APP-Modal-Screen').style.transform,
      ).toBe('');
    } finally {
      done();
    }
  });

  it('does so for a modal mounted in the same pass as the window', () => {
    const { inModal, done } = mount([windowUnder, confirmation]);
    try {
      expect(
        inModal(confirmation).queryByTestId('app-modal-stacked-backdrop'),
      ).not.toBeNull();
    } finally {
      done();
    }
  });

  it('leaves a window that does not ask as it was', () => {
    const plain: IModalFixture = { key: 'plain' };
    const { update, inModal, done } = mount([plain]);
    try {
      update([plain, confirmation]);
      expect(
        inModal(confirmation).queryByTestId('app-modal-stacked-backdrop'),
      ).toBeNull();
      expect(
        inModal(plain).getByTestId('APP-Modal-Screen').style.transform,
      ).toBe('translateY(-30px) scale(0.95)');
    } finally {
      done();
    }
  });

  it("keeps a covering modal's own choice of a shared backdrop", () => {
    const shared: IModalFixture = { key: 'shared', stackBackdrop: 'shared' };
    const { update, inModal, done } = mount([windowUnder]);
    try {
      update([windowUnder, shared]);
      expect(
        inModal(shared).queryByTestId('app-modal-stacked-backdrop'),
      ).toBeNull();
    } finally {
      done();
    }
  });
});
