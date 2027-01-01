/** @jest-environment jsdom */
import { type ReactNode, cloneElement, isValidElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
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
  isDesktopUpdatePreviewBlocked,
  openDesktopUpdateDetails,
  openUpdatePreviewLink,
} from './openDesktopUpdateDetails.desktop';
import { registerUpdateDetailsHost } from './updateDetailsHost';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

const mockMessage = jest.fn();
const mockLog = jest.fn<void, [string]>();
type IMockDialogInstance = {
  close: () => void | Promise<void>;
  isExist: () => boolean;
};
const mockDialogInstances: IMockDialogInstance[] = [];
const mockDialog = jest.fn(
  (props: {
    onClose?: () => void;
    renderContent?: ReactNode;
  }): IMockDialogInstance => {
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
  },
);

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

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    update: { app: { log: (message: string) => mockLog(message) } },
  },
}));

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

const mockLive = jest.fn<Promise<IAppUpdateInfo>, []>();
const mockFetch = jest.fn<Promise<IAppUpdateInfo>, [boolean]>();
const mockManual = jest.fn<void, [IAppUpdateInfo]>();
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAppUpdate: {
      getUpdateInfo: () => mockLive(),
      fetchAppUpdateInfo: (force: boolean) => mockFetch(force),
    },
  },
}));
jest.mock('../TabPageHeader/components/UpdateCapsule.desktop', () => ({
  UpdateCapsule: ({ onManualInstall }: { onManualInstall: () => void }) => (
    <button onClick={onManualInstall}>Install</button>
  ),
}));
let mockDetails: IAppUpdateInfo;
jest.mock('./useAppUpdate', () => ({
  useAppUpdateInfo: () => ({
    data: mockDetails,
    onUpdateActionWithInfo: mockManual,
    onViewReleaseInfo: jest.fn(),
  }),
}));

