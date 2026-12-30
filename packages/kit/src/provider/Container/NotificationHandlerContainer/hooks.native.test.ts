/**
 * @jest-environment jsdom
 */

import { type ReactNode, createElement } from 'react';

import { NotificationHandlerContainer } from '.';

import {
  type ParamListBase,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { act, render, renderHook } from '@testing-library/react';

import type { Dialog } from '@onekeyhq/components';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabRoutes,
  type IInviteRewardRouteParams,
} from '@onekeyhq/shared/src/routes';
import {
  type INavigateToNotificationDetailParams,
  registerNotificationPageNavigationProcessor,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import {
  ENotificationCommand,
  ENotificationPushMessageMode,
  ENotificationViewDialogActionType,
  type IPendingNotificationClick,
} from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { showIntercom } from '../../../views/Intercom/client';

import { useInitialNotification } from './hooks.native';

const mockHandleColdStartByNotification = jest.fn<Promise<void>, unknown[]>();
const mockGetPending = jest.fn<
  Promise<IPendingNotificationClick | undefined>,
  []
>();
const mockConfirm = jest.fn<
  Promise<void>,
  [{ deliveryId: string; handled: boolean; failed?: true }]
>();
type INotificationRouter =
  typeof import('@onekeyhq/shared/src/utils/notificationsUtils');
const mockNavigate = jest.fn<
  Promise<boolean>,
  [INavigateToNotificationDetailParams]
>();
const mockGetLaunchOptions = jest.fn<Promise<unknown>, []>();
const mockWhenAppUnlocked = jest.fn<Promise<void>, [AbortSignal?]>();
const mockOpenSupportConversation = jest.fn<Promise<boolean>, [string?]>();
const mockNotificationItemClicked = jest.fn<
  void,
  Parameters<typeof defaultLogger.app.page.notificationItemClicked>
>();
const mockIsAppLocked = jest.fn<Promise<boolean>, []>();
const mockIsVersionCompatible = jest.fn<boolean, unknown[]>();
const mockIsMaskingDataSync = jest.fn<boolean, []>();
const mockShowDialog = jest.fn<void, Parameters<typeof Dialog.show>>();
const mockShowFallbackUpdateDialog = jest.fn<void, [string | null]>();
const mockOpenDapp = jest.fn();
const mockNavigateToPerpsAsync = jest.fn<Promise<boolean>, unknown[]>();
const mockToInviteRewardPage = jest.fn<
  Promise<boolean | void>,
  [IInviteRewardRouteParams?, boolean?]
>();
const mockOpenHardwareSalesOrderDetail = jest.fn<
  Promise<void>,
  [string, boolean?]
>();
const mockLocalNotification = {
  title: 'Wallet',
  content: 'Check recent activity',
  notificationId: 'wallet-notification',
};
const mockColdStartByNotification = {
  launchNotification: null,
  localLaunchNotification: null as typeof mockLocalNotification | null,
  initialNotificationTask: undefined as Promise<boolean> | undefined,
};

const mockIsForceUpdateUiActive = jest.fn(() => false);

jest.mock('../../../views/AppUpdate/hooks/forceUpdateSurfaces', () => ({
  isForceUpdateUiActive: () => mockIsForceUpdateUiActive(),
}));

jest.mock('../ColdStartByNotification', () => ({
  get ColdStartByNotification() {
    return mockColdStartByNotification;
  },
}));
jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: (signal?: AbortSignal) => mockWhenAppUnlocked(signal),
}));
jest.mock('../../../views/Intercom/client', () => ({
  showIntercom: jest.fn(),
  openIntercomFromNotification: (conversationId?: string) =>
    mockOpenSupportConversation(conversationId),
}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (props: Parameters<typeof Dialog.show>[0]) => mockShowDialog(props),
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  appIsLocked: { get: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { showToastOfError: jest.fn() },
}));
jest.mock(
  '../../../components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('../../../hooks/useReferFriends', () => ({
  useReferFriends: () => ({
    toInviteRewardPage: mockToInviteRewardPage,
    openHardwareSalesOrderDetail: mockOpenHardwareSalesOrderDetail,
  }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector/atoms', () => ({
  useActiveAccount: () => ({}),
}));
jest.mock('../../../views/Market/hooks/usePerpsNavigation', () => ({
  usePerpsNavigation: () => ({
    navigateToPerpsAsync: mockNavigateToPerpsAsync,
  }),
}));
jest.mock('../../../views/WebView/utils/webViewNavigation', () => ({
  openWebView: jest.fn(),
}));
jest.mock('./NotificationDappNavigation', () => ({
  useNotificationDappNavigation: () => mockOpenDapp,
  NotificationHandlerDiscoveryProvider: ({
    children,
  }: {
    children: ReactNode;
  }) => children,
}));
jest.mock('./hooks', () =>
  jest.requireActual<typeof import('./hooks.native')>('./hooks.native'),
);
jest.mock('../../../hooks/useVersionCompatible', () => ({
  useVersionCompatible: () => ({
    isVersionCompatible: mockIsVersionCompatible,
    showFallbackUpdateDialog: mockShowFallbackUpdateDialog,
  }),
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => mockIsMaskingDataSync() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      page: {
        notificationItemClicked: (
          ...args: Parameters<typeof mockNotificationItemClicked>
        ) => mockNotificationItemClicked(...args),
        addUnlockJob: jest.fn(),
        removeUnlockJob: jest.fn(),
        isAppLocked: jest.fn(),
      },
    },
    notification: {
      common: { notificationClicked: jest.fn() },
      support: {
        supportReplyClicked: jest.fn(),
        supportReplyReceived: jest.fn(),
        supportReplyClaimed: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => {
  const actual = jest.requireActual<INotificationRouter>(
    '@onekeyhq/shared/src/utils/notificationsUtils',
  );
  return {
    ...actual,
    __esModule: true,
    default: {
      navigateToNotificationDetail: (
        ...args: Parameters<typeof mockNavigate>
      ) => mockNavigate(...args),
    },
  };
});
jest.mock('@onekeyhq/shared/src/modules/LaunchOptionsManager', () => ({
  __esModule: true,
  default: { getLaunchOptions: () => mockGetLaunchOptions() },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: { isAppLocked: () => mockIsAppLocked() },
    serviceNotification: {
      handleColdStartByNotification: (...args: unknown[]) =>
        mockHandleColdStartByNotification(...args),
      getPendingNotificationClick: () => mockGetPending(),
      confirmNotificationClick: (params: Parameters<typeof mockConfirm>[0]) =>
        mockConfirm(params),
      takePendingSupportConversation: jest.fn(),
    },
  },
}));

const advance = (ms: number) =>
  act(async () => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.resetAllMocks();
  mockIsForceUpdateUiActive.mockReturnValue(false);
  jest.useFakeTimers();
  jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  mockColdStartByNotification.initialNotificationTask = undefined;
  mockColdStartByNotification.localLaunchNotification = null;
  mockGetLaunchOptions.mockResolvedValue(null);
  mockHandleColdStartByNotification.mockResolvedValue(undefined);
  mockNavigate.mockResolvedValue(true);
  mockWhenAppUnlocked.mockResolvedValue(undefined);
  mockIsVersionCompatible.mockReturnValue(true);
  mockIsMaskingDataSync.mockReturnValue(false);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('submits an identified Scene click to the background once across remounts', async () => {
  mockColdStartByNotification.localLaunchNotification = {
    ...mockLocalNotification,
  };
  const { unmount } = renderHook(useInitialNotification);
  await advance(350);
  expect(mockHandleColdStartByNotification).toHaveBeenCalledWith({
    notificationId: mockLocalNotification.notificationId,
    params: {
      notificationId: mockLocalNotification.notificationId,
      title: mockLocalNotification.title,
      description: mockLocalNotification.content,
      icon: undefined,
      remotePushMessageInfo: mockLocalNotification,
    },
  });
  unmount();
  renderHook(useInitialNotification);
  await advance(350);
  expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});

it.each(['localNotification', 'remoteNotification'])(
  'opens %s launch options without an ID once and without a background ACK',
  async (launchType) => {
    const message = { title: 'Synthetic title', content: 'Synthetic body' };
    mockGetLaunchOptions.mockResolvedValue({
      [launchType]: { userInfo: message },
    });
    const { unmount } = renderHook(useInitialNotification);
    await advance(350);
    unmount();
    renderHook(useInitialNotification);
    await advance(350);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({
      message,
      notificationId: '',
      isFromNotificationClick: true,
      notificationAccountId: undefined,
      mode: undefined,
      payload: undefined,
      isForegroundDelivery: undefined,
    });
    expect(mockWhenAppUnlocked).toHaveBeenCalledTimes(1);
    expect(mockHandleColdStartByNotification).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  },
);

it('passes mode, payload and account through for launch options without an ID', async () => {
  const message = {
    title: 'Synthetic title',
    content: 'Synthetic body',
    extras: {
      mode: ENotificationPushMessageMode.dialog,
      payload: '{}',
      params: { accountId: 'test-account' },
    },
  };
  mockGetLaunchOptions.mockResolvedValue({
    localNotification: { userInfo: message },
  });
  renderHook(useInitialNotification);
  await advance(350);
  expect(mockNavigate).toHaveBeenCalledWith(
    expect.objectContaining({
      message,
      mode: message.extras.mode,
      payload: message.extras.payload,
      notificationAccountId: 'test-account',
    }),
  );
});

it('rejects an incompatible launch payload before waiting for unlock', async () => {
  mockIsVersionCompatible.mockReturnValue(false);
  mockGetLaunchOptions.mockResolvedValue({
    remoteNotification: {
      userInfo: { extras: { miniBundlerVersion: '100.0.0' } },
    },
  });
  renderHook(useInitialNotification);
  await advance(350);
  expect(mockIsVersionCompatible).toHaveBeenCalledWith('100.0.0');
  expect(mockWhenAppUnlocked).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('checks travel mode again after waiting to open an ID-less launch', async () => {
  const unlock = Promise.withResolvers<void>();
  mockWhenAppUnlocked.mockReturnValue(unlock.promise);
  mockGetLaunchOptions.mockResolvedValue({
    localNotification: {
      userInfo: { title: 'Synthetic title', content: 'Synthetic body' },
    },
  });
  renderHook(useInitialNotification);
  await advance(350);
  expect(mockWhenAppUnlocked).toHaveBeenCalledTimes(1);
  mockIsMaskingDataSync.mockReturnValue(true);
  await act(async () => unlock.resolve());
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockHandleColdStartByNotification).not.toHaveBeenCalled();
});

it('retries cold-start RPC failures with the same intent and a bounded budget', async () => {
  mockColdStartByNotification.localLaunchNotification = {
    ...mockLocalNotification,
  };
  mockHandleColdStartByNotification.mockRejectedValue(
    new Error('synthetic RPC failure'),
  );
  renderHook(useInitialNotification);
  await advance(10_000);
  expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(4);
  expect(mockHandleColdStartByNotification.mock.calls).toEqual(
    Array(4).fill(mockHandleColdStartByNotification.mock.calls[0]),
  );
  expect(mockColdStartByNotification.localLaunchNotification).toEqual(
    mockLocalNotification,
  );

  await act(async () => {
    appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
  });
  mockIsMaskingDataSync.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await advance(5000);
  expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(4);
  expect(mockColdStartByNotification.localLaunchNotification).toEqual(
    mockLocalNotification,
  );
});

it('resubmits an exhausted launch on visibility recovery and drains existing clicks independently', async () => {
  const launch = clickWithMode(
    mockLocalNotification.notificationId,
    ENotificationPushMessageMode.dialog,
    '{"title":"Launch"}',
  );
  const queued = clickWithMode(
    'already-queued',
    ENotificationPushMessageMode.dialog,
    '{"title":"Already queued"}',
  );
  mockColdStartByNotification.localLaunchNotification = mockLocalNotification;
  mockHandleColdStartByNotification.mockRejectedValue(
    new Error('synthetic settings failure'),
  );
  const dialog = jest.fn();
  useRealNotificationRouter();
  const unregister = registerNotificationPageNavigationProcessor(
    jest.fn(),
    undefined,
    { [EAppEventBusNames.ShowNotificationViewDialog]: dialog },
  );
  try {
    const { unmount } = renderHook(useInitialNotification);
    await advance(10_000);
    expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(4);
    expect(dialog).not.toHaveBeenCalled();

    const submit = Promise.withResolvers<void>();
    queueClicks(queued);
    mockHandleColdStartByNotification.mockImplementation(async () => {
      await submit.promise;
      queueClicks(launch);
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
    });
    expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(5);
    expect(mockConfirm.mock.calls).toEqual([
      [{ deliveryId: queued.deliveryId, handled: true }],
    ]);

    await act(async () => submit.resolve());
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
    });
    expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(5);
    expect(mockConfirm.mock.calls).toEqual([
      [{ deliveryId: queued.deliveryId, handled: true }],
      [{ deliveryId: launch.deliveryId, handled: true }],
    ]);
    expect(dialog.mock.calls).toEqual([
      [{ payload: { title: 'Already queued' } }],
      [{ payload: { title: 'Launch' } }],
    ]);
    await advance(1);
    expect(mockNotificationItemClicked.mock.calls).toEqual([
      [queued.notificationId, 'unknown', 'app'],
      [launch.notificationId, 'unknown', 'app'],
    ]);

    unmount();
    const pulls = mockGetPending.mock.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
    await advance(5000);
    expect(mockGetPending).toHaveBeenCalledTimes(pulls);
  } finally {
    unregister();
  }
});

it.each([false, true])(
  'logs version check failures only for exceptions (%s)',
  async (throws) => {
    const logClick = jest.spyOn(
      defaultLogger.notification.common,
      'notificationClicked',
    );
    mockIsVersionCompatible.mockImplementation(() => {
      if (throws) {
        throw new OneKeyLocalError('synthetic malformed version');
      }
      return false;
    });
    const click = {
      deliveryId: `version-check-${throws}`,
      notificationId: 'test-id',
      message: undefined,
    };
    queueClicks(click);
    renderHook(useInitialNotification);
    await advance(350);
    expect(mockConfirm).toHaveBeenCalledWith({
      deliveryId: click.deliveryId,
      handled: false,
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockIsVersionCompatible).toHaveBeenCalledTimes(1);
    expect(logClick.mock.calls).toEqual(
      throws ? [['foreground', 'versionCheckFailed']] : [],
    );
  },
);

it('pulls after mounting and retries a routing failure then a lost confirmation without repeating navigation', async () => {
  const click = {
    deliveryId: 'lost-wake',
    notificationId: 'test-id',
    message: undefined,
  };
  mockGetPending.mockResolvedValue(click);
  mockNavigate.mockRejectedValueOnce(new Error('synthetic routing failure'));
  mockConfirm.mockRejectedValueOnce(
    new Error('synthetic confirmation failure'),
  );
  mockConfirm.mockImplementationOnce(async () => {
    mockGetPending.mockResolvedValue(undefined);
  });

  const { unmount } = renderHook(useInitialNotification);
  await advance(350);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockConfirm).not.toHaveBeenCalled();

  await advance(250);
  expect(mockNavigate).toHaveBeenCalledTimes(2);
  expect(mockConfirm).toHaveBeenCalledTimes(1);

  unmount();
  renderHook(useInitialNotification);
  await advance(1500);
  expect(mockNavigate).toHaveBeenCalledTimes(2);
  expect(mockConfirm).toHaveBeenCalledTimes(2);
  expect(mockConfirm).toHaveBeenLastCalledWith({
    deliveryId: click.deliveryId,
    handled: true,
  });
});

it('defers a pending click if travel mode starts while waiting for unlock', async () => {
  const unlock = Promise.withResolvers<void>();
  mockWhenAppUnlocked.mockReturnValue(unlock.promise);
  mockGetPending.mockResolvedValueOnce({
    deliveryId: 'locked-click',
    notificationId: 'test-id',
    message: undefined,
  });
  renderHook(useInitialNotification);
  await advance(350);
  appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
  expect(mockConfirm).not.toHaveBeenCalled();
  mockIsMaskingDataSync.mockReturnValue(true);
  await act(async () => unlock.resolve());
  expect(mockNavigate).not.toHaveBeenCalled();
  await advance(4250);
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(mockGetPending).toHaveBeenCalledTimes(1);
});

it('skips pulls at masked startup and stops retrying if masking starts after a pull failure', async () => {
  mockIsMaskingDataSync.mockReturnValue(true);
  renderHook(useInitialNotification);
  await advance(4600);
  expect(mockGetPending).not.toHaveBeenCalled();
  expect(mockHandleColdStartByNotification).not.toHaveBeenCalled();

  mockIsMaskingDataSync.mockReturnValue(false);
  mockGetPending.mockRejectedValueOnce(new Error('Synthetic RPC failure'));
  await act(async () => {
    appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
  });
  expect(mockGetPending).toHaveBeenCalledTimes(1);
  mockIsMaskingDataSync.mockReturnValue(true);
  await advance(4250);
  expect(mockGetPending).toHaveBeenCalledTimes(1);
  expect(mockConfirm).not.toHaveBeenCalled();
});

function queueClicks(...clicks: IPendingNotificationClick[]) {
  mockGetPending.mockImplementation(async () => clicks[0]);
  mockConfirm.mockImplementation(async ({ deliveryId }) => {
    expect(deliveryId).toBe(clicks[0]?.deliveryId);
    clicks.shift();
  });
}

function clickWithMode(
  notificationId: string,
  mode: ENotificationPushMessageMode,
  payload: unknown,
  miniBundlerVersion?: string,
): IPendingNotificationClick {
  return {
    notificationId,
    deliveryId: `delivery-${notificationId}`,
    message: {
      extras: { mode, payload, miniBundlerVersion },
    } as IPendingNotificationClick['message'],
  };
}

function supportClick(
  notificationId: string,
  conversationId: unknown,
  miniBundlerVersion?: string,
) {
  return clickWithMode(
    notificationId,
    ENotificationPushMessageMode.command,
    JSON.stringify({
      action: ENotificationCommand.openSupportConversation,
      conversationId,
    }),
    miniBundlerVersion,
  );
}

function useRealNotificationRouter() {
  const { navigateToNotificationDetail } =
    jest.requireActual<INotificationRouter>(
      '@onekeyhq/shared/src/utils/notificationsUtils',
    ).default;
  mockNavigate.mockImplementation(navigateToNotificationDetail);
  const navigation = createNavigationContainerRef<ParamListBase>();
  jest.spyOn(navigation, 'isReady').mockReturnValue(true);
  jest.spyOn(navigation, 'getState').mockReturnValue({
    key: 'fixture-stack',
    index: 0,
    routeNames: [ERootRoutes.Main],
    routes: [{ key: 'fixture-main', name: ERootRoutes.Main }],
    stale: false,
    type: 'stack',
  });
  jest.replaceProperty(appGlobals, '$navigationRef', {
    current: navigation,
  });
}

function observeNotificationFeedback() {
  const emit = jest.spyOn(appEventBus, 'emit');
  const payloads = (name: EAppEventBusNames) =>
    emit.mock.calls
      .filter(([event]) => event === name)
      .map(([, payload]): unknown => payload);
  return {
    toasts: () => payloads(EAppEventBusNames.ShowToast),
    updatePrompts: () => payloads(EAppEventBusNames.ShowFallbackUpdateDialog),
  };
}

it('waits for support to open, retries a failure, and records one click', async () => {
  useRealNotificationRouter();
  const feedback = observeNotificationFeedback();
  const click = supportClick('support', '42');
  queueClicks(click);
  const firstAttempt = Promise.withResolvers<boolean>();
  const open = jest.fn();
  mockOpenSupportConversation
    .mockReturnValueOnce(firstAttempt.promise)
    .mockImplementationOnce(async () => {
      open();
      return true;
    });

  renderHook(useInitialNotification);
  await advance(350);
  expect(mockOpenSupportConversation).toHaveBeenCalledWith('42');
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();

  await act(async () =>
    firstAttempt.reject(new Error('Synthetic open failure')),
  );
  expect(mockConfirm).not.toHaveBeenCalled();
  await advance(251);
  expect(mockOpenSupportConversation).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledTimes(1);
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  expect(mockConfirm).toHaveBeenCalledWith({
    deliveryId: click.deliveryId,
    handled: true,
  });
  expect(mockNotificationItemClicked).toHaveBeenCalledTimes(1);
  expect(feedback.toasts()).toEqual([]);
  expect(feedback.updatePrompts()).toEqual([]);
});

it.each([false, true])(
  'reports exhausted support opens once across a failed confirmation and remount (autoToast=%s)',
  async (autoToast) => {
    useRealNotificationRouter();
    const feedback = observeNotificationFeedback();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const formatMessage = jest
      .spyOn(appLocale.intl, 'formatMessage')
      .mockReturnValue('Try again');
    const failed = supportClick('exhausted-support', '42');
    const next = supportClick('next-support', '43');
    const message = 'Synthetic open failure for conversation 42';
    mockOpenSupportConversation
      .mockRejectedValueOnce(new OneKeyLocalError({ message, autoToast }))
      .mockImplementation(async (id) => {
        if (id === '42') {
          throw new OneKeyLocalError(message);
        }
        return true;
      });
    queueClicks(failed, next);
    mockConfirm.mockRejectedValueOnce(
      new Error('Synthetic confirmation failure'),
    );

    const { unmount } = renderHook(useInitialNotification);
    await advance(350 + 250 + 1000);
    expect(mockOpenSupportConversation).toHaveBeenCalledTimes(3);
    expect(warn).not.toHaveBeenCalled();
    expect(feedback.toasts()).toEqual([]);
    expect(mockConfirm).not.toHaveBeenCalled();

    await advance(3000);
    const failedConfirmation = {
      deliveryId: failed.deliveryId,
      handled: false,
      failed: true,
    };
    expect(mockConfirm.mock.calls).toEqual([[failedConfirmation]]);
    const toastsAtExhaustion = feedback.toasts();

    unmount();
    renderHook(useInitialNotification);
    await advance(1000);
    expect(mockOpenSupportConversation.mock.calls).toEqual([
      ['42'],
      ['42'],
      ['42'],
      ['42'],
      ['43'],
    ]);
    expect(mockConfirm.mock.calls).toEqual([
      [failedConfirmation],
      [failedConfirmation],
      [{ deliveryId: next.deliveryId, handled: true }],
    ]);
    expect(feedback.updatePrompts()).toEqual([]);
    expect(warn.mock.calls).toEqual([
      [
        'Failed to open Intercom',
        {
          message: 'Support notification could not be opened',
          autoToast,
        },
      ],
    ]);
    expect(toastsAtExhaustion).toEqual(
      autoToast ? [] : [{ method: 'error', title: 'Try again' }],
    );
    expect(feedback.toasts()).toEqual(toastsAtExhaustion);
    expect(formatMessage.mock.calls).toEqual(
      autoToast
        ? []
        : [[{ id: ETranslations.global_unknown_error_retry_message }]],
    );
    expect(mockNotificationItemClicked.mock.calls.map(([id]) => id)).toEqual([
      failed.notificationId,
      next.notificationId,
    ]);
  },
);

it.each(['travel mode', 'unmount'])(
  'suppresses late support failure feedback after %s',
  async (cancellation) => {
    useRealNotificationRouter();
    const feedback = observeNotificationFeedback();
    const finalAttempt = Promise.withResolvers<boolean>();
    const openError = new Error('Synthetic open failure');
    mockOpenSupportConversation
      .mockRejectedValueOnce(openError)
      .mockRejectedValueOnce(openError)
      .mockRejectedValueOnce(openError)
      .mockReturnValueOnce(finalAttempt.promise);
    queueClicks(supportClick(`cancelled-support-${cancellation}`, '42'));

    const { unmount } = renderHook(useInitialNotification);
    await advance(4600);
    expect(mockOpenSupportConversation).toHaveBeenCalledTimes(4);
    if (cancellation === 'travel mode') {
      mockIsMaskingDataSync.mockReturnValue(true);
    } else {
      unmount();
    }
    await act(async () =>
      finalAttempt.reject(new Error('Synthetic late open failure')),
    );
    await advance(4250);

    expect(mockOpenSupportConversation).toHaveBeenCalledTimes(4);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(feedback.toasts()).toEqual([]);
    expect(feedback.updatePrompts()).toEqual([]);
  },
);

it('keeps the router update fallback for an invalid support conversation ID', async () => {
  useRealNotificationRouter();
  const feedback = observeNotificationFeedback();
  const click = supportClick('invalid-support', { invalid: true }, '1.0.0');
  queueClicks(click);

  renderHook(useInitialNotification);
  await advance(4600);

  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockOpenSupportConversation).not.toHaveBeenCalled();
  expect(mockConfirm.mock.calls).toEqual([
    [{ deliveryId: click.deliveryId, handled: false }],
  ]);
  expect(feedback.updatePrompts()).toEqual([{ version: '1.0.0' }]);
  expect(feedback.toasts()).toEqual([]);
});

it('leaves incompatible support notifications to the version guard', async () => {
  useRealNotificationRouter();
  const feedback = observeNotificationFeedback();
  const click = supportClick('incompatible-support', '42', '99.0.0');
  mockIsVersionCompatible.mockReturnValue(false);
  queueClicks(click);

  renderHook(useInitialNotification);
  await advance(4600);

  expect(mockIsVersionCompatible.mock.calls).toEqual([['99.0.0']]);
  expect(mockWhenAppUnlocked).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockOpenSupportConversation).not.toHaveBeenCalled();
  expect(mockConfirm.mock.calls).toEqual([
    [{ deliveryId: click.deliveryId, handled: false }],
  ]);
  expect(feedback.toasts()).toEqual([]);
});

