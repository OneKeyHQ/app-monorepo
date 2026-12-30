/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type { IDialogContainerProps } from '@onekeyhq/components';
import { Dialog } from '@onekeyhq/components';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import { withDownloadMutex } from '../../../components/AppUpdate/updateMutex';
import { isForceUpdateUiActive } from '../hooks/forceUpdateSurfaces';
import {
  CONTACT_SUPPORT_RECHECK_INTERVAL_MS,
  markPendingContactSupportHandoff,
  useForceUpdateContactSupport,
} from '../hooks/useForceUpdateContactSupport';

import { showFeaturedChangelogDialog } from './showFeaturedChangelogDialog';

const mockClose = jest.fn<Promise<void>, []>();
const mockRelease = jest.fn();
const mockPushModal = jest.fn();
const mockPushFullModal = jest.fn();
const mockGetUpdateInfo = jest.fn<Promise<IAppUpdateInfo>, []>();
const mockRefresh = jest.fn<Promise<IAppUpdateInfo | undefined>, []>();
const mockOpenSupport = jest.fn(async () => {});
const mockDownloadPackage = jest.fn();
const mockDownloadASC = jest.fn(async () => {});
const mockRequestTransfer = jest.fn();
const mockOpenUrlExternal = jest.fn<void, unknown[]>();
const mockOpenDesktopUpdateDetails = jest
  .fn<Promise<boolean>, unknown[]>()
  .mockResolvedValue(true);
let mockAcceptHandoff: (accepted: boolean) => void = () => {};
const mockWaitForHandoff = jest.fn(
  () =>
    new Promise<boolean>((resolve) => {
      mockAcceptHandoff = resolve;
    }),
);
let mockNative = false;
let mockDesktop = false;

let mockFileType = 1;
let mockContainerProps: IDialogContainerProps;
let mockUpdateInfo: IAppUpdateInfo;

