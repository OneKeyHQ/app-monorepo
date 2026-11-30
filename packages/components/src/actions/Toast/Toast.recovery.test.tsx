/** @jest-environment jsdom */
/* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions, react-perf/jsx-no-new-function-as-prop */
import type { ReactNode } from 'react';

import { Toast, ToastContent, setToastsSuppressed } from '.';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  dismissNativeStorageRecovery,
  getRequestedNativeStorageRecovery,
  getRequestedNativeStorageRecoveryTestSessionId,
} from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import { createNativeStorageMigrationInconsistentErrorMessage } from '@onekeyhq/shared/src/storage/nativeStorageTypes';

import {
  TOAST_COLOR_KEYS,
  TOAST_FONT_KEYS,
  setToastStyleContext,
} from './toastStyleContext';

import type {
  IToastColorKey,
  IToastFont,
  IToastFontKey,
  IToastStyleContext,
} from './toastStyleContext';
import type {
  IOverlayToastEvent,
  IOverlayToastHandlers,
  IOverlayToastSpec,
  IOverlayToastText,
} from '@onekeyfe/react-native-native-overlay';

const mockMount = jest.fn<
  { destroy: () => void },
  [{ node: ReactNode; target: string }]
>(() => ({
  destroy: jest.fn(),
}));
const { OverlayToastStore: ActualOverlayToastStore } = jest.requireActual<
  typeof import('@onekeyfe/react-native-native-overlay')