it.each([
  ENotificationPushMessageMode.page,
  ENotificationPushMessageMode.dialog,
])(
  'awaits async page routing before acknowledging it or processing the next mode %s',
  async (nextMode) => {
    useRealNotificationRouter();
    const first = clickWithMode(
      'first-page',
      ENotificationPushMessageMode.page,
      '{"screen":"first-page"}',
    );
    const second = clickWithMode(
      'second-route',
      nextMode,
      '{"screen":"second-page","title":"Fixture dialog"}',
    );
    queueClicks(first, second);

    const firstPage = Promise.withResolvers<void>();
    const processPage = jest.fn().mockReturnValueOnce(firstPage.promise);
    const dialog = jest.fn();
    const unregister = registerNotificationPageNavigationProcessor(
      processPage,
      undefined,
      { [EAppEventBusNames.ShowNotificationViewDialog]: dialog },
    );
    try {
      renderHook(useInitialNotification);
      await advance(350);
      expect(processPage).toHaveBeenCalledTimes(1);
      expect(processPage).toHaveBeenCalledWith(
        expect.objectContaining({ payload: { screen: 'first-page' } }),
        true,
      );
      expect(dialog).not.toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();

      await act(async () => firstPage.resolve());
      expect(mockConfirm.mock.calls).toEqual([
        [{ deliveryId: first.deliveryId, handled: true }],
        [{ deliveryId: second.deliveryId, handled: true }],
      ]);
      if (nextMode === ENotificationPushMessageMode.page) {
        expect(processPage).toHaveBeenCalledTimes(2);
        expect(dialog).not.toHaveBeenCalled();
      } else {
        expect(processPage).toHaveBeenCalledTimes(1);
        expect(dialog).toHaveBeenCalledWith({
          payload: { screen: 'second-page', title: 'Fixture dialog' },
        });
      }
    } finally {
      unregister();
    }
  },
);