beforeEach(async () => {
  await __resetDesktopUpdateDetailsForTests();
  jest.clearAllMocks();
  mockDialogInstances.length = 0;
  mockLocked = false;
  mockFetch.mockReset();
  mockLive.mockReset();
  mockDetails = { ...mockInfo, status: EAppUpdateStatus.manualInstall };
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

test.each([
  [EAppUpdateStatus.downloadPackage, EUpdateStrategy.manual, true],
  [EAppUpdateStatus.ready, EUpdateStrategy.silent, true],
  [EAppUpdateStatus.notify, EUpdateStrategy.manual, false],
  [EAppUpdateStatus.ready, EUpdateStrategy.force, false],
  [EAppUpdateStatus.ready, EUpdateStrategy.seamless, false],
] as const)(
  'preview links route the live %s package with strategy %s',
  async (status, updateStrategy, details) => {
    const target = {
      ...mockInfo,
      latestVersion: '99.0.0',
      status,
      updateStrategy,
    };
    mockLive.mockResolvedValueOnce(target);
    mockFetch.mockResolvedValueOnce(target);
    const preview = jest.fn();
    const host = jest.fn(() => true);
    const unregister = registerUpdateDetailsHost(host);
    try {
      await openUpdatePreviewLink(mockFormatMessage, preview);
      expect(mockFetch).toHaveBeenCalledTimes(details ? 1 : 0);
      if (details) {
        expect(host).toHaveBeenCalledWith(target, true);
        expect(preview).not.toHaveBeenCalled();
      } else {
        expect(host).not.toHaveBeenCalled();
        expect(preview).toHaveBeenCalledTimes(1);
      }
    } finally {
      unregister();
    }
  },
);

test.each([
  'ready',
  'offer',
  'withdrawn',
  'mandatory',
  'offline',
  'locked',
] as const)(
  'a preview link refreshes a cached installer before routing (%s)',
  async (change) => {
    const cached = {
      ...mockInfo,
      latestVersion: '98.0.0',
      status: EAppUpdateStatus.ready,
    };
    const current = {
      ...cached,
      latestVersion: '99.0.0',
      updateStrategy:
        change === 'mandatory' ? EUpdateStrategy.force : EUpdateStrategy.manual,
    };
    if (change === 'offer') current.status = EAppUpdateStatus.notify;
    if (change === 'withdrawn') current.status = EAppUpdateStatus.done;
    mockLive.mockResolvedValueOnce(cached).mockResolvedValueOnce(current);
    mockFetch.mockImplementationOnce(async () => {
      if (change === 'offline') throw new OneKeyLocalError('offline');
      if (change === 'locked') mockLocked = true;
      return current;
    });
    const preview = jest.fn();
    const host = jest.fn(() => true);
    const unregister = registerUpdateDetailsHost(host);
    try {
      await openUpdatePreviewLink(mockFormatMessage, preview);
      expect(mockFetch).toHaveBeenCalledWith(true);
      expect(preview).toHaveBeenCalledTimes(change === 'offer' ? 1 : 0);
      if (change === 'ready' || change === 'offline') {
        expect(host).toHaveBeenCalledTimes(1);
        expect(host).toHaveBeenCalledWith(current, true);
      } else {
        expect(host).not.toHaveBeenCalled();
      }
      expect(mockDialog).not.toHaveBeenCalled();
    } finally {
      unregister();
      mockLive.mockReset();
    }
  },
);

test.each(['closed', 'details', 'locked', 'protected'])(
  'a mandatory bundle replaces a cached installer on a preview link (%s)',
  async (state) => {
    const cached = {
      ...mockInfo,
      latestVersion: '98.0.0',
      status: EAppUpdateStatus.ready,
    };
    if (state === 'details') {
      await openDesktopUpdateDetails(cached, {
        formatMessage: mockFormatMessage,
      });
      expect(isDesktopUpdateDetailsOpen()).toBe(true);
    }
    mockLive.mockResolvedValueOnce(cached);
    mockFetch.mockImplementationOnce(async () => {
      if (state === 'locked') mockLocked = true;
      if (state === 'protected') {
        setOverlayEntries([
          { level: 'secure', suspended: false, blocking: true },
        ]);
      }
      return {
        ...mockInfo,
        latestVersion: '1.0.0',
        jsBundleVersion: '42',
        updateStrategy: EUpdateStrategy.force,
        status: EAppUpdateStatus.notify,
      };
    });
    const preview = jest.fn();
    await openUpdatePreviewLink(mockFormatMessage, preview);
    expect(mockFetch).toHaveBeenCalledWith(true);
    expect(preview).toHaveBeenCalledTimes(state === 'closed' ? 1 : 0);
    expect(mockDialog).toHaveBeenCalledTimes(state === 'details' ? 1 : 0);
  },
);

test('opens the visible capsule host without showing fallback dialog', async () => {
  const host = jest.fn(() => true);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const opened = await openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    });
    expect(opened).toBe(true);
    expect(host).toHaveBeenCalledWith(mockInfo, true);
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
    expect(host).toHaveBeenCalledWith(mockInfo, true);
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

test('replacement previews respect current lock and protected overlay ownership', async () => {
  expect(await isDesktopUpdatePreviewBlocked()).toBe(false);
  mockLocked = true;
  expect(await isDesktopUpdatePreviewBlocked()).toBe(true);
  mockLocked = false;
  setOverlayEntries([{ level: 'secure', suspended: false, blocking: true }]);
  expect(await isDesktopUpdatePreviewBlocked()).toBe(true);
  setOverlayEntries([{ level: 'secure', suspended: true, blocking: true }]);
  expect(await isDesktopUpdatePreviewBlocked()).toBe(false);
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

test('closing during the navigation transition cancels the pending fallback', async () => {
  jest.useFakeTimers();
  try {
    const opening = openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
      waitForOverlayExit: true,
    });
    await jest.advanceTimersByTimeAsync(100);
    await closeDesktopUpdateDetails();
    await jest.advanceTimersByTimeAsync(300);
    await expect(opening).resolves.toBe(false);
    expect(mockDialog).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('retries a header covered by a navigation modal outside overlayStore', async () => {
  jest.useFakeTimers();
  let covered = true;
  const host = jest.fn(() => !covered);
  const unregister = registerUpdateDetailsHost(host);
  try {
    const opening = openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
      waitForOverlayExit: true,
    });
    await jest.advanceTimersByTimeAsync(250);
    expect(host).toHaveBeenCalledTimes(1);
    expect(mockDialog).not.toHaveBeenCalled();
    covered = false;
    await jest.advanceTimersByTimeAsync(100);
    await expect(opening).resolves.toBe(true);
    expect(host).toHaveBeenCalledTimes(2);
    expect(mockDialog).not.toHaveBeenCalled();
  } finally {
    unregister();
    jest.useRealTimers();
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

test('revalidates the handoff after the overlay wait before offering details', async () => {
  setOverlayEntries([{ level: 'modal', suspended: false, blocking: true }]);
  const offered = Promise.withResolvers<void>();
  const host = jest.fn(() => {
    offered.resolve();
    return false;
  });
  const unregister = registerUpdateDetailsHost(host);
  const canPresent = jest
    .fn()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  try {
    const promise = openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
      waitForOverlayExit: true,
      canPresent,
    });
    await offered.promise;
    expect(host).toHaveBeenCalledTimes(1);
    setOverlayEntries([]);
    await expect(promise).resolves.toBe(false);
    expect(canPresent).toHaveBeenCalledTimes(2);
    expect(host).toHaveBeenCalledTimes(1);
    expect(mockDialog).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

test.each([1, 2])(
  'lock during the pending release check on pass %i cancels presentation',
  async (lockOnPass) => {
    jest.useFakeTimers();
    const host = jest.fn(() => false);
    const unregister = registerUpdateDetailsHost(host);
    const check = Promise.withResolvers<boolean>();
    let pass = 0;
    try {
      const pending = openDesktopUpdateDetails(mockInfo, {
        formatMessage: mockFormatMessage,
        waitForOverlayExit: true,
        canPresent: async () => {
          pass += 1;
          return pass === lockOnPass ? check.promise : true;
        },
      });
      await jest.advanceTimersByTimeAsync(350);
      expect(pass).toBe(lockOnPass);
      mockLocked = true;
      check.resolve(true);
      await jest.advanceTimersByTimeAsync(350);
      await expect(pending).resolves.toBe(false);
      expect(host).toHaveBeenCalledTimes(lockOnPass - 1);
      expect(mockDialog).not.toHaveBeenCalled();
      expect(isDesktopUpdateDetailsOpen()).toBe(false);
    } finally {
      unregister();
      jest.useRealTimers();
    }
  },
);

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
    jest.advanceTimersByTime(350);
    await promise;
    expect(mockDialog).toHaveBeenCalledTimes(1);
  } finally {
    unregister();
    jest.useRealTimers();
  }
});

test('owns details from Dialog.show until its own close even before mount', async () => {
  let finishClose = () => {};
  let oldOnClose: (() => void) | undefined;
  mockDialog.mockImplementationOnce(({ onClose }) => {
    oldOnClose = onClose;
    return {
      isExist: () => false,
      close: () =>
        new Promise<void>((resolve) => {
          finishClose = () => {
            onClose?.();
            resolve();
          };
        }),
    };
  });
  const options = { formatMessage: mockFormatMessage };
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(true);
  expect(isDesktopUpdateDetailsOpen()).toBe(true);
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(
    false,
  );
  const closing = closeDesktopUpdateDetails();
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(
    false,
  );
  expect(mockDialog).toHaveBeenCalledTimes(1);
  finishClose();
  await closing;

  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(true);
  oldOnClose?.();
  expect(isDesktopUpdateDetailsOpen()).toBe(true);
  expect(mockDialog).toHaveBeenCalledTimes(2);
});

test('releases the details owner when the dialog closes synchronously', async () => {
  mockDialog.mockImplementationOnce(({ onClose }) => ({
    isExist: () => true,
    close: () => onClose?.(),
  }));
  const options = { formatMessage: mockFormatMessage };
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(true);
  await expect(closeDesktopUpdateDetails()).resolves.toBeUndefined();
  expect(isDesktopUpdateDetailsOpen()).toBe(false);
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(true);
});

test('a visible host can keep progress in the background without opening its popover', async () => {
  const host = jest.fn(() => true);
  const unregister = registerUpdateDetailsHost(host);
  try {
    await expect(
      openDesktopUpdateDetails(mockInfo, {
        formatMessage: mockFormatMessage,
        source: 'download',
        onlyIfHostUnavailable: true,
      }),
    ).resolves.toBe(true);
    expect(host).toHaveBeenCalledWith(mockInfo, false);
    expect(mockDialog).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

test('a dialog creation failure logs its stage and leaves the next request free to open', async () => {
  mockDialog.mockImplementationOnce(() => {
    throw new OneKeyLocalError('private details');
  });
  const options = { formatMessage: mockFormatMessage, source: 'menu' } as const;
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(
    false,
  );
  expect(mockLog).toHaveBeenCalledWith(
    expect.stringContaining('result=dialog-create-failed'),
  );
  expect(mockLog.mock.calls.flat().join(' ')).not.toContain('private details');
  expect(isDesktopUpdateDetailsOpen()).toBe(false);
  await expect(openDesktopUpdateDetails(mockInfo, options)).resolves.toBe(true);
});

test.each(['current', 'replaced', 'finished', 'locked'])(
  'checks the manual install target after closing details (%s)',
  async (phase) => {
    const live = { ...mockInfo, status: EAppUpdateStatus.manualInstall };
    if (phase === 'replaced') live.latestVersion = '7.0.0';
    if (phase === 'finished') live.status = EAppUpdateStatus.done;
    mockLive.mockResolvedValue(live);
    await openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    });
    render(<>{mockDialog.mock.calls[0][0].renderContent}</>);
    const install = await screen.findByRole('button', { name: 'Install' });
    await act(async () => {
      fireEvent.click(install);
      mockLocked = phase === 'locked';
    });
    expect(mockLive).toHaveBeenCalledTimes(1);
    if (phase === 'current') expect(mockManual).toHaveBeenCalledWith(live);
    else expect(mockManual).not.toHaveBeenCalled();
  },
);

test.each(['locked', 'store', 'force'])(
  'fallback relinquishes its action on %s',
  async (change) => {
    mockDetails = mockInfo;
    await openDesktopUpdateDetails(mockInfo, {
      formatMessage: mockFormatMessage,
    });
    const content = mockDialog.mock.calls[0][0].renderContent;
    const { rerender } = render(<>{content}</>);
    await screen.findByRole('button');
    mockLocked = change === 'locked';
    if (change === 'store')
      mockDetails = { ...mockInfo, storeUrl: 'https://example.com/store' };
    if (change === 'force')
      mockDetails = { ...mockInfo, updateStrategy: EUpdateStrategy.force };
    rerender(<>{isValidElement(content) && cloneElement(content)}</>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(mockDialogInstances[0].isExist()).toBe(change === 'force');
  },
);
