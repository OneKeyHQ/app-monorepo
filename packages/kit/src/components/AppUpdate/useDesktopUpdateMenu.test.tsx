/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import type {
  CommandMessage,
  CommandReply,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  __resetDesktopUpdateDetailsForTests,
  isDesktopUpdateDetailsOpen,
} from './openDesktopUpdateDetails.desktop';
import { registerUpdateDetailsHost } from './updateDetailsHost';
import { useDesktopUpdateMenu as useNonDesktopUpdateMenu } from './useDesktopUpdateMenu';
import { useDesktopUpdateMenu } from './useDesktopUpdateMenu.desktop';

jest.mock('../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushFullModal: jest.fn() }),
}));
const mockCheck = jest.fn();
const mockAction = jest.fn<
  void,
  [IAppUpdateInfo, (live: IAppUpdateInfo) => Promise<boolean>]
>();
const mockDownload = jest.fn();
const mockAutoDownload = jest.fn(async () => true);
const mockLoadingClose = jest.fn();
const mockLoading = jest.fn(() => ({ close: mockLoadingClose }));
const mockMessage = jest.fn();
const mockLocalInfo = jest.fn<Promise<IAppUpdateInfo | undefined>, []>(
  async () => undefined,
);
let mockCommands: string | null = null;
let mockAfterReply: ((reply: CommandReply) => void) | undefined;
let mockLocked = false;
const mockReadLock = jest.fn(async () => mockLocked);
let mockProtected = false;
const mockDialog = jest.fn((props: { onClose?: () => void }) => ({
  close: async () => {
    props.onClose?.();
  },
  isExist: () => true,
}));
const mockInfo: IAppUpdateInfo = {
  latestVersion: '99.0.0',
  updateAt: 0,
  downloadUrl: 'https://example.com/update',
  status: EAppUpdateStatus.ready,
  updateStrategy: EUpdateStrategy.manual,
};

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (props: Parameters<typeof mockDialog>[0]) => mockDialog(props),
    confirm: (props: Parameters<typeof mockDialog>[0]) => mockDialog(props),
  },
  Toast: {
    loading: () => mockLoading(),
    error: jest.fn(),
    message: (props: unknown) => {
      mockMessage(props);
    },
  },
  getDialogInstances: () =>
    mockDialog.mock.results.map(
      (call) => call.value as { isExist: () => boolean },
    ),
  Spinner: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  isBlockingLevel: () => true,
  overlayStore: {
    getSnapshot: () => ({
      entries: mockProtected
        ? [{ level: 'secure', suspended: false, blocking: true }]
        : [],
    }),
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockLocked],
  appIsLocked: { get: () => mockReadLock() },
}));
jest.mock('../../background/instance/backgroundApiProxy', () => {
  const { createCommandHost } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions')
  >('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');
  const host = createCommandHost({
    load: async () => mockCommands,
    compareAndSet: async (previous, next) => {
      if (mockCommands !== previous) return false;
      mockCommands = next;
      return true;
    },
  });
  return {
    __esModule: true,
    default: {
      serviceAppUpdate: {
        getUpdateInfo: () => mockLocalInfo(),
        runUpdateStep: async (message: CommandMessage) => {
          const reply = await host(message);
          mockAfterReply?.(reply);
          return reply;
        },
      },
      serviceSetting: {
        getEnableAutoDownloadAppUpdate: () => mockAutoDownload(),
      },
    },
  };
});
jest.mock('./useAppUpdate', () => ({
  useAppUpdateInfo: () => ({
    checkForUpdates: async () => {
      const release: { response?: IAppUpdateInfo; isNeedUpdate: boolean } =
        await mockCheck();
      if (release.response) mockLocalInfo.mockResolvedValue(release.response);
      return release;
    },
    onUpdateActionWithInfo: mockAction,
    downloadPackage: mockDownload,
    data: mockInfo,
  }),
  isAutoUpdateStrategy: (strategy: EUpdateStrategy) =>
    strategy === EUpdateStrategy.silent ||
    strategy === EUpdateStrategy.seamless,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { appUpdate: { log: jest.fn() } },
    update: { app: { log: jest.fn() } },
  },
}));
const { defaultLogger } = jest.requireMock<{
  defaultLogger: {
    app: { appUpdate: { log: jest.Mock } };
    update: { app: { log: jest.Mock } };
  };
}>('@onekeyhq/shared/src/logger/logger');