it('discards an invalid URL payload without retrying and releases an exhausted route without acknowledging it', async () => {
  useRealNotificationRouter();
  const feedback = observeNotificationFeedback();
  const invalid = clickWithMode(
    'invalid-url',
    ENotificationPushMessageMode.openInBrowser,
    { url: 'https://example.com' },
  );
  const failing = clickWithMode(
    'failing-page',
    ENotificationPushMessageMode.page,
    '{"screen":"failing-page"}',
  );
  const valid = clickWithMode(
    'valid-dialog',
    ENotificationPushMessageMode.dialog,
    '{"title":"Fixture dialog"}',
  );
  queueClicks(invalid, failing, valid);
  const processPage = jest
    .fn()
    .mockRejectedValue(new OneKeyLocalError('Synthetic page failure'));
  const dialog = jest.fn();
  const unregister = registerNotificationPageNavigationProcessor(
    processPage,
    undefined,
    { [EAppEventBusNames.ShowNotificationViewDialog]: dialog },
  );
  try {
    renderHook(useInitialNotification);
    await advance(350);
    expect(mockConfirm.mock.calls).toEqual([
      [{ deliveryId: invalid.deliveryId, handled: false }],
    ]);
    expect(processPage).toHaveBeenCalledTimes(1);
    expect(dialog).not.toHaveBeenCalled();

    await advance(4250);
    expect(processPage).toHaveBeenCalledTimes(4);
    expect(feedback.updatePrompts()).toEqual([{ version: null }]);
    expect(feedback.toasts()).toEqual([]);
    expect(
      mockNotificationItemClicked.mock.calls.filter(
        ([notificationId]) => notificationId === failing.notificationId,
      ),
    ).toHaveLength(1);
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(mockConfirm.mock.calls.slice(1)).toEqual([
      [{ deliveryId: failing.deliveryId, handled: false, failed: true }],
      [{ deliveryId: valid.deliveryId, handled: true }],
    ]);
  } finally {
    unregister();
  }
});