>('@onekeyfe/react-native-native-overlay');
const realToastStore = new ActualOverlayToastStore();
const mockShow = jest.fn(
  (spec: IOverlayToastSpec, handlers: IOverlayToastHandlers) =>
    realToastStore.show(spec, handlers),
);
const mockUpdate = jest.fn((spec: IOverlayToastSpec) =>
  realToastStore.update(spec),
);
const mockDismiss = jest.fn((id: string) => realToastStore.dismiss(id));
const mockAnnounceForAccessibility = jest.fn<void, [string]>();
let mockNextId = 0;
function mockView({
  children,
  onPress,
}: {
  children?: ReactNode;
  onPress?: () => void;
}) {
  return <div onClick={onPress}>{children}</div>;
}
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayToastHost: () => null,
  overlayToastStore: {
    createId: () => {
      mockNextId += 1;
      return `toast-${mockNextId}`;
    },
    getSnapshot: () => realToastStore.getSnapshot(),
    subscribe: (listener: () => void) => realToastStore.subscribe(listener),
    show: (spec: IOverlayToastSpec, handlers: IOverlayToastHandlers) =>
      mockShow(spec, handlers),
    update: (spec: IOverlayToastSpec) => mockUpdate(spec),
    dismiss: (id: string) => mockDismiss(id),
    handleEvent: (event: IOverlayToastEvent) =>
      realToastStore.handleEvent(event),
    dismissAll: () => realToastStore.dismissAll(),
    configure: jest.fn(),
  },
}));
jest.mock('react-native', () => ({
  AccessibilityInfo: {
    announceForAccessibility: (message: string) =>
      mockAnnounceForAccessibility(message),
  },
  Platform: {
    select: ({
      native,
      default: fallback,
    }: {
      native: boolean;
      default: boolean;
    }) => (platformEnv.isNative ? native : fallback),
  },
  useWindowDimensions: () => ({ height: 900 }),
  I18nManager: { isRTL: false },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isDev: false },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('../../shared/imperativeOverlayMount', () => ({
  mountImperativeOverlay: (options: { node: ReactNode; target: string }) =>
    mockMount(options),
}));
jest.mock('../../hocs/Provider/hooks/useProviderValue', () => ({
  useSettingConfig: () => ({
    HyperlinkText: ({ defaultMessage }: { defaultMessage: string }) => (
      <span>{defaultMessage}</span>
    ),
  }),
}));
jest.mock('../../hooks/usePage', () => ({ usePageWidth: () => 400 }));
jest.mock('../../hooks/useStyle', () => ({
  useMedia: () => ({ gtMd: false }),
}));
jest.mock('../../primitives', () => ({
  View: mockView,
  XStack: mockView,
  YStack: mockView,
}));
jest.mock('../../primitives/Icon/Icons', () => ({
  resolveIconName: (name: string) => name,
}));
jest.mock('../../primitives/Button', () => ({
  Button: ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button
      type="button"
      data-testid={testID}
      onClick={(event) => {
        event.stopPropagation();
        onPress?.();
      }}
    >
      {children}
    </button>
  ),
}));
jest.mock('./ShowCustom', () => ({
  ShowCustom: ({ children }: { children: ReactNode }) => <>{children}</>,
  ShowToasterClose: () => null,
}));
jest.mock('./ToastHost', () => ({ ToastHost: () => null }));
jest.mock('./toastIconHref', () => ({ getToastIconHref: () => undefined }));

const RECOVERY_TEST_ID = 'native-storage-repair-toast-action';
const appStorageError =
  createNativeStorageMigrationInconsistentErrorMessage('appStorage');
const jotaiError =
  createNativeStorageMigrationInconsistentErrorMessage('jotai');

function createContext(): IToastStyleContext {
  const colors = {} as Record<IToastColorKey, string>;
  TOAST_COLOR_KEYS.forEach((key) => {
    colors[key] = `color-${key}`;
  });
  const fonts = {} as Record<IToastFontKey, IToastFont>;
  TOAST_FONT_KEYS.forEach((key) => {
    fonts[key] = {
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '400',
      letterSpacing: 0,
    };
  });
  return {
    colors,
    fonts,
    isRTL: false,
    // The line is its own default message; plain text passes through.
    intl: {
      formatMessage: ({
        id,
        defaultMessage,
      }: {
        id: string;
        defaultMessage?: string;
      }) => defaultMessage ?? id,
    } as unknown as IToastStyleContext['intl'],
  };
}

function latest() {
  const [spec, handlers] = mockShow.mock.calls.at(-1)!;
  return { spec, handlers };
}

function textOf(text?: IOverlayToastText) {
  return (text?.paragraphs ?? [])
    .map((runs) => runs.map((run) => run.text).join(''))
    .join('\n');
}

function pressAction(testID: string) {
  const { spec, handlers } = latest();
  const action = spec.actions?.find((item) => item.testID === testID);
  expect(action).toBeTruthy();
  handlers.onAction?.(action!.id);
}

function recoveryActions() {
  return (latest().spec.actions ?? []).filter(
    (action) => action.testID === RECOVERY_TEST_ID,
  );
}

beforeEach(() => {
  realToastStore.dismissAll();
  jest.clearAllMocks();
  jest.replaceProperty(platformEnv, 'isNative', true);
  dismissNativeStorageRecovery();
  setToastStyleContext(createContext());
});
afterEach(() => jest.restoreAllMocks());

// Status toasts draw a plain 20 solid icon; errors use a round cross.
const STATUS_ICON_NAMES = {
  success: 'CheckRadioSolid',
  error: 'XCircleSolid',
} as const;

it.each(['success', 'error'] as const)(
  'settles a loading toast as %s in place and resets its lifetime once',
  (status) => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    const onClose = jest.fn();
    const toastId = 'loading-status-test';
    const loading = Toast.loading({
      title: 'Submitting',
      toastId,
      duration: Infinity,
      onClose,
    });
    const before = realToastStore.getSnapshot().items[0];
    expect(before?.spec).toMatchObject({
      id: toastId,
      icon: { kind: 'spinner' },
    });
    expect(before?.spec).not.toHaveProperty('statusIcon');

    expect(Toast.success({ title: 'Duplicate', toastId })).toBeUndefined();
    expect(
      loading?.settle(status, {
        title: 'Result',
        message: 'Details',
        duration: 2300,
      }),
    ).toBe(true);
    expect(loading?.settle(status, { title: 'Duplicate result' })).toBe(false);

    const items = realToastStore.getSnapshot().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      spec: {
        id: toastId,
        duration: 2300,
        icon: { name: STATUS_ICON_NAMES[status] },
      },
    });
    expect(textOf(items[0]?.spec.title)).toBe('Result');
    expect(items[0]?.generation).not.toBe(before?.generation);
    expect(mockShow).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();

    setToastStyleContext(createContext());
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(realToastStore.getSnapshot().items[0]?.generation).toBe(
      items[0]?.generation,
    );
    loading?.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  },
);