beforeEach(async () => {
  await __resetDesktopUpdateDetailsForTests();
  jest.clearAllMocks();
  mockCommands = null;
  mockAfterReply = undefined;
  mockLocked = false;
  mockProtected = false;
  mockLocalInfo.mockResolvedValue(undefined);
  mockAutoDownload.mockResolvedValue(true);
});

test('first check shows loading, coalesces clicks and reports an up-to-date result', async () => {
  let finish: (value: {
    isNeedUpdate: boolean;
    response: IAppUpdateInfo;
  }) => void = () => {};
  mockCheck.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = renderHook(useDesktopUpdateMenu);
  let pending: Promise<void> = Promise.resolve();
  act(() => {
    pending = result.current();
  });
  await act(async () => {
    await result.current();
  });
  expect(mockLoading).toHaveBeenCalledTimes(1);
  expect(mockCheck).toHaveBeenCalledTimes(1);
  expect(mockDialog).not.toHaveBeenCalled();
  await act(async () => {
    finish({
      isNeedUpdate: false,
      response: { ...mockInfo, status: EAppUpdateStatus.done },
    });
    await pending;
  });
  expect(mockDialog).toHaveBeenCalledWith(
    expect.objectContaining({
      description: ETranslations.update_app_up_to_date,
    }),
  );
  expect(mockLoadingClose).toHaveBeenCalledTimes(1);
});

test.each([true, false])(
  'offline read failures preserve the retry guard (lock readable=%s)',
  async (readable) => {
    mockCheck.mockRejectedValueOnce(new Error('private URL'));
    mockLocalInfo.mockRejectedValueOnce(new Error('private path'));
    if (!readable)
      mockReadLock.mockRejectedValueOnce(new Error('private lock'));
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(defaultLogger.app.appUpdate.log).toHaveBeenCalledWith(
      'app-update ReadRelease failed: UNKNOWN',
    );
    expect(defaultLogger.app.appUpdate.log).toHaveBeenCalledWith(
      'app-update ReadLocalInfo failed: UNKNOWN',
    );
    if (readable) {
      expect(mockDialog).toHaveBeenCalledWith(
        expect.objectContaining({ onConfirmText: ETranslations.global_retry }),
      );
    } else {
      expect(defaultLogger.update.app.log).toHaveBeenCalledWith(
        'app-update Retry guard failed: UNKNOWN',
      );
      expect(mockDialog).not.toHaveBeenCalled();
    }
    expect(mockLoadingClose).toHaveBeenCalledTimes(1);
    expect(mockDownload).not.toHaveBeenCalled();
  },
);

test.each(['network', 'empty'])(
  'first check failure (%s) offers retry and releases the request lock',
  async (failure) => {
    if (failure === 'network')
      mockCheck.mockRejectedValueOnce(new Error('offline'));
    else mockCheck.mockResolvedValueOnce({ isNeedUpdate: false });
    mockCheck.mockResolvedValueOnce({
      isNeedUpdate: false,
      response: { ...mockInfo, status: EAppUpdateStatus.done },
    });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    const props = mockDialog.mock.calls[0][0] as {
      onConfirm?: (args: { close: () => Promise<void> }) => Promise<void>;
    };
    expect(mockDialog).toHaveBeenCalledWith(
      expect.objectContaining({ onConfirmText: ETranslations.global_retry }),
    );
    const instance = mockDialog.mock.results[0].value;
    await act(async () => {
      await props.onConfirm?.({ close: instance.close });
    });
    expect(mockCheck).toHaveBeenCalledTimes(2);
    expect(mockLoadingClose).toHaveBeenCalledTimes(2);
    expect(mockDialog).toHaveBeenLastCalledWith(
      expect.objectContaining({
        description: ETranslations.update_app_up_to_date,
      }),
    );
  },
);

