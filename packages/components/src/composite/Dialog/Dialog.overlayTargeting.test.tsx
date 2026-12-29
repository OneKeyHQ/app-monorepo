/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */

import type { ReactElement, ReactNode } from 'react';

import { Dialog, useInTabDialog } from '.';

import { renderHook } from '@testing-library/react';

import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';

import { renderToContainer } from './renderToContainer';

const mockPageScope: { hostKey?: string; ownerKey?: string } = {};

jest.mock('./OverlayDialogPresentation', () => ({
  OverlayDialogPresentation: ({
    children,
    open,
  }: {
    children?: ReactNode;
    open: boolean;
  }) => (open ? <div data-testid="overlay-dialog">{children}</div> : null),
}));
jest.mock('@react-navigation/native', () => ({
  NavigationRouteContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext(undefined),
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  useNestedOverlayLevel: () => 'modal',
  useOverlayPageScope: () => mockPageScope,
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: { children?: ReactNode }) => children },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-clipboard', () => ({}));
jest.mock('@tamagui/focus-scope', () => ({ FocusScope: () => null }));
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('@onekeyhq/components/src/hooks/useStyle', () => ({
  useMedia: () => ({}),
}));
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  AnimatePresence: () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const platformEnv = { isDev: true, isNative: true, isNativeIOS: true };
  return { __esModule: true, __platformEnv: platformEnv, default: platformEnv };
});
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { ui: { dialog: { dialogConfirm: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/stringUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  createLazyModuleComponent: () => () => null,
  preloadLazyComponents: jest.fn(),
}));
jest.mock('../../primitives', () => ({
  SizableText: () => null,
  Spinner: () => null,
  Stack: () => null,
}));
jest.mock('../../actions/Toast', () => ({}));
jest.mock('../../content/Keyboard', () => ({
  Keyboard: { dismissWithDelay: jest.fn() },
}));
jest.mock('../../content/SheetGrabber', () => ({ SheetGrabber: () => null }));
jest.mock('../../hocs', () => {
  const manager = { destroy: jest.fn(), update: jest.fn() };
  return {
    EPageType: {},
    EPortalContainerConstantName: {
      FULL_WINDOW_OVERLAY_PORTAL: 'FULL_WINDOW_OVERLAY_PORTAL',
      APP_STATE_LOCK_CONTAINER_OVERLAY: 'APP_STATE_LOCK_CONTAINER_OVERLAY',
      PASSWORD_VERIFY_CONTAINER_PORTAL: 'PASSWORD_VERIFY_CONTAINER_PORTAL',
    },
    Portal: {
      Render: jest.fn(() => manager),
      Constant: {
        FULL_WINDOW_OVERLAY_PORTAL: 'FULL_WINDOW_OVERLAY_PORTAL',
        APP_STATE_LOCK_CONTAINER_OVERLAY: 'APP_STATE_LOCK_CONTAINER_OVERLAY',
        PASSWORD_VERIFY_CONTAINER_PORTAL: 'PASSWORD_VERIFY_CONTAINER_PORTAL',
      },
    },
    usePageType: () => undefined,
  };
});
jest.mock('../../hooks', () => ({
  useBackHandler: jest.fn(),
  useKeyboardEventWithoutNavigation: jest.fn(),
  useModalNavigatorContextPortalId: () => undefined,
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('../../layouts/Page/PageContext', () => ({
  usePageContext: () => ({}),
}));
jest.mock('../../layouts/ScrollView', () => ({}));
jest.mock('./Content', () => ({ Content: () => null }));
jest.mock('./Footer', () => ({ Footer: () => null, FooterAction: () => null }));
jest.mock('./Header', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    DialogHeader: () => null,
    DialogHeaderCloseButton: () => null,
    DialogHeaderContext: React.createContext({}),
  };
});
jest.mock('./DialogScrollView', () => ({}));
jest.mock('./renderToContainer', () => ({
  renderToContainer: jest.fn(() => ({
    destroy: jest.fn(),
    update: jest.fn(),
  })),
}));

const LOCK_CONTAINER = 'APP_STATE_LOCK_CONTAINER_OVERLAY' as never;

describe('Dialog.show closing lifecycle', () => {
  const openLockDialog = () => {
    const onCloseStart = jest.fn();
    const onClose = jest.fn();
    Dialog.show({ portalContainer: LOCK_CONTAINER, onCloseStart, onClose });
    const element = jest
      .mocked(renderToContainer)
      .mock.calls.at(-1)?.[1] as ReactElement<{
      onClose: () => Promise<void>;
      onExited: () => void;
      overlayLevel: string;
    }>;
    return { element, onCloseStart, onClose };
  };

  it('opens a lock screen dialog at the lock level', () => {
    const { element } = openLockDialog();
    expect(element.props.overlayLevel).toBe('lock');
  });

  it('opens in another window of the page and closes with that window', async () => {
    const hostDocument = document.implementation.createHTMLDocument('');
    const hostWindow = new EventTarget();
    Object.defineProperty(hostDocument, 'defaultView', { value: hostWindow });
    const onClose = jest.fn();
    Dialog.show({ hostDocument, onClose });
    const element = jest
      .mocked(renderToContainer)
      .mock.calls.at(-1)?.[1] as ReactElement<{ value: Document }>;
    // The dialog and what opens from it find the document from here.
    expect(element.type).toBe(HostDocumentProvider);
    expect(element.props.value).toBe(hostDocument);
    expect(onClose).not.toHaveBeenCalled();

    hostWindow.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    await Promise.resolve();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens in the app document without a host', () => {
    Dialog.show({});
    const element = jest
      .mocked(renderToContainer)
      .mock.calls.at(-1)?.[1] as ReactElement;
    expect(element.type).not.toBe(HostDocumentProvider);
  });

  it('notifies close start synchronously and cleans up after the exit animation', async () => {
    jest.useFakeTimers();
    try {
      const { element, onCloseStart, onClose } = openLockDialog();
      const closing = element.props.onClose();
      expect(onCloseStart).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(1000);
      await Promise.resolve();
      expect(onClose).not.toHaveBeenCalled();
      element.props.onExited();
      await closing;
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('still cleans up when the overlay never reports its exit', async () => {
    jest.useFakeTimers();
    try {
      const { element, onClose } = openLockDialog();
      const closing = element.props.onClose();
      jest.advanceTimersByTime(1500);
      await closing;
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('releases a page-removed dialog even when its close guard never forwards onClose', () => {
    const onClose = jest.fn();
    const instance = Dialog.show({
      overlayPage: { hostKey: 'main', ownerKey: 'perp' },
      onBeforeClose: () => false,
      onClose,
    });
    const element = jest
      .mocked(renderToContainer)
      .mock.calls.at(-1)?.[1] as ReactElement<{ onExited: () => void }>;
    const manager = jest.mocked(renderToContainer).mock.results.at(-1)
      ?.value as {
      destroy: jest.Mock;
    };

    element.props.onExited();
    element.props.onExited();
    expect(manager.destroy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(instance.isExist()).toBe(false);
  });

  it('finishes a lock dialog once when its host unmounts', async () => {
    const onClose = jest.fn();
    const onCloseStart = jest.fn();
    const instance = Dialog.show({
      portalContainer: LOCK_CONTAINER,
      onClose,
      onCloseStart,
    });
    const hostUnavailable = jest
      .mocked(renderToContainer)
      .mock.calls.at(-1)?.[3];
    hostUnavailable?.();
    await instance.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCloseStart).not.toHaveBeenCalled();
  });

  it('honors and coalesces an explicit close before the dialog mounts', async () => {
    let resolveGuard: (allowed: boolean) => void = () => undefined;
    const onBeforeClose = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve;
        }),
    );
    const onCloseStart = jest.fn();
    const onClose = jest.fn();
    const instance = Dialog.show({ onBeforeClose, onCloseStart, onClose });
    const manager = jest.mocked(renderToContainer).mock.results.at(-1)
      ?.value as { destroy: jest.Mock };

    const first = instance.close();
    const second = instance.close();
    expect(first).toBe(second);
    expect(onBeforeClose).toHaveBeenCalledTimes(1);
    resolveGuard(false);
    await first;
    expect(manager.destroy).not.toHaveBeenCalled();
    expect(onCloseStart).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    onBeforeClose.mockResolvedValue(true);
    await instance.close({ flag: 'confirm' });
    expect(manager.destroy).toHaveBeenCalledTimes(1);
    expect(onCloseStart).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith({ flag: 'confirm' });
  });
});

it('rejects a page dialog without a source page instead of opening globally', () => {
  jest.mocked(renderToContainer).mockClear();
  const { result } = renderHook(() => useInTabDialog());
  expect(() => result.current.show({})).toThrow('source host and owner');
  expect(renderToContainer).not.toHaveBeenCalled();
});

it.each([false, true])(
  'routes a page hook to its source owner with native=%s',
  (native) => {
    const platformEnv = jest.requireMock<{
      __platformEnv: { isNative: boolean };
    }>('@onekeyhq/shared/src/platformEnv').__platformEnv;
    platformEnv.isNative = native;
    mockPageScope.hostKey = 'main';
    mockPageScope.ownerKey = 'perp';
    try {
      const { result } = renderHook(() => useInTabDialog());
      const instance = result.current.show({});
      expect(jest.mocked(renderToContainer).mock.calls.at(-1)?.[2]).toEqual({
        hostKey: 'main',
        ownerKey: 'perp',
      });
      void instance.close();
    } finally {
      platformEnv.isNative = true;
      delete mockPageScope.hostKey;
      delete mockPageScope.ownerKey;
    }
  },
);