it('blocks a queued click if force update appears during unlock', async () => {
  useRealNotificationRouter();
  const unlock = Promise.withResolvers<void>();
  mockWhenAppUnlocked.mockReturnValue(unlock.promise);
  const click = supportClick('support', '42');
  queueClicks(click);
  render(createElement(NotificationHandlerContainer));
  await advance(350);
  expect(mockGetPending).toHaveBeenCalled();
  expect(mockConfirm).not.toHaveBeenCalled();
  mockIsForceUpdateUiActive.mockReturnValue(true);
  await act(async () => unlock.resolve());
  expect(mockOpenSupportConversation).not.toHaveBeenCalled();
  expect(mockConfirm).toHaveBeenCalledWith({
    deliveryId: click.deliveryId,
    handled: false,
  });
});

it('does not confirm a cancelled Perps navigation as handled', async () => {
  useRealNotificationRouter();
  const click = clickWithMode(
    'perps',
    ENotificationPushMessageMode.page,
    JSON.stringify({
      screen: ERootRoutes.Main,
      params: { screen: ETabRoutes.Perp },
    }),
  );
  queueClicks(click);
  mockNavigateToPerpsAsync.mockResolvedValueOnce(false);
  render(createElement(NotificationHandlerContainer));
  await advance(350);
  expect(mockNavigateToPerpsAsync).toHaveBeenCalledTimes(1);
  expect(mockConfirm).toHaveBeenCalledWith({
    deliveryId: click.deliveryId,
    handled: false,
  });
});