it.each(['success', 'error'] as const)(
  'settles a native %s result in place on the loading card',
  (status) => {
    const detach = realToastStore.attachRenderer();
    const toastId = 'native-settlement';
    try {
      const loading = Toast.loading({ title: 'Submitting', toastId });
      const before = realToastStore.getSnapshot().items[0];
      expect(loading?.settle(status, { title: 'Result' })).toBe(true);

      // Same card, new generation: the renderer redraws it and announces it.
      const items = realToastStore.getSnapshot().items;
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        visible: true,
        spec: {
          id: toastId,
          // Success 4 s, error 6 s.
          duration: status === 'success' ? 4000 : 6000,
          icon: { name: STATUS_ICON_NAMES[status] },
        },
      });
      expect(items[0]?.generation).not.toBe(before?.generation);
      expect(mockDismiss).not.toHaveBeenCalled();
    } finally {
      detach();
    }
  },
);

it.each([true, false])(
  'gives a covered result a new front card only when asked (showAtFront=%s)',
  (showAtFront) => {
    const detach = realToastStore.attachRenderer();
    const onClose = jest.fn();
    const toastId = 'covered-settlement';
    try {
      const loading = Toast.loading({ title: 'Submitting', toastId, onClose });
      Toast.notification({ title: 'Newer notification', duration: Infinity });
      expect(
        loading?.settle('success', { title: 'Result' }, { showAtFront }),
      ).toBe(true);

      const resultId = latest().spec.id;
      if (!showAtFront) {
        expect(resultId).toBe(toastId);
        return;
      }
      expect(resultId).not.toBe(toastId);
      expect(realToastStore.getSnapshot().items[0]?.spec.id).toBe(resultId);
      realToastStore.handleEvent({
        type: 'close',
        id: toastId,
        reason: 'programmatic',
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(Toast.success({ title: 'Duplicate', toastId })).toBeUndefined();
      loading?.close();
      expect(mockDismiss).toHaveBeenLastCalledWith(resultId);
      realToastStore.handleEvent({
        type: 'close',
        id: resultId,
        reason: 'programmatic',
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      detach();
    }
  },
);

it.each([true, false])(
  'retains the oldest notification when settling at queue capacity (native=%s)',
  (isNative) => {
    jest.replaceProperty(platformEnv, 'isNative', isNative);
    const detach = realToastStore.attachRenderer();
    const onClose = jest.fn();
    try {
      Toast.notification({ title: 'Oldest notification', onClose });
      const oldestId = latest().spec.id;
      const loading = Toast.loading({
        title: 'Submitting',
        duration: Infinity,
      });
      const loadingId = latest().spec.id;
      for (let index = 0; index < 18; index += 1) {
        Toast.message({ title: `Newer toast ${index}` });
      }
      expect(realToastStore.getSnapshot().items).toHaveLength(20);

      expect(
        loading?.settle(
          'success',
          { title: 'Submitted' },
          { showAtFront: true },
        ),
      ).toBe(true);

      const items = realToastStore.getSnapshot().items;
      expect(items).toHaveLength(20);
      expect(items.map(({ spec }) => spec.id)).toContain(oldestId);
      expect(items.map(({ spec }) => spec.id)).not.toContain(loadingId);
      expect(textOf(items[0]?.spec.title)).toBe('Submitted');
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      detach();
    }
  },
);

it('settles Toast.promise in place and preserves custom web position', async () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  const value = await Toast.promise(
    Promise.resolve('0xabc'),
    {
      loading: { title: 'Broadcasting transaction', position: 'top-center' },
      success: (hash) => ({ title: 'Confirmed', message: hash }),
      error: 'Broadcast failed',
    },
    { position: 'bottom-right', duration: 3200 },
  );
  expect(value).toBe('0xabc');
  const items = realToastStore.getSnapshot().items;
  expect(items).toHaveLength(1);
  expect(items[0]?.spec).toMatchObject({
    position: 'top-center',
    duration: 3200,
    icon: { name: STATUS_ICON_NAMES.success },
  });
  expect(textOf(items[0]?.spec.title)).toBe('Confirmed');
  expect(textOf(items[0]?.spec.message)).toBe('0xabc');
});

it.each([true, false])(
  'puts the web result at the front of its group (covered=%s)',
  (covered) => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    const loading = Toast.loading({
      title: 'Submitting',
      position: 'top-center',
    });
    const loadingId = latest().spec.id;
    Toast.notification({ title: 'Unrelated', position: 'bottom-right' });
    if (covered) Toast.notification({ title: 'New', position: 'top-center' });
    expect(
      loading?.settle('success', { title: 'Submitted' }, { showAtFront: true }),
    ).toBe(true);
    const result = realToastStore
      .getSnapshot()
      .items.find(({ spec }) => spec.position === 'top-center');
    expect(textOf(result?.spec.title)).toBe('Submitted');
    expect(result?.spec.id === loadingId).toBe(!covered);
  },
);

it('gives a concurrent task with the same toast ID no feedback of its own', async () => {
  const messages = { loading: 'Submitting', success: 'Done', error: 'Failed' };
  const options = { toastId: 'submission' };
  const { promise, resolve } = Promise.withResolvers<number>();
  const original = Toast.promise(promise, messages, options);
  await expect(Toast.promise(async () => 1, messages, options)).resolves.toBe(
    1,
  );
  const error = new Error('Duplicate task failed');
  await expect(
    Toast.promise(Promise.reject(error), messages, options),
  ).rejects.toBe(error);
  expect(mockShow).toHaveBeenCalledTimes(1);

  resolve(2);
  await expect(original).resolves.toBe(2);
  expect(mockShow).toHaveBeenCalledTimes(2);
  expect(latest().spec).toMatchObject({
    icon: { name: STATUS_ICON_NAMES.success },
  });
  // The result settles on the loading card.
  expect(latest().spec.id).toBe(options.toastId);
  expect(realToastStore.getSnapshot().items).toHaveLength(1);
  expect(mockAnnounceForAccessibility).not.toHaveBeenCalled();
});

it('settles a synchronous task failure at the loading position', async () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  const error = new Error('Task validation failed');
  await expect(
    Toast.promise(
      () => {
        throw error;
      },
      {
        loading: { title: 'Submitting', position: 'top-center' },
        success: 'Submitted',
        error: 'Submission failed',
      },
    ),
  ).rejects.toBe(error);
  expect(latest().spec).toMatchObject({
    position: 'top-center',
    icon: { name: STATUS_ICON_NAMES.error },
  });
});

it('preserves resolved and rejected task outcomes if a toast formatter throws', async () => {
  const error = new Error('Task failed');
  const formatter = () => {
    throw new OneKeyLocalError('Message formatting failed');
  };
  const messages = {
    loading: 'Submitting',
    success: formatter,
    error: formatter,
  };

  await expect(Toast.promise(Promise.resolve(42), messages)).resolves.toBe(42);
  expect(realToastStore.getSnapshot().items).toHaveLength(0);

  await expect(Toast.promise(Promise.reject(error), messages)).rejects.toBe(
    error,
  );
  expect(realToastStore.getSnapshot().items).toHaveLength(0);
});

it('ignores a result while the loading toast is leaving', () => {
  const detach = realToastStore.attachRenderer();
  try {
    const loading = Toast.loading({ title: 'Submitting', duration: Infinity });
    loading?.close();
    expect(loading?.settle('success', { title: 'Result' })).toBe(false);
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(realToastStore.getSnapshot().items[0]?.visible).toBe(false);
  } finally {
    detach();
  }
});

it('shows only the result if a request finishes before the toast host mounts', () => {
  setToastStyleContext(undefined);
  const loading = Toast.loading({ title: 'Submitting', duration: Infinity });
  loading?.settle('success', { title: 'Result' });
  expect(mockShow).not.toHaveBeenCalled();

  setToastStyleContext(createContext());
  expect(mockShow).toHaveBeenCalledTimes(1);
  expect(latest().spec).toMatchObject({
    duration: 4000,
    icon: { name: STATUS_ICON_NAMES.success },
  });
  expect(textOf(latest().spec.title)).toBe('Result');
  expect(mockAnnounceForAccessibility).not.toHaveBeenCalled();
});

it.each([true, false])(
  'renders ordinary notification actions with isNative=%s',
  (isNative) => {
    jest.replaceProperty(platformEnv, 'isNative', isNative);
    const open = jest.fn();
    const pressCard = jest.fn();
    Toast.notification({
      title: 'Support reply',
      message: 'A test reply',
      onPress: pressCard,
      actions: {
        label: 'View conversation',
        testID: 'test-support-notification-open',
        onPress: open,
      },
      actionsAlign: 'left',
    });
    const { spec } = latest();
    expect(spec.layout).toBe('notification');
    // Actions always sit on the right, whatever the caller asks.
    expect(spec.actionsAlign).toBe('right');
    expect(spec.actions?.map((action) => action.label)).toEqual([
      'View conversation',
    ]);
    expect(recoveryActions()).toHaveLength(0);
    pressAction('test-support-notification-open');
    expect(open).toHaveBeenCalledTimes(1);
    expect(pressCard).not.toHaveBeenCalled();
  },
);

it.each(['error', 'warning', 'success', 'message', 'loading'] as const)(
  'adds one recovery action to direct Toast.%s without changing text or presentation',
  async (method) => {
    const title = `Wrapped error: ${appStorageError}`;
    Toast[method]({
      title,
      message: 'Original message\nkept verbatim',
      duration: 8123,
      icon: 'ErrorOutline',
      toastId: `direct-${method}`,
    });
    const { spec } = latest();
    expect(spec).toMatchObject({
      id: `direct-${method}`,
      layout: 'message',
      duration: 8123,
    });
    expect(textOf(spec.title)).toBe(title);
    expect(textOf(spec.message)).toBe('Original message\nkept verbatim');
    expect(spec.icon).toMatchObject({ kind: 'icon', name: 'ErrorOutline' });
    expect(recoveryActions()).toHaveLength(1);
    expect(getRequestedNativeStorageRecovery()).toBeUndefined();
    pressAction(RECOVERY_TEST_ID);
    await waitFor(() =>
      expect(getRequestedNativeStorageRecovery()).toBe('appStorage'),
    );
    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(mockDismiss).toHaveBeenCalledWith(`direct-${method}`);
  },
);

it('matches a diagnostic only in message and preserves existing actions', async () => {
  const copy = jest.fn();
  Toast.error({
    title: 'Original title',
    message: jotaiError,
    // Copying keeps the card up, so Retry can still be pressed after it.
    actions: {
      label: 'Copy diagnostic',
      testID: 'copy',
      keepOpen: true,
      onPress: copy,
    },
    nativeStorageRecoveryTestSessionId: 'storage-repair-test-123-abc',
  });
  expect(latest().spec.actions?.map((action) => action.label)).toEqual([
    'Copy diagnostic',
    'global.retry',
  ]);
  pressAction('copy');
  expect(copy).toHaveBeenCalledTimes(1);
  expect(getRequestedNativeStorageRecovery()).toBeUndefined();
  pressAction(RECOVERY_TEST_ID);
  await waitFor(() =>
    expect(getRequestedNativeStorageRecovery()).toBe('jotai'),
  );
  expect(getRequestedNativeStorageRecoveryTestSessionId()).toBeUndefined();
});

it('retains isolated AppStorage test routing', async () => {
  Toast.error({
    title: appStorageError,
    nativeStorageRecoveryTestSessionId: 'storage-repair-test-123-abc',
  });
  pressAction(RECOVERY_TEST_ID);
  await waitFor(() =>
    expect(getRequestedNativeStorageRecoveryTestSessionId()).toBe(
      'storage-repair-test-123-abc',
    ),
  );
});

it('does not append a second managed recovery button to existing actions', () => {
  Toast.error({
    title: appStorageError,
    actions: [{ label: 'Existing repair', testID: RECOVERY_TEST_ID }],
  });
  expect(recoveryActions()).toHaveLength(1);
  expect(recoveryActions()[0]?.label).toBe('Existing repair');
});

it.each([
  'Ordinary failure',
  'Native storage migration target is inconsistent:appStorageFake',
  'App-storage MMKV migration marker is missing',
  `${appStorageError}\n${jotaiError}`,
])(
  'does not modify an unrelated, incomplete or ambiguous diagnostic',
  (title) => {
    Toast.error({
      title,
      actions: { label: 'Existing action' },
    });
    expect(recoveryActions()).toHaveLength(0);
    expect(latest().spec.actions?.map((action) => action.label)).toEqual([
      'Existing action',
    ]);
  },
);

it('does not add a repair action on non-native platforms', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  Toast.error({
    title: appStorageError,
    message: 'Unchanged',
    actions: { label: 'Existing action' },
  });
  const { spec } = latest();
  expect(recoveryActions()).toHaveLength(0);
  expect(textOf(spec.title)).toBe(appStorageError);
  expect(textOf(spec.message)).toBe('Unchanged');
});

