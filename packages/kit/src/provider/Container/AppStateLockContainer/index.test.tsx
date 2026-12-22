/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */
import type { ReactNode, Ref } from 'react';
import { useEffect } from 'react';

import { AppStateLockContainer } from '.';

import { act, render } from '@testing-library/react';

import { useIOSBootRecoveryMainUIVisibility } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
let mockLocked = true;
let mockMountLock: () => void;
let mockLayer: HTMLDivElement;
let mockToastsSuppressed = false;
const mockAppStateLockProps = jest.fn<void, [Record<string, unknown>]>();
jest.mock('@onekeyhq/components', () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  Spinner: () => null,
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  // `@onekeyhq/components/src/actions/Toast` maps to this same mock.
  setToastsSuppressed: (suppressed: boolean) => {
    mockToastsSuppressed = suppressed;
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { servicePassword: { unLockApp: jest.fn() } },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockLocked],
}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@onekeyhq/shared/src/performance/deviceMemory', () => ({
  IS_LOW_END_DEVICE: false,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('./components/AppStateUpdater', () => ({
  AppStateUpdater: () => null,
}));
jest.mock('./components/AppStateLock', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { createPortal } =
    jest.requireActual<typeof import('react-dom')>('react-dom');
  return {
    __esModule: true,
    default: function MockLock({
      lockContainerRef,
      ...rest
    }: {
      lockContainerRef: Ref<HTMLDivElement>;
      [key: string]: unknown;
    }) {
      mockAppStateLockProps(rest);
      const [ready, setReady] = React.useState(false);
      mockMountLock = () => setReady(true);
      return ready
        ? createPortal(<div ref={lockContainerRef}>Lock</div>, mockLayer)
        : null;
    },
  };
});
it('protects body portals when the lock node mounts a commit late and restores inert state', async () => {
  jest.useFakeTimers();
  mockLocked = true;
  mockLayer = document.createElement('div');
  document.body.appendChild(mockLayer);
  const portal = document.createElement('div');
  portal.inert = false;
  document.body.appendChild(portal);
  const alreadyInert = document.createElement('div');
  alreadyInert.inert = true;
  document.body.appendChild(alreadyInert);
  const view = render(
    <AppStateLockContainer>
      <button type="button">Background</button>
    </AppStateLockContainer>,
  );
  expect(portal.inert).toBe(false);
  await act(async () => mockMountLock());
  expect(view.container.inert).toBe(true);
  expect(portal.inert).toBe(true);
  expect(mockLayer.inert).not.toBe(true);
  const latePortal = document.createElement('div');
  latePortal.inert = false;
  await act(async () => {
    document.body.appendChild(latePortal);
  });
  expect(latePortal.inert).toBe(true);
  mockLocked = false;
  view.rerender(
    <AppStateLockContainer>
      <button type="button">Background</button>
    </AppStateLockContainer>,
  );
  expect(portal.inert).toBe(false);
  expect(latePortal.inert).toBe(false);
  expect(alreadyInert.inert).toBe(true);
  view.unmount();
  mockLayer.remove();
  portal.remove();
  latePortal.remove();
  alreadyInert.remove();
  jest.useRealTimers();
});

it('lifts toast suppression before a tree that mounts with the unlock runs its effects', () => {
  mockLocked = true;
  mockLayer = document.createElement('div');
  document.body.appendChild(mockLayer);
  const seenInEffect: boolean[] = [];
  function Probe() {
    useEffect(() => {
      seenInEffect.push(mockToastsSuppressed);
    }, []);
    return null;
  }
  const view = render(<AppStateLockContainer>{null}</AppStateLockContainer>);
  expect(mockToastsSuppressed).toBe(true);
  mockLocked = false;
  // The low-memory cold start mounts the app tree only once unlocked.
  view.rerender(
    <AppStateLockContainer>
      <Probe />
    </AppStateLockContainer>,
  );
  expect(seenInEffect).toEqual([false]);
  view.unmount();
  mockLayer.remove();
});

it('does not attach boot-recovery onLayout to the outer AppStateLock wrapper', () => {
  mockLocked = true;
  mockAppStateLockProps.mockClear();
  mockLayer = document.createElement('div');
  document.body.appendChild(mockLayer);
  const view = render(<AppStateLockContainer>{null}</AppStateLockContainer>);
  const lastProps = mockAppStateLockProps.mock.calls.at(-1)?.[0];
  expect(lastProps).toBeDefined();
  expect(lastProps?.onLayout).toBeUndefined();
  view.unmount();
  mockLayer.remove();
});

it('hides covered mounted navigation children from iOS boot recovery while locked and restores visibility on unlock without unmounting', () => {
  mockLocked = false;
  mockLayer = document.createElement('div');
  document.body.appendChild(mockLayer);
  let mountCount = 0;
  let unmountCount = 0;
  const seenVisibility: boolean[] = [];

  function NavChildProbe() {
    const visible = useIOSBootRecoveryMainUIVisibility();
    seenVisibility.push(visible);
    useEffect(() => {
      mountCount += 1;
      return () => {
        unmountCount += 1;
      };
    }, []);
    return null;
  }

  const view = render(
    <AppStateLockContainer>
      <NavChildProbe />
    </AppStateLockContainer>,
  );
  expect(seenVisibility.at(-1)).toBe(true);
  expect(mountCount).toBe(1);
  expect(unmountCount).toBe(0);

  mockLocked = true;
  view.rerender(
    <AppStateLockContainer>
      <NavChildProbe />
    </AppStateLockContainer>,
  );
  expect(seenVisibility.at(-1)).toBe(false);
  expect(mountCount).toBe(1);
  expect(unmountCount).toBe(0);

  mockLocked = false;
  view.rerender(
    <AppStateLockContainer>
      <NavChildProbe />
    </AppStateLockContainer>,
  );
  expect(seenVisibility.at(-1)).toBe(true);
  expect(mountCount).toBe(1);
  expect(unmountCount).toBe(0);

  view.unmount();
  mockLayer.remove();
});