it('consumes a blocked support tap without replaying it on remount', async () => {
  mockIsForceUpdateUiActive.mockReturnValue(true);
  const first = render(createElement(NotificationHandlerContainer));
  await advance(0);
  const take = jest.spyOn(
    backgroundApiProxy.serviceNotification,
    'takePendingSupportConversation',
  );
  take.mockClear().mockResolvedValueOnce({ conversationId: 'test' });
  await act(async () => {
    appEventBus.emit(EAppEventBusNames.ExecuteNotificationCommand, {
      action: ENotificationCommand.openSupportConversation,
    });
  });
  expect(take).toHaveBeenCalledTimes(1);
  expect(showIntercom).not.toHaveBeenCalled();
  first.unmount();
  mockIsForceUpdateUiActive.mockReturnValue(false);
  render(createElement(NotificationHandlerContainer));
  await advance(0);
  expect(showIntercom).not.toHaveBeenCalled();
});

it('blocks legacy notification events only while the force update is active', async () => {
  render(createElement(NotificationHandlerContainer));
  const deliver = async () =>
    act(async () => {
      appEventBus.emit(
        EAppEventBusNames.ShowNotificationInDappPage,
        'https://onekey.so',
      );
      appEventBus.emit(EAppEventBusNames.ExecuteNotificationCommand, {
        action: ENotificationCommand.openRewardDistributionHistoryModal,
      });
    });
  mockIsForceUpdateUiActive.mockReturnValue(true);
  await deliver();
  expect(mockOpenDapp).not.toHaveBeenCalled();
  expect(mockToInviteRewardPage).not.toHaveBeenCalled();
  mockIsForceUpdateUiActive.mockReturnValue(false);
  await deliver();
  expect(mockOpenDapp).toHaveBeenCalledTimes(1);
  expect(mockToInviteRewardPage).toHaveBeenCalledTimes(1);
});