it('covers notifications without replacing their click action or icon', async () => {
  const onPress = jest.fn();
  Toast.notification({
    title: 'Original notification',
    message: appStorageError,
    icon: 'ErrorOutline',
    onPress,
  });
  const { spec, handlers } = latest();
  expect(spec.layout).toBe('notification');
  expect(spec.icon).toMatchObject({ kind: 'icon', name: 'ErrorOutline' });
  handlers.onPress?.();
  expect(onPress).toHaveBeenCalledTimes(1);
  pressAction(RECOVERY_TEST_ID);
  await waitFor(() =>
    expect(getRequestedNativeStorageRecovery()).toBe('appStorage'),
  );
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('waits for the style context, then draws the pending toast', () => {
  setToastStyleContext(undefined);
  const onClose = jest.fn();
  const toast = Toast.success({ title: 'Early', onClose });
  expect(mockShow).not.toHaveBeenCalled();
  setToastStyleContext(createContext());
  expect(mockShow).toHaveBeenCalledTimes(1);
  expect(textOf(latest().spec.title)).toBe('Early');
  toast?.close();
  expect(mockDismiss).toHaveBeenCalledTimes(1);
});

it('covers Toast.show when custom content uses ToastContent', async () => {
  Toast.show({
    children: <ToastContent title={appStorageError} message="Custom details" />,
  });
  expect(mockMount.mock.calls[0][0].target).toBe('global');
  render(mockMount.mock.calls[0][0].node);
  expect(screen.getByText('Custom details')).toBeTruthy();
  fireEvent.click(screen.getByTestId(RECOVERY_TEST_ID));
  await waitFor(() =>
    expect(getRequestedNativeStorageRecovery()).toBe('appStorage'),
  );
});

it('logs button click analytics with testID when pressing a toast action', () => {
  const clickSpy = jest.spyOn(defaultLogger.ui.button, 'click');
  const onPress = jest.fn();
  Toast.message({
    title: 'Action analytics',
    actions: {
      label: 'Track me',
      testID: 'tracked-toast-action',
      onPress,
    },
  });
  pressAction('tracked-toast-action');
  expect(clickSpy).toHaveBeenCalledWith({
    trackId: 'tracked-toast-action',
  });
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('evicts the oldest toast past 20 items, fires its onClose once, and stops rebuilding it', () => {
  const closeCallbacks = Array.from({ length: 21 }, () => jest.fn());
  const instances = closeCallbacks.map((onClose, index) =>
    Toast.message({
      toastId: `queue-toast-${index + 1}`,
      title: `Toast ${index + 1}`,
      onClose,
    }),
  );

  expect(realToastStore.getSnapshot().items).toHaveLength(20);
  expect(
    realToastStore.getSnapshot().items.map((item) => item.spec.id),
  ).not.toContain('queue-toast-1');
  expect(closeCallbacks[0]).toHaveBeenCalledTimes(1);
  closeCallbacks.slice(1).forEach((callback) => {
    expect(callback).not.toHaveBeenCalled();
  });

  mockUpdate.mockClear();
  setToastStyleContext(createContext());
  expect(mockUpdate).toHaveBeenCalledTimes(20);
  expect(mockUpdate.mock.calls.map(([spec]) => spec.id)).not.toContain(
    'queue-toast-1',
  );

  instances[0]?.close();
  expect(closeCallbacks[0]).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  'preserves deduplication when replacing an unclosed toast (native result=%s)',
  (settled) => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const firstClose = jest.fn();
    const secondClose = jest.fn();
    const thirdClose = jest.fn();

    const first = {
      toastId: 'rate-limit-429',
      title: 'First 429',
      duration: 1000,
      onClose: firstClose,
    };
    if (settled) {
      Toast.loading(first)?.settle('error', {
        title: first.title,
        duration: first.duration,
      });
    } else {
      Toast.error(first);
    }
    const initialShows = settled ? 2 : 1;
    const firstHandlers = latest().handlers;
    expect(mockShow).toHaveBeenCalledTimes(initialShows);

    // Advance past the first deduplication window (duration + 500ms) while the
    // first card is still active (e.g. paused or in exit animation).
    now += 1600;
    Toast.error({
      toastId: 'rate-limit-429',
      title: 'Second 429',
      duration: 1000,
      onClose: secondClose,
    });
    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledTimes(initialShows + 1);
    expect(realToastStore.getSnapshot().items).toHaveLength(1);

    // Even if the first card's SDK onClose fires late, the second card's
    // deduplication window must remain intact.
    firstHandlers.onClose?.('timeout');
    now += 100;
    const duplicateResult = Toast.error({
      toastId: 'rate-limit-429',
      title: 'Duplicate 429 within window',
      duration: 1000,
      onClose: thirdClose,
    });
    expect(duplicateResult).toBeUndefined();
    expect(mockShow).toHaveBeenCalledTimes(initialShows + 1);
    expect(secondClose).not.toHaveBeenCalled();
    expect(thirdClose).not.toHaveBeenCalled();
  },
);

it('does not prematurely finish a follow-up toast created inside an evicted onClose callback', () => {
  const followUpOnClose = jest.fn();
  let followUpInstance: { close: () => void } | undefined;

  Toast.message({
    toastId: 'evict-trigger-1',
    title: 'Toast 1',
    onClose: () => {
      followUpInstance = Toast.message({
        toastId: 'follow-up-toast',
        title: 'Follow-up toast',
        onClose: followUpOnClose,
      });
    },
  });

  for (let i = 2; i <= 21; i += 1) {
    Toast.message({
      toastId: `evict-trigger-${i}`,
      title: `Toast ${i}`,
    });
  }

  expect(followUpInstance).toBeDefined();
  expect(followUpOnClose).not.toHaveBeenCalled();
  expect(
    realToastStore.getSnapshot().items.map((item) => item.spec.id),
  ).toContain('follow-up-toast');

  mockUpdate.mockClear();
  setToastStyleContext(createContext());
  expect(mockUpdate.mock.calls.map(([spec]) => spec.id)).toContain(
    'follow-up-toast',
  );

  followUpInstance?.close();
  expect(mockDismiss).toHaveBeenCalledWith('follow-up-toast');
  expect(followUpOnClose).toHaveBeenCalledTimes(1);
});

it('passes raw notification badge and thumbnail image URIs to the overlay spec', () => {
  const rawUri = 'https://uni.onekey-asset.com/push/banner.png';
  Toast.notification({
    title: 'Push with image',
    message: 'Preserve original URL',
    iconImageUri: rawUri,
    imageUri: rawUri,
  });
  const { spec } = latest();
  expect(spec.layout).toBe('notification');
  if (spec.layout === 'notification') {
    expect(spec.icon).toMatchObject({ kind: 'image', uri: rawUri });
    expect(spec.image).toMatchObject({ uri: rawUri });
  }
});

it('closes the toast after an action unless the action keeps it open', () => {
  const view = jest.fn();
  Toast.success({
    title: 'Image saved',
    actions: { label: 'View', testID: 'toast-view', onPress: view },
  });
  const viewToast = latest().spec.id;
  pressAction('toast-view');
  expect(view).toHaveBeenCalledTimes(1);
  expect(mockDismiss).toHaveBeenCalledWith(viewToast);

  mockDismiss.mockClear();
  const retry = jest.fn();
  Toast.error({
    title: 'Could not load',
    actions: {
      label: 'Retry',
      testID: 'toast-retry',
      keepOpen: true,
      onPress: retry,
    },
  });
  pressAction('toast-retry');
  expect(retry).toHaveBeenCalledTimes(1);
  expect(mockDismiss).not.toHaveBeenCalled();
});

it('reuses the card of the same message shown within 3 s', () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  Toast.success({ title: 'Address copied' });
  const first = latest().spec.id;
  now.mockReturnValue(2500);
  Toast.success({ title: 'Address copied' });
  // Shown again under the same id, which restarts its lifetime.
  expect(mockShow).toHaveBeenCalledTimes(2);
  expect(latest().spec.id).toBe(first);
  expect(realToastStore.getSnapshot().items).toHaveLength(1);
  now.mockReturnValue(6000);
  Toast.success({ title: 'Address copied' });
  expect(latest().spec.id).not.toBe(first);
  // A toast with its own action or cleanup is never merged into another.
  const second = latest().spec.id;
  Toast.success({ title: 'Address copied', onClose: jest.fn() });
  expect(latest().spec.id).not.toBe(second);
});

it('clears toasts when the app locks and drops new ones until it unlocks', async () => {
  Toast.success({ title: 'Before the lock' });
  expect(realToastStore.getSnapshot().items).toHaveLength(1);
  setToastsSuppressed(true);
  try {
    expect(realToastStore.getSnapshot().items).toHaveLength(0);
    // A dropped toast still runs its caller's cleanup.
    const onClose = jest.fn();
    expect(Toast.success({ title: 'While locked', onClose })).toBeUndefined();
    expect(Toast.notification({ title: 'Support reply' })).toBeUndefined();
    expect(realToastStore.getSnapshot().items).toHaveLength(0);
    await Promise.resolve();
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally {
    setToastsSuppressed(false);
  }
  expect(Toast.success({ title: 'After unlocking' })).toBeDefined();
});

it('makes the appended repair the primary action next to a caller action', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const env = platformEnv as { isDev?: boolean };
  env.isDev = true;
  try {
    Toast.error({
      title: 'Original title',
      message: jotaiError,
      actions: { label: 'Copy diagnostic', testID: 'copy' },
    });
    const [copy, repair] = latest().spec.actions ?? [];
    expect(copy?.label).toBe('Copy diagnostic');
    expect(repair?.testID).toBe(RECOVERY_TEST_ID);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    env.isDev = false;
    warn.mockRestore();
  }
});