test.each([EUpdateStrategy.manual, EUpdateStrategy.silent])(
  'first manual/opt-out discovery uses the checked snapshot (%s)',
  async (strategy) => {
    mockAutoDownload.mockResolvedValue(false);
    const response = {
      ...mockInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: strategy,
    };
    mockCheck.mockResolvedValue({ isNeedUpdate: true, response });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(mockAction).toHaveBeenCalledWith(response, expect.any(Function));
    expect(mockDownload).not.toHaveBeenCalled();
    expect(mockDialog).not.toHaveBeenCalled();
  },
);

test.each([EUpdateStrategy.manual, EUpdateStrategy.silent])(
  'a checked offer can follow the same package into details before or during preview (%s)',
  async (strategy) => {
    const response = {
      ...mockInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: strategy,
      sha256: 'a'.repeat(64),
    };
    const live = {
      ...response,
      status: EAppUpdateStatus.downloadPackage,
      currentUpdateAttemptId: 'started',
    };
    mockCheck.mockResolvedValue({ isNeedUpdate: true, response });
    mockAutoDownload.mockResolvedValue(false);
    mockAfterReply = (reply) => {
      if (
        reply.kind === 'action' &&
        (reply.method === 'onShowOffer' || reply.method === 'onShowOptIn')
      )
        mockLocalInfo.mockResolvedValue(live);
    };
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => result.current());
    expect(mockAction).toHaveBeenCalledWith(response, expect.any(Function));
    const [, canOpen] = mockAction.mock.calls[0];
    await expect(
      canOpen({ ...live, status: EAppUpdateStatus.ready, readyAt: 123 }),
    ).resolves.toBe(true);
    await expect(canOpen({ ...live, sha256: 'b'.repeat(64) })).resolves.toBe(
      false,
    );
    await expect(
      canOpen({ ...live, updateStrategy: EUpdateStrategy.force }),
    ).resolves.toBe(false);
    mockLocked = true;
    await expect(canOpen(live)).resolves.toBe(false);
    expect(mockDownload).not.toHaveBeenCalled();
  },
);

test('first silent discovery keeps background ownership and opens status instead of preview', async () => {
  mockCheck.mockResolvedValue({
    isNeedUpdate: true,
    response: {
      ...mockInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.silent,
    },
  });
  const { result } = renderHook(useDesktopUpdateMenu);
  await act(async () => {
    await result.current();
  });
  expect(mockAction).not.toHaveBeenCalled();
  expect(mockDownload).not.toHaveBeenCalled();
  expect(mockDialog).toHaveBeenCalledWith(
    expect.objectContaining({ testID: 'desktop-update-details-dialog' }),
  );
});