it('discards cancelled reward navigation and continues to the next click without retrying or prompting for an update', async () => {
  useRealNotificationRouter();
  const payload = JSON.stringify({
    action: ENotificationCommand.openRewardDistributionHistoryModal,
  });
  const cancelled = clickWithMode(
    'cancelled-reward',
    ENotificationPushMessageMode.command,
    payload,
  );
  const next = clickWithMode(
    'next-reward',
    ENotificationPushMessageMode.command,
    payload,
  );
  queueClicks(cancelled, next);
  const pending = Promise.withResolvers<boolean>();
  mockToInviteRewardPage
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(undefined);

  render(createElement(NotificationHandlerContainer));
  await advance(350);
  expect(mockToInviteRewardPage).toHaveBeenCalledTimes(1);
  expect(mockToInviteRewardPage).toHaveBeenCalledWith(
    { tab: 'invite', showRewardDistributionHistory: true },
    true,
  );
  expect(mockConfirm).not.toHaveBeenCalled();

  await act(async () => pending.resolve(false));
  await advance(4250);
  expect(mockConfirm.mock.calls).toEqual([
    [{ deliveryId: cancelled.deliveryId, handled: false }],
    [{ deliveryId: next.deliveryId, handled: true }],
  ]);
  expect(mockToInviteRewardPage).toHaveBeenCalledTimes(2);
  expect(mockShowFallbackUpdateDialog).not.toHaveBeenCalled();
});