function createUpdateInfo(
  latestVersion: string,
  updateStrategy: EUpdateStrategy,
  title: string,
): IAppUpdateInfo {
  return {
    latestVersion,
    updateAt: 0,
    status: EAppUpdateStatus.notify,
    updateStrategy,
    downloadUrl: `https://cdn.onekey.so/OneKey-${latestVersion}.dmg`,
    featuredChangelog: {
      version: latestVersion,
      features: [
        {
          title,
          mediaUrl: 'https://cdn.onekey.so/changelog.png',
          mediaType: 'image',
        },
      ],
    },
  };
}

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Dialog: { show: jest.fn() },
    DialogContainer: React.forwardRef(
      ({ renderContent, ...props }: IDialogContainerProps, _ref) => {
        mockContainerProps = props;
        return <>{renderContent}</>;
      },
    ),
    Toast: { success: jest.fn() },
    useDialogSheetLayout: () => ({ isSheet: false, bodyHeight: 0 }),
    acquireDeferredGuideBlocker: () => mockRelease,
  };
});
jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  appUpdatePersistAtom: { atom: () => 'test-update' },
  useAppUpdatePersistAtom: () => [mockUpdateInfo],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: () => mockUpdateInfo },
}));
jest.mock('@onekeyhq/shared/src/appUpdate', () => ({
  EAppUpdateStatus: {
    notify: 'notify',
    done: 'done',
    failed: 'failed',
    updateIncomplete: 'updateIncomplete',
    downloadPackage: 'downloadPackage',
    downloadPackageFailed: 'downloadPackageFailed',
    downloadASCFailed: 'downloadASCFailed',
    verifyASCFailed: 'verifyASCFailed',
    verifyPackageFailed: 'verifyPackageFailed',
    manualInstall: 'manualInstall',
    ready: 'ready',
  },
  EUpdateStrategy: {
    silent: 0,
    force: 1,
    manual: 2,
    seamless: 3,
  },
  EUpdateFileType: { appShell: 1, jsBundle: 2 },
  getUpdateFileType: () => mockFileType,
  isUsableUpdateDownloadUrl: (url?: string) => !!url?.startsWith('https://'),
  updateIntent: () => 'intent',
  isFirstLaunchAfterUpdated: () => false,
  isAllowedFeaturedHref: () => false,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { appUpdate: { whatsNewClosed: jest.fn() } },
    update: { app: { log: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return mockNative;
    },
    get isDesktop() {
      return mockDesktop;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  parseNotificationPayload: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => mockOpenUrlExternal(...args),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAppUpdate: {
      fetchAppUpdateInfo: () => mockRefresh(),
      getUpdateInfo: () => mockGetUpdateInfo(),
    },
  },
}));
jest.mock('../../../components/AppUpdate/openDesktopUpdateDetails', () => ({
  closeDesktopUpdateDetails: async () => {},
  openDesktopUpdateDetails: (...args: unknown[]) =>
    mockOpenDesktopUpdateDetails(...args),
}));
jest.mock('../../../components/AppUpdate/useDownloadPackage', () => ({
  useDownloadPackage: () => ({
    requestTransfer: mockRequestTransfer,
    downloadPackage: mockDownloadPackage,
    downloadASC: mockDownloadASC,
  }),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: mockPushModal,
    pushFullModal: mockPushFullModal,
  }),
}));
jest.mock('../../../routes/config/deeplink', () => ({
  handleDeepLinkUrl: jest.fn(),
}));
jest.mock('../components/FeaturedCarousel', () => ({
  FeaturedCarousel: () => null,
}));
jest.mock('../components/FeaturedFooter', () => ({
  FeaturedFooter: ({
    onCtaPress,
    onContactSupportPress,
  }: {
    onCtaPress?: () => void;
    onContactSupportPress?: () => void;
  }) => (
    <>
      <button onClick={onCtaPress}>Download and verify</button>
      <button onClick={onContactSupportPress}>Contact support</button>
    </>
  ),
}));
jest.mock('../../../components/AppUpdate', () =>
  jest.requireActual<
    typeof import('../../../components/AppUpdate/updateStrategy')
  >('../../../components/AppUpdate/updateStrategy'),
);
jest.mock('../hooks/useForceUpdateContactSupport', () => ({
  ...jest.requireActual<typeof import('../hooks/useForceUpdateContactSupport')>(
    '../hooks/useForceUpdateContactSupport',
  ),
  markPendingContactSupportHandoff: jest.fn(),
  waitForContactSupportHandoff: () => mockWaitForHandoff(),
}));

describe.each([false, true])(
  'featured update support with native=%s',
  (native) => {
    beforeEach(() => {
      mockNative = native;
      mockDesktop = false;

      mockFileType = 1;
      mockUpdateInfo = createUpdateInfo(
        '99.0.0',
        EUpdateStrategy.force,
        'Test update',
      );
      jest.clearAllMocks();
      jest.useFakeTimers();
      jest.mocked(Dialog.show).mockReturnValue({
        close: mockClose,
        isExist: () => true,
        getForm: () => undefined,
      });
    });
    afterEach(() => jest.useRealTimers());

    it('waits for the dialog exit, transfers the force lock, then opens support', async () => {
      let finishClose: () => void = () => {};
      mockClose.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishClose = resolve;
          }),
      );
      showFeaturedChangelogDialog({ isPreInstall: true });
      const props = jest.mocked(Dialog.show).mock.calls[0][0];
      const container = props.dialogContainer?.({ ref: { current: null } });
      render(<>{container}</>);
      expect(await props.onBeforeClose?.()).toBe(false);
      expect(mockContainerProps.dismissOnOverlayPress).toBe(false);
      expect(mockContainerProps.disableSystemClose).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Contact support' }));
      expect(markPendingContactSupportHandoff).toHaveBeenCalledTimes(1);
      expect(mockClose).toHaveBeenCalledWith({ flag: 'programmatic' });
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockOpenSupport).not.toHaveBeenCalled();
      expect(mockRelease).not.toHaveBeenCalled();
      await act(async () => finishClose());
      expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.UpdatePreview,
        params: { latestVersion: '99.0.0', isForceUpdate: true },
      });
      expect(mockOpenSupport).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
      // No fixed delay: support waits for UpdatePreview to take over the lock.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5000);
      });
      expect(mockWaitForHandoff).toHaveBeenCalledTimes(1);
      expect(mockOpenSupport).not.toHaveBeenCalled();
      await act(async () => mockAcceptHandoff(true));
      expect(mockOpenSupport).toHaveBeenCalledTimes(1);
      expect(await props.onBeforeClose?.({ flag: 'programmatic' })).toBe(true);
      expect(await props.onBeforeClose?.()).toBe(false);
    });
  },
);