test.each([
  'progress',
  'ready',
  'replaced',
  'withdrawn',
  'strategy',
  'locked',
  'protected',
  'cancelled',
] as const)(
  'silent discovery presents only the live details after %s during the preference read',
  async (change) => {
    const response = {
      ...mockInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.silent,
      sha256: 'a'.repeat(64),
    };
    const live: IAppUpdateInfo = {
      ...response,
      status: EAppUpdateStatus.downloadPackage,
      currentUpdateAttemptId: 'started',
    };
    if (change === 'ready') {
      live.status = EAppUpdateStatus.ready;
      live.readyAt = 1234;
      live.downloadedEvent = {
        latestVersion: response.latestVersion,
        downloadUrl: response.downloadUrl,
        sha256: response.sha256,
      };
    }
    if (change === 'replaced') live.sha256 = 'b'.repeat(64);
    if (change === 'withdrawn') live.status = EAppUpdateStatus.done;
    if (change === 'strategy') live.updateStrategy = EUpdateStrategy.manual;
    mockCheck.mockResolvedValueOnce({ isNeedUpdate: true, response });
    mockAutoDownload.mockImplementationOnce(async () => {
      mockLocalInfo.mockResolvedValue(live);
      return true;
    });
    mockAfterReply = (reply) => {
      if (reply.kind !== 'action' || reply.method !== 'onShowUpdateDetails')
        return;
      mockLocked = change === 'locked';
      mockProtected = change === 'protected';
      if (change === 'cancelled')
        appEventBus.emitToSelf({
          type: EAppEventBusNames.CancelAppUpdateTransfer,
          payload: undefined,
        });
    };
    const host = jest.fn(() => true);
    const unregister = registerUpdateDetailsHost(host);
    try {
      const { result } = renderHook(useDesktopUpdateMenu);
      await act(async () => {
        await result.current();
      });
      if (change === 'progress' || change === 'ready')
        expect(host).toHaveBeenCalledWith(live, true);
      else expect(host).not.toHaveBeenCalled();
      expect(mockLoadingClose).toHaveBeenCalledTimes(1);
      expect(mockDialog).not.toHaveBeenCalled();
      expect(mockAction).not.toHaveBeenCalled();
      expect(mockDownload).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  },
);

test.each([true, false])(
  'menu details use an interactive host or immediately fall back when modal-covered (handled=%s)',
  async (handled) => {
    const host = jest.fn(() => handled);
    const unregister = registerUpdateDetailsHost(host);
    mockCheck.mockResolvedValue({ isNeedUpdate: true, response: mockInfo });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(host).toHaveBeenCalledWith(mockInfo, true);
    if (handled) expect(mockDialog).not.toHaveBeenCalled();
    else {
      expect(mockDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          testID: 'desktop-update-details-dialog',
          showFooter: false,
        }),
      );
      await act(async () => {
        await result.current();
      });
      expect(mockDialog).toHaveBeenCalledTimes(1);
    }
    expect(mockAction).not.toHaveBeenCalled();
    expect(mockDownload).not.toHaveBeenCalled();
    unregister();
  },
);

test.each(['locked', 'secure'])(
  'does not interrupt protected UI (%s)',
  async (state) => {
    mockLocked = state === 'locked';
    mockProtected = state === 'secure';
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(mockCheck).not.toHaveBeenCalled();
    expect(mockDialog).not.toHaveBeenCalled();
  },
);

test('a lock appearing during the first request prevents presenting its result', async () => {
  const { result, rerender } = renderHook(useDesktopUpdateMenu);
  mockCheck.mockImplementationOnce(async () => {
    mockLocked = true;
    rerender();
    return { isNeedUpdate: true, response: mockInfo };
  });
  await act(async () => {
    await result.current();
  });
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockLoadingClose).toHaveBeenCalledTimes(1);
});

test('the fallback outlives its initiating menu', async () => {
  mockCheck.mockResolvedValue({ isNeedUpdate: true, response: mockInfo });
  const { result, unmount } = renderHook(useDesktopUpdateMenu);
  await act(async () => result.current());
  expect(mockDialog).toHaveBeenCalledTimes(1);
  unmount();
  expect(isDesktopUpdateDetailsOpen()).toBe(true);
});

test('closing modal fallback with Escape restores its underlying input and preserves the draft', async () => {
  // The shared Jest setup replaces addEventListener with a no-op.
  const previousAddListener = globalThis.addEventListener;
  const previousFrame = globalThis.requestAnimationFrame;
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  };
  const input = document.createElement('input');
  const focus = document.createElement('button');
  try {
    input.value = 'Perps';
    document.body.append(input);
    input.focus();
    mockCheck.mockResolvedValue({ isNeedUpdate: true, response: mockInfo });
    const { result, unmount } = renderHook(useDesktopUpdateMenu);
    const closeUnderlyingModal = jest.fn();
    globalThis.addEventListener('keyup', closeUnderlyingModal);
    await act(async () => {
      await result.current();
    });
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
    expect(closeUnderlyingModal).not.toHaveBeenCalled();
    globalThis.removeEventListener('keyup', closeUnderlyingModal);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Perps');
    unmount();
  } finally {
    input.remove();
    focus.remove();
    globalThis.addEventListener = previousAddListener;
    globalThis.requestAnimationFrame = previousFrame;
  }
});