it('silently ignores cancelled reward navigation from the legacy event', async () => {
  mockToInviteRewardPage.mockResolvedValueOnce(false);
  render(createElement(NotificationHandlerContainer));

  await act(async () => {
    appEventBus.emit(EAppEventBusNames.ExecuteNotificationCommand, {
      action: ENotificationCommand.openRewardDistributionHistoryModal,
    });
  });
  expect(mockToInviteRewardPage).toHaveBeenCalledTimes(1);
  expect(mockToInviteRewardPage).toHaveBeenCalledWith(
    { tab: 'invite', showRewardDistributionHistory: true },
    undefined,
  );
  expect(mockShowFallbackUpdateDialog).not.toHaveBeenCalled();
});

it.each([
  { action: 'unknown-command' },
  {
    action: ENotificationCommand.openHardwareSalesOrder,
    data: { orderId: ' ' },
  },
])('prompts for an update on both paths for $action', async (command) => {
  useRealNotificationRouter();
  const click = clickWithMode(
    command.action,
    ENotificationPushMessageMode.command,
    JSON.stringify(command),
  );
  queueClicks(click);
  render(createElement(NotificationHandlerContainer));

  await advance(350);
  expect(mockConfirm.mock.calls).toEqual([
    [{ deliveryId: click.deliveryId, handled: false }],
  ]);
  expect(mockShowFallbackUpdateDialog.mock.calls).toEqual([[null]]);

  await act(async () => {
    appEventBus.emit(EAppEventBusNames.ExecuteNotificationCommand, command);
  });
  expect(mockShowFallbackUpdateDialog.mock.calls).toEqual([[null], [null]]);
  expect(mockOpenHardwareSalesOrderDetail).not.toHaveBeenCalled();
});

