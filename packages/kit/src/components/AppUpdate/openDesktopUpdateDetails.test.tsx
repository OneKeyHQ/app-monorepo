/** @jest-environment jsdom */
import { act } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  closeDesktopUpdateDetails as closeNonDesktopUpdateDetails,
  isDesktopUpdateDetailsOpen as isNonDesktopUpdateDetailsOpen,
  openDesktopUpdateDetails as openNonDesktopUpdateDetails,
} from './openDesktopUpdateDetails';
import {
  __resetDesktopUpdateDetailsForTests,
  closeDesktopUpdateDetails,
  isDesktopUpdateDetailsOpen,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails.desktop';
import { registerUpdateDetailsHost } from './updateDetailsHost';

const mockMessage = jest.fn();
const mockDialogInstances: Array<{
  close: () => Promise<void>;
  isExist: () => boolean;
}> = [];
const mockDialog = jest.fn((props: { onClose?: () => void }) => {
  let open = true;
  const instance = {
    close: async () => {
      if (!open) return;
      open = false;
      props.onClose?.();
    },
    isExist: () => open,
  };
  mockDialogInstances.push(instance);
  return instance;
});

let mockLocked = false;
let mockEntries: Array<{
  level: string;
  suspended: boolean;
  blocking: boolean;
}> = [];
const overlayListeners = new Set<() => void>();

const setOverlayEntries = (
  next: Array<{ level: string; suspended: boolean; blocking: boolean }>,
) => {
  mockEntries = next;
  overlayListeners.forEach((listener) => listener());
};

const mockFormatMessage = ({ id }: { id: ETranslations }) => id;

const mockInfo: IAppUpdateInfo = {
  latestVersion: '6.9.0',
  updateAt: 0,
  downloadUrl: 'https://example.com/OneKey-6.9.0.dmg',
  status: EAppUpdateStatus.downloadPackage,
  updateStrategy: EUpdateStrategy.manual,
};

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (props: Parameters<typeof mockDialog>[0]) => mockDialog(props),
  },
  Toast: {
    message: (props: unknown) => {
      mockMessage(props);
    },
  },
  getDialogInstances: () => mockDialogInstances,
  Spinner: () => null,
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  isBlockingLevel: () => true,
  overlayStore: {
    getSnapshot: () => ({ entries: mockEntries }),
    subscribe: (listener: () => void) => {
      overlayListeners.add(listener);
      return () => {
        overlayListeners.delete(listener);
      };
    },
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockLocked],
  appIsLocked: { get: async () => mockLocked },
}));

jest.mock('./useAppUpdate', () => ({
  useAppUpdateInfo: () => ({
    data: mockInfo,
    onViewReleaseInfo: jest.fn(),
  }),
}));

beforeEach(async () => {
  await __resetDesktopUpdateDetailsForTests();
  jest.clearAllMocks();
  mockDialogInstances.length = 0;
  mockLocked = false;
  mockEntries = [];
  overlayListeners.clear();
});

afterEach(async () => {
  await __resetDesktopUpdateDetailsForTests();
});

test('non-desktop stub is a no-op', async () => {
  expect(
    await openNonDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    }),
  ).toBe(false);
  expect(isNonDesktopUpdateDetailsOpen()).toBe(false);
  await expect(closeNonDesktopUpdateDetails()).resolves.toBeUndefined();
  expect(mockDialog).not.toHaveBeenCalled();
});

test('opens the visible capsule host without showing fallback dialog', async () => {
  const host = jest.fn(() => true);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const opened = await openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    });
    expect(opened).toBe(true);
    expect(host).toHaveBeenCalledWith(mockInfo);
    expect(mockDialog).not.toHaveBeenCalled();
    expect(isDesktopUpdateDetailsOpen()).toBe(false);
  } finally {
    unregister();
  }
});

test('falls back to UpdateMenuDetails dialog when no visible capsule host claims it', async () => {
  const host = jest.fn(() => false);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const opened = await openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    });
    expect(opened).toBe(true);
    expect(host).toHaveBeenCalledWith(mockInfo);
    expect(mockDialog).toHaveBeenCalledTimes(1);
    expect(mockDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        testID: 'desktop-update-details-dialog',
        title: ETranslations.app_update_details__title,
        showFooter: false,
        dismissOnOverlayPress: true,
      }),
    );
    expect(isDesktopUpdateDetailsOpen()).toBe(true);
  } finally {
    unregister();
  }
});