test('refresh failure keeps existing local download details accessible', async () => {
  mockCheck.mockRejectedValue(new Error('offline'));
  mockLocalInfo.mockResolvedValue({
    ...mockInfo,
    status: EAppUpdateStatus.downloadPackage,
  });
  const { result } = renderHook(useDesktopUpdateMenu);
  await act(async () => {
    await result.current();
  });
  expect(mockDialog).toHaveBeenCalledWith(
    expect.objectContaining({ testID: 'desktop-update-details-dialog' }),
  );
  expect(mockAction).not.toHaveBeenCalled();
});

test.each([
  { updateStrategy: EUpdateStrategy.force },
  { status: EAppUpdateStatus.manualInstall },
  { storeUrl: 'https://example.com/store' },
])(
  'preserves the legacy action for force, manual installation and stores (%j)',
  async (patch) => {
    const response = { ...mockInfo, ...patch };
    mockCheck.mockResolvedValue({ isNeedUpdate: true, response });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(mockAction).toHaveBeenCalledWith(response, expect.any(Function));
    expect(mockDialog).not.toHaveBeenCalled();
  },
);

test('seamless updates retain the existing background path', async () => {
  mockCheck.mockResolvedValue({
    isNeedUpdate: true,
    response: { ...mockInfo, updateStrategy: EUpdateStrategy.seamless },
  });
  const { result } = renderHook(useDesktopUpdateMenu);
  await act(async () => {
    await result.current();
  });
  expect(mockDownload).toHaveBeenCalledTimes(1);
  expect(mockDownload).toHaveBeenCalledWith(
    expect.objectContaining({ onForceUpdate: expect.any(Function) }),
  );
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockAction).not.toHaveBeenCalled();
});

test('ignores update menu checks outside desktop', async () => {
  const { result } = renderHook(useNonDesktopUpdateMenu);
  await act(async () => result.current());
  expect(mockCheck).not.toHaveBeenCalled();
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockLoading).not.toHaveBeenCalled();
});

test.each(['latest', 'offline', 'empty'])(
  'Escape closes the %s confirmation, consumes its keyup and allows another check',
  async (outcome) => {
    const previousAddListener = globalThis.addEventListener;
    globalThis.addEventListener =
      EventTarget.prototype.addEventListener.bind(globalThis);
    const underlyingKeyUp = jest.fn();
    globalThis.addEventListener('keyup', underlyingKeyUp);
    try {
      if (outcome === 'offline')
        mockCheck.mockRejectedValueOnce(new Error('offline'));
      else
        mockCheck.mockResolvedValueOnce({
          isNeedUpdate: false,
          response: outcome === 'empty' ? undefined : mockInfo,
        });
      mockCheck.mockResolvedValue({ isNeedUpdate: false, response: mockInfo });
      const { result, unmount } = renderHook(useDesktopUpdateMenu);
      await act(async () => result.current());
      const instance = mockDialog.mock.results.at(-1)?.value;
      const close = jest.spyOn(instance, 'close');
      const escape = (type: string, isComposing = false) =>
        globalThis.dispatchEvent(
          new KeyboardEvent(type, {
            key: 'Escape',
            isComposing,
            bubbles: true,
            cancelable: true,
          }),
        );

      act(() => {
        escape('keydown', true);
        mockProtected = true;
        escape('keydown');
        mockProtected = false;
      });
      expect(close).not.toHaveBeenCalled();

      await act(async () => {
        escape('keydown');
        escape('keyup');
      });
      expect(close).toHaveBeenCalledTimes(1);
      expect(underlyingKeyUp).not.toHaveBeenCalled();
      await act(async () => result.current());
      expect(mockCheck).toHaveBeenCalledTimes(2);
      unmount();
    } finally {
      globalThis.removeEventListener('keyup', underlyingKeyUp);
      globalThis.addEventListener = previousAddListener;
    }
  },
);