it.each([
  ['dialog', false],
  ['order', false],
  ['dialog', true],
  ['order', true],
] as const)(
  'waits for %s execution with retry exhaustion %s',
  async (route, exhausts) => {
    useRealNotificationRouter();
    const isDialog = route === 'dialog';
    const click = clickWithMode(
      `foreground-${route}-${exhausts}`,
      isDialog
        ? ENotificationPushMessageMode.dialog
        : ENotificationPushMessageMode.command,
      JSON.stringify(
        isDialog
          ? {
              title: 'Fixture dialog',
              onConfirm: {
                actionType: ENotificationViewDialogActionType.openInBrowser,
                payload: 'https://example.com',
              },
            }
          : {
              action: ENotificationCommand.openHardwareSalesOrder,
              data: { orderId: 'fixture-order' },
            },
      ),
    );
    queueClicks(click);
    const failedOrder = Promise.withResolvers<void>();
    const presented = jest.fn();
    const failure = new Error('Synthetic presentation failure');
    const throwPresentationError = () => {
      throw failure;
    };
    mockShowDialog
      .mockImplementationOnce(throwPresentationError)
      .mockImplementation(exhausts ? throwPresentationError : presented);
    mockOpenHardwareSalesOrderDetail
      .mockReturnValueOnce(failedOrder.promise)
      .mockImplementation(async () => {
        if (exhausts) throw failure;
        presented();
      });
    const processor = isDialog
      ? mockShowDialog
      : mockOpenHardwareSalesOrderDetail;

    render(createElement(NotificationHandlerContainer));
    await advance(350);
    expect(processor).toHaveBeenCalledTimes(1);
    if (!isDialog) {
      expect(processor).toHaveBeenCalledWith('fixture-order', true);
      expect(mockConfirm).not.toHaveBeenCalled();
      await act(async () => failedOrder.reject(failure));
    }
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(presented).not.toHaveBeenCalled();

    await advance(250);
    expect(processor).toHaveBeenCalledTimes(2);
    if (exhausts) {
      expect(mockConfirm).not.toHaveBeenCalled();
      await advance(4000);
      expect(processor).toHaveBeenCalledTimes(4);
      expect(presented).not.toHaveBeenCalled();
      expect(mockConfirm.mock.calls).toEqual([
        [{ deliveryId: click.deliveryId, handled: false, failed: true }],
      ]);
    } else {
      expect(presented).toHaveBeenCalledTimes(1);
      expect(mockConfirm.mock.calls).toEqual([
        [{ deliveryId: click.deliveryId, handled: true }],
      ]);
    }
    expect(mockNotificationItemClicked).toHaveBeenCalledTimes(1);
  },
);

it('recovers on remount when the unlock broadcast arrives before the lock-state RPC reply', async () => {
  const { whenAppUnlocked } = jest.requireActual<
    typeof import('../../../utils/passwordUtils')
  >('../../../utils/passwordUtils');
  mockWhenAppUnlocked.mockImplementation(whenAppUnlocked);
  const originalLockRead = Promise.withResolvers<boolean>();
  const remountedLockRead = Promise.withResolvers<boolean>();
  mockIsAppLocked
    .mockReturnValueOnce(originalLockRead.promise)
    .mockReturnValueOnce(remountedLockRead.promise)
    .mockResolvedValueOnce(false);
  const click = clickWithMode(
    'unlock-race',
    ENotificationPushMessageMode.dialog,
    '{}',
  );
  queueClicks(click);
  const { unmount } = renderHook(useInitialNotification);
  await advance(350);
  expect(mockIsAppLocked).toHaveBeenCalledTimes(1);
  unmount();
  renderHook(useInitialNotification);
  await advance(350);
  expect(mockIsAppLocked).toHaveBeenCalledTimes(2);

  await act(async () => {
    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    remountedLockRead.resolve(true);
  });
  expect(mockNavigate).not.toHaveBeenCalled();
  await advance(100);
  expect(mockIsAppLocked).toHaveBeenCalledTimes(3);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockConfirm.mock.calls).toEqual([
    [{ deliveryId: click.deliveryId, handled: true }],
  ]);

  await act(async () => originalLockRead.resolve(true));
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});