describe('featured pre-install CTA desktop capsule consolidation (change #1)', () => {
  beforeEach(() => {
    mockNative = false;
    mockDesktop = true;

    mockFileType = 1;
    mockUpdateInfo = createUpdateInfo(
      '6.9.0',
      EUpdateStrategy.manual,
      'Desktop update',
    );
    jest.clearAllMocks();
    mockGetUpdateInfo
      .mockReset()
      .mockImplementation(async () => ({ ...mockUpdateInfo }));
    mockDownloadPackage.mockReset();
    mockClose.mockResolvedValue(undefined);
    mockOpenDesktopUpdateDetails.mockResolvedValue(true);
    jest.useFakeTimers();
    jest.mocked(Dialog.show).mockReturnValue({
      close: mockClose,
      isExist: () => true,
      getForm: () => undefined,
    });
  });

  afterEach(() => jest.useRealTimers());

  function openAndRender() {
    showFeaturedChangelogDialog({ isPreInstall: true });
    const props = jest.mocked(Dialog.show).mock.calls[0][0];
    const container = props.dialogContainer?.({ ref: { current: null } });
    const view = render(<>{container}</>);
    return () =>
      view.rerender(<>{props.dialogContainer?.({ ref: { current: null } })}</>);
  }

  it('desktop + capsule-managed + notify starts download and closes dialog without opening DownloadVerify', async () => {
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({ onForceUpdate: expect.any(Function) }),
    );
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + downloadASCFailed requests a manual receipt retry and closes without DownloadVerify', async () => {
    mockUpdateInfo.status = EAppUpdateStatus.downloadASCFailed;
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadASC).not.toHaveBeenCalled();
    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedStatus: EAppUpdateStatus.downloadASCFailed,
        userInitiated: true,
        intent: expect.any(String),
      }),
    );
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it.each([EAppUpdateStatus.downloadPackageFailed, EAppUpdateStatus.failed])(
    'desktop + capsule-managed + %s calls userInitiated downloadPackage and closes without DownloadVerify',
    async (status) => {
      mockUpdateInfo.status = status;
      openAndRender();
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Download and verify' }),
        );
        await jest.advanceTimersByTimeAsync(500);
      });

      expect(mockDownloadPackage).toHaveBeenCalledWith(
        expect.objectContaining({ userInitiated: true }),
      );
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(mockPushModal).not.toHaveBeenCalled();
    },
  );

  it('desktop + capsule-managed + ready closes dialog and opens desktop details instead of silently disappearing', async () => {
    const refresh = openAndRender();
    mockUpdateInfo = { ...mockUpdateInfo, status: EAppUpdateStatus.ready };
    refresh();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      expect.objectContaining(mockUpdateInfo),
      expect.objectContaining({ waitForOverlayExit: true }),
    );
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it.each([EAppUpdateStatus.notify, EAppUpdateStatus.downloadPackageFailed])(
    'holds guides and transfers %s from a closing changelog to the current force target once',
    async (status) => {
      mockUpdateInfo.status = status;
      let finishClose = () => {};
      mockClose.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishClose = resolve;
          }),
      );
      mockGetUpdateInfo.mockResolvedValue({
        latestVersion: '7.0.0',
        updateAt: 0,
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.force,
      });
      openAndRender();
      const cta = screen.getByRole('button', { name: 'Download and verify' });
      fireEvent.click(cta);
      fireEvent.click(cta);
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(mockRelease).not.toHaveBeenCalled();
      expect(mockDownloadPackage).not.toHaveBeenCalled();
      expect(mockPushFullModal).not.toHaveBeenCalled();

      await act(async () => finishClose());
      expect(mockDownloadPackage).not.toHaveBeenCalled();
      expect(mockPushFullModal).toHaveBeenCalledTimes(1);
      expect(mockPushFullModal).toHaveBeenCalledWith(
        EModalRoutes.AppUpdateModal,
        {
          screen: EAppUpdateRoutes.UpdatePreview,
          params: {
            latestVersion: '7.0.0',
            isForceUpdate: true,
            autoClose: true,
          },
        },
      );
      expect(mockPushModal).not.toHaveBeenCalled();
      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalled();
    },
  );

  it('retains the guide hold through an asynchronous ready details handoff', async () => {
    mockUpdateInfo.status = EAppUpdateStatus.ready;
    let finishDetails: (opened: boolean) => void = () => {};
    mockOpenDesktopUpdateDetails.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finishDetails = resolve;
        }),
    );
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
    });
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
    expect(mockRelease).not.toHaveBeenCalled();
    await act(async () => finishDetails(false));
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it('requests progress from settings without opening the normal verification route', async () => {
    const started: IAppUpdateInfo = {
      ...mockUpdateInfo,
      status: EAppUpdateStatus.downloadPackage,
    };
    mockDownloadPackage.mockImplementationOnce(
      async ({
        onDownloadStarted,
      }: {
        onDownloadStarted: (data: IAppUpdateInfo) => Promise<void>;
      }) => {
        expect(mockClose).toHaveBeenCalledTimes(1);
        mockGetUpdateInfo.mockResolvedValue(started);
        await onDownloadStarted(started);
      },
    );
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
    });
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      started,
      expect.objectContaining({
        onlyIfHostUnavailable: true,
        waitForOverlayExit: true,
      }),
    );
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockRelease).toHaveBeenCalled();
  });

  it('joins an automatic attempt started while the changelog closes', async () => {
    let finishClose!: () => void;
    let finishTransfer!: () => void;
    let acceptDownload!: () => Promise<void>;
    mockClose.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishClose = resolve;
        }),
    );
    const started: IAppUpdateInfo = {
      ...mockUpdateInfo,
      status: EAppUpdateStatus.downloadPackage,
    };
    const transfer = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishTransfer = resolve;
        }),
    );
    mockDownloadPackage.mockImplementationOnce(
      ({
        onDownloadStarted,
      }: {
        onDownloadStarted: (target: IAppUpdateInfo) => Promise<void>;
      }) => withDownloadMutex(transfer, { onDownloadStarted }),
    );

    openAndRender();
    fireEvent.click(
      screen.getByRole('button', { name: 'Download and verify' }),
    );
    const automatic = withDownloadMutex(async (publishStarted) => {
      await new Promise<void>((resolve) => {
        acceptDownload = async () => {
          mockGetUpdateInfo.mockResolvedValue(started);
          await publishStarted(started);
          resolve();
        };
      });
      await transfer();
    });
    await act(async () => finishClose());
    expect(mockRelease).not.toHaveBeenCalled();

    await act(async () => acceptDownload());
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      started,
      expect.objectContaining({ onlyIfHostUnavailable: true }),
    );
    expect(mockRelease).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishTransfer();
      await automatic;
    });
  });

  it.each([false, true])(
    'releases guides when a joined attempt ends before download acceptance (throws=%s)',
    async (throws) => {
      let finishPreflight!: () => void;
      const automatic = withDownloadMutex(
        () =>
          new Promise<void>((resolve, reject) => {
            finishPreflight = () => {
              if (throws) reject(new Error('preflight failed'));
              else resolve();
            };
          }),
      );
      const result = automatic.catch((error: unknown) => error);
      const duplicate = jest.fn(async () => {});
      mockDownloadPackage.mockImplementationOnce(
        ({
          onDownloadStarted,
        }: {
          onDownloadStarted: (target: IAppUpdateInfo) => Promise<void>;
        }) => withDownloadMutex(duplicate, { onDownloadStarted }),
      );
      openAndRender();
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Download and verify' }),
        );
      });
      expect(mockRelease).not.toHaveBeenCalled();
      await act(async () => {
        finishPreflight();
        await result;
      });
      expect(duplicate).not.toHaveBeenCalled();
      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
    },
  );

  it('desktop + force keeps closing dialog and pushing locked DownloadVerify', async () => {
    mockUpdateInfo.updateStrategy = EUpdateStrategy.force;
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
    });
    // The dialog listener is gone before the download route takes over.
    cleanup();
    await act(async () => jest.advanceTimersByTimeAsync(299));
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(isForceUpdateUiActive()).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(isForceUpdateUiActive()).toBe(false);

    expect(mockRequestTransfer).toHaveBeenCalledWith(
      EAppUpdateStatus.notify,
      expect.any(String),
    );
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.AppUpdateModal, {
      screen: EAppUpdateRoutes.DownloadVerify,
      params: { isForceUpdate: true },
    });
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
  });

  it.each([EUpdateStrategy.force, EUpdateStrategy.manual])(
    'retires an empty desktop dialog and hands off only a live force lock (%s)',
    async (updateStrategy) => {
      mockUpdateInfo.updateStrategy = EUpdateStrategy.force;
      const remote = Promise.withResolvers<IAppUpdateInfo>();
      mockRefresh.mockReturnValueOnce(remote.promise);
      const refresh = openAndRender();
      const props = jest.mocked(Dialog.show).mock.calls[0][0];
      expect(await props.onBeforeClose?.()).toBe(false);
      mockUpdateInfo = {
        ...mockUpdateInfo,
        updateStrategy,
        featuredChangelog: undefined,
      };
      await act(async () => {
        refresh();
        remote.resolve(mockUpdateInfo);
      });
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(mockPushFullModal).toHaveBeenCalledTimes(
        updateStrategy === EUpdateStrategy.force ? 1 : 0,
      );
      if (updateStrategy === EUpdateStrategy.force) {
        expect(mockPushFullModal).toHaveBeenCalledWith(
          EModalRoutes.AppUpdateModal,
          {
            screen: EAppUpdateRoutes.UpdatePreview,
            params: {
              latestVersion: mockUpdateInfo.latestVersion,
              isForceUpdate: true,
              autoClose: true,
            },
          },
        );
        expect(mockPushFullModal.mock.invocationCallOrder[0]).toBeLessThan(
          mockClose.mock.invocationCallOrder[0],
        );
      }
      expect(mockDownloadPackage).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'a replacement force preview polls only after support was contacted (support=%s)',
    async (contacted) => {
      const actual = jest.requireActual<
        typeof import('../hooks/useForceUpdateContactSupport')
      >('../hooks/useForceUpdateContactSupport');
      jest
        .mocked(markPendingContactSupportHandoff)
        .mockImplementationOnce(actual.markPendingContactSupportHandoff);
      mockUpdateInfo.updateStrategy = EUpdateStrategy.force;
      mockRefresh.mockResolvedValueOnce(mockUpdateInfo);
      showFeaturedChangelogDialog({ isPreInstall: true });
      const props = jest.mocked(Dialog.show).mock.calls[0][0];
      const content = () => (
        <>{props.dialogContainer?.({ ref: { current: null } })}</>
      );
      const dialog = render(content());
      await act(async () => {
        if (contacted)
          fireEvent.click(
            screen.getByRole('button', { name: 'Contact support' }),
          );
      });
      expect(mockOpenSupport).toHaveBeenCalledTimes(contacted ? 1 : 0);
      mockUpdateInfo = { ...mockUpdateInfo, featuredChangelog: undefined };
      dialog.rerender(content());
      expect(mockPushFullModal).toHaveBeenCalledTimes(1);
      dialog.unmount();
      mockRefresh.mockClear().mockResolvedValueOnce(mockUpdateInfo);
      const { result } = renderHook(() =>
        useForceUpdateContactSupport({ initialForceUpdate: true }),
      );
      await act(async () => jest.advanceTimersByTimeAsync(0));
      expect(result.current.isForceUpdate).toBe(true);
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      if (contacted)
        mockRefresh.mockResolvedValueOnce({
          ...mockUpdateInfo,
          updateStrategy: EUpdateStrategy.manual,
        });
      await act(async () =>
        jest.advanceTimersByTimeAsync(CONTACT_SUPPORT_RECHECK_INTERVAL_MS),
      );
      expect(mockRefresh).toHaveBeenCalledTimes(contacted ? 2 : 1);
      expect(result.current.isForceUpdate).toBe(!contacted);
      await act(async () =>
        jest.advanceTimersByTimeAsync(CONTACT_SUPPORT_RECHECK_INTERVAL_MS),
      );
      expect(mockRefresh).toHaveBeenCalledTimes(contacted ? 2 : 1);
      jest.mocked(markPendingContactSupportHandoff).mockReset();
    },
  );

  it('unlocks a mounted force dialog after a whitelist refresh and hands off to the capsule', async () => {
    mockUpdateInfo.updateStrategy = EUpdateStrategy.force;
    const remote = Promise.withResolvers<IAppUpdateInfo>();
    mockRefresh.mockReturnValueOnce(remote.promise);
    const refresh = openAndRender();
    const props = jest.mocked(Dialog.show).mock.calls[0][0];
    expect(await props.onBeforeClose?.()).toBe(false);
    expect(mockContainerProps.disableSystemClose).toBe(true);
    mockUpdateInfo = {
      ...mockUpdateInfo,
      updateStrategy: EUpdateStrategy.manual,
    };
    await act(async () => {
      refresh();
      remote.resolve(mockUpdateInfo);
    });
    expect(await props.onBeforeClose?.()).toBe(true);
    expect(mockContainerProps.disableSystemClose).toBe(false);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({ onForceUpdate: expect.any(Function) }),
    );
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it('desktop + jsBundle keeps pushing DownloadVerify', async () => {
    mockFileType = 2;
    mockUpdateInfo.jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/bundle.zip',
    };
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.AppUpdateModal, {
      screen: EAppUpdateRoutes.DownloadVerify,
      params: { isForceUpdate: false },
    });
  });

  it('desktop + storeUrl keeps opening external store', async () => {
    mockUpdateInfo.storeUrl = 'https://apps.apple.com/app/onekey';
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://apps.apple.com/app/onekey',
      false,
    );
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it('mobile + optional appShell keeps pushing DownloadVerify', async () => {
    mockDesktop = false;
    mockNative = true;
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.AppUpdateModal, {
      screen: EAppUpdateRoutes.DownloadVerify,
      params: { isForceUpdate: false },
    });
  });
});

jest.mock('../../Intercom/client', () => ({
  opensSupportInPanel: () => mockDesktop,
  showIntercom: () => mockOpenSupport(),
}));
jest.mock('../../../components/AppUpdate/updateDialogs', () => ({
  openUpdateStore: (...args: unknown[]) => mockOpenUrlExternal(...args),
}));