test('a failed details lock lookup after a successful check does not show a network retry', async () => {
  mockCheck.mockResolvedValue({ isNeedUpdate: true, response: mockInfo });
  const { appIsLocked } = jest.requireMock<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
  const locked = jest
    .spyOn(appIsLocked, 'get')
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('private details'));
  try {
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => result.current());
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockLoadingClose).toHaveBeenCalledTimes(1);
    expect(mockLocalInfo).toHaveBeenCalledTimes(1);
  } finally {
    locked.mockRestore();
  }
});
test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
  'preference failure offers retry for %s',
  async (updateStrategy) => {
    mockCheck.mockResolvedValueOnce({
      isNeedUpdate: true,
      response: {
        ...mockInfo,
        status: EAppUpdateStatus.notify,
        updateStrategy,
      },
    });
    mockAutoDownload.mockRejectedValueOnce(new Error('settings unavailable'));
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(defaultLogger.app.appUpdate.log).toHaveBeenCalledWith(
      'app-update ReadPreference failed: UNKNOWN',
    );
    expect(mockDialog).toHaveBeenCalledWith(
      expect.objectContaining({ onConfirmText: ETranslations.global_retry }),
    );
    expect(mockLoadingClose).toHaveBeenCalledTimes(1);
    expect(mockDownload).not.toHaveBeenCalled();
  },
);
test('a lock during a preference read stops the check without retrying', async () => {
  mockCheck.mockResolvedValueOnce({
    isNeedUpdate: true,
    response: {
      ...mockInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.silent,
    },
  });
  mockAutoDownload.mockImplementationOnce(async () => {
    mockLocked = true;
    return true;
  });
  const { result } = renderHook(useDesktopUpdateMenu);
  await act(async () => {
    await result.current();
  });
  expect(mockAutoDownload).toHaveBeenCalledTimes(1);
  expect(mockDialog).not.toHaveBeenCalled();
  expect(mockDownload).not.toHaveBeenCalled();
});

test.each(['lock', 'secure', 'replace'])(
  'discards results if %s happens on the last command reply',
  async (change) => {
    let interrupted = false;
    mockAfterReply = (reply) => {
      if (
        reply.kind !== 'action' ||
        !['onShowUpToDate', 'onShowForced'].includes(reply.method)
      )
        return;
      interrupted = true;
      mockLocked = change === 'lock';
      mockProtected = change === 'secure';
      if (change === 'replace')
        mockLocalInfo.mockResolvedValue({
          ...mockInfo,
          latestVersion: '100.0.0',
        });
    };
    const force = change !== 'secure';
    mockCheck.mockResolvedValueOnce({
      isNeedUpdate: force,
      response: {
        ...mockInfo,
        status: force ? EAppUpdateStatus.notify : EAppUpdateStatus.done,
        updateStrategy: force ? EUpdateStrategy.force : EUpdateStrategy.manual,
      },
    });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(interrupted).toBe(true);
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockAction).not.toHaveBeenCalled();
  },
);

test.each([false, true])(
  'cache clearing retires an in-flight check without presenting stale results (host lost=%s)',
  async (lost) => {
    mockCheck.mockImplementationOnce(async () => {
      appEventBus.emitToSelf({
        type: EAppEventBusNames.CancelAppUpdateTransfer,
        payload: undefined,
      });
      if (lost) mockCommands = null;
      return {
        isNeedUpdate: false,
        response: { ...mockInfo, status: EAppUpdateStatus.done },
      };
    });
    const { result } = renderHook(useDesktopUpdateMenu);
    await act(async () => {
      await result.current();
    });
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockLoadingClose).toHaveBeenCalledTimes(1);
    mockCheck.mockResolvedValueOnce({
      isNeedUpdate: false,
      response: { ...mockInfo, status: EAppUpdateStatus.done },
    });
    await act(async () => {
      await result.current();
    });
    expect(mockDialog).toHaveBeenCalledTimes(1);
  },
);

test('a command storage error shows a guarded retry', async () => {
  mockAfterReply = () => {
    mockAfterReply = undefined;
    throw new OneKeyLocalError('storage unavailable');
  };
  const { result } = renderHook(useDesktopUpdateMenu);
  await act(async () => {
    await result.current();
  });
  expect(mockDialog).toHaveBeenCalledWith(
    expect.objectContaining({ onConfirmText: ETranslations.global_retry }),
  );
});