test('enforces a module-level singleton so concurrent or repeated calls do not stack dialogs', async () => {
  const first = openDesktopUpdateDetails(mockInfo, {
    formatMessage: mockFormatMessage,
  });
  const second = openDesktopUpdateDetails(mockInfo, {
    formatMessage: mockFormatMessage,
  });
  const [r1, r2] = await Promise.all([first, second]);
  expect(r1).toBe(true);
  expect(r2).toBe(false);
  expect(mockDialog).toHaveBeenCalledTimes(1);

  const third = await openDesktopUpdateDetails(mockInfo, {
    formatMessage: mockFormatMessage,
  });
  expect(third).toBe(false);
  expect(mockDialog).toHaveBeenCalledTimes(1);

  await closeDesktopUpdateDetails();
  expect(isDesktopUpdateDetailsOpen()).toBe(false);
});

test('refuses to open when app is locked', async () => {
  mockLocked = true;
  const opened = await openDesktopUpdateDetails(mockInfo, {
    formatMessage: mockFormatMessage,
  });
  expect(opened).toBe(false);
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockMessage).not.toHaveBeenCalled();
});

test('shows busy toast and refuses to open when a protected overlay is active', async () => {
  setOverlayEntries([{ level: 'secure', suspended: false, blocking: true }]);
  const opened = await openDesktopUpdateDetails(mockInfo, {
    formatMessage: mockFormatMessage,
  });
  expect(opened).toBe(false);
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      title: ETranslations.app_update_finish_first__msg,
    }),
  );
});

test('Escape closes fallback dialog, consumes paired keyup, restores focus, and cleans up listeners', async () => {
  const previousAddListener = globalThis.addEventListener;
  const previousRemoveListener = globalThis.removeEventListener;
  const previousFrame = globalThis.requestAnimationFrame;
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
  globalThis.removeEventListener =
    EventTarget.prototype.removeEventListener.bind(globalThis);
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  };
  const input = document.createElement('input');
  const focus = document.createElement('button');
  const underlyingKeyUp = jest.fn();
  try {
    input.value = 'Draft';
    document.body.append(input);
    input.focus();
    globalThis.addEventListener('keyup', underlyingKeyUp);

    await act(async () => {
      await openDesktopUpdateDetails(mockInfo, {
        formatMessage: mockFormatMessage,
      });
    });
    expect(isDesktopUpdateDetailsOpen()).toBe(true);

    document.body.append(focus);
    focus.focus();

    await act(async () => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    act(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(isDesktopUpdateDetailsOpen()).toBe(false);
    expect(underlyingKeyUp).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Draft');

    // After closing, subsequent Escape keyup should propagate normally.
    act(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(underlyingKeyUp).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.removeEventListener('keyup', underlyingKeyUp);
    input.remove();
    focus.remove();
    globalThis.addEventListener = previousAddListener;
    globalThis.removeEventListener = previousRemoveListener;
    globalThis.requestAnimationFrame = previousFrame;
  }
});

test('waits briefly for a closing modal overlay when waitForOverlayExit is enabled so capsule wins over fallback', async () => {
  setOverlayEntries([{ level: 'modal', suspended: false, blocking: true }]);
  const host = jest.fn(() => mockEntries.length === 0);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const promise = openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
      waitForOverlayExit: true,
    });
    // Simulate the confirmation dialog finishing its unmount right after onConfirm.
    await Promise.resolve();
    setOverlayEntries([]);
    const opened = await promise;
    expect(opened).toBe(true);
    expect(host).toHaveBeenCalledTimes(2);
    expect(mockDialog).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

test('falls back to dialog if modal overlay stays open (e.g. Settings) with waitForOverlayExit enabled', async () => {
  jest.useFakeTimers();
  setOverlayEntries([{ level: 'modal', suspended: false, blocking: true }]);
  const host = jest.fn(() => false);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const promise = openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
      waitForOverlayExit: true,
    });
    await Promise.resolve();
    jest.advanceTimersByTime(200);
    await promise;
    expect(mockDialog).toHaveBeenCalledTimes(1);
  } finally {
    unregister();
    jest.useRealTimers();
  }
});
