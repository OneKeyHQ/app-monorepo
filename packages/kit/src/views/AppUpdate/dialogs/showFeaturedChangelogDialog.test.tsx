/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IDialogContainerProps } from '@onekeyhq/components';
import { Dialog } from '@onekeyhq/components';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import { markPendingContactSupportHandoff } from '../hooks/useForceUpdateContactSupport';

import { showFeaturedChangelogDialog } from './showFeaturedChangelogDialog';

const mockClose = jest.fn<Promise<void>, []>();
const mockRelease = jest.fn();
const mockPushModal = jest.fn();
const mockPushFullModal = jest.fn();
const mockGetUpdateInfo = jest.fn<Promise<IAppUpdateInfo>, []>();
const mockOpenSupport = jest.fn(async () => {});
const mockDownloadPackage = jest.fn();
const mockDownloadASC = jest.fn(async () => {});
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
let mockLiveLocked = true;
let mockFileType = 1;
let mockContainerProps: IDialogContainerProps;
let mockUpdateInfo: {
  latestVersion: string;
  jsBundleVersion?: string;
  status?: string;
  updateStrategy: number;
  downloadUrl?: string;
  storeUrl?: string;
  jsBundle?: { downloadUrl?: string };
  featuredChangelog: { features: Array<{ title: string }> };
} = {
  latestVersion: '99.0.0',
  status: 'notify',
  updateStrategy: 1,
  downloadUrl: 'https://cdn.onekey.so/OneKey-99.0.0.dmg',
  featuredChangelog: { features: [{ title: 'Test update' }] },
};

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
      fetchAppUpdateInfo: jest.fn(),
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
jest.mock('../hooks/useForceUpdateContactSupport', () => ({
  markPendingContactSupportHandoff: jest.fn(),
  waitForContactSupportHandoff: () => mockWaitForHandoff(),
  useForceUpdateContactSupport: () => ({
    updateInfo: mockUpdateInfo,
    isForceUpdate: mockLiveLocked,
    handleContactSupport: mockOpenSupport,
  }),
}));

describe.each([false, true])(
  'featured update support with native=%s',
  (native) => {
    beforeEach(() => {
      mockNative = native;
      mockDesktop = false;
      mockLiveLocked = true;
      mockFileType = 1;
      mockUpdateInfo = {
        latestVersion: '99.0.0',
        status: 'notify',
        updateStrategy: 1,
        downloadUrl: 'https://cdn.onekey.so/OneKey-99.0.0.dmg',
        featuredChangelog: { features: [{ title: 'Test update' }] },
      };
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
    mockLiveLocked = false;
    mockFileType = 1;
    mockUpdateInfo = {
      latestVersion: '6.9.0',
      status: 'notify',
      updateStrategy: 2,
      downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
      featuredChangelog: { features: [{ title: 'Desktop update' }] },
    };
    jest.clearAllMocks();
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
    render(<>{container}</>);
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

  it('desktop + capsule-managed + downloadASCFailed calls downloadASC and closes without DownloadVerify', async () => {
    mockUpdateInfo.status = 'downloadASCFailed';
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadASC).toHaveBeenCalledTimes(1);
    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it.each(['downloadPackageFailed', 'failed'])(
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
    mockUpdateInfo.status = 'ready';
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      mockUpdateInfo,
      expect.objectContaining({ waitForOverlayExit: true }),
    );
    expect(mockPushModal).not.toHaveBeenCalled();
  });

  it.each(['notify', 'downloadPackageFailed'])(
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
      mockGetUpdateInfo.mockResolvedValueOnce({
        latestVersion: '7.0.0',
        updateAt: 0,
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.force,
      });
      mockDownloadPackage.mockImplementationOnce(
        async ({
          onForceUpdate,
        }: {
          onForceUpdate: (version: string) => Promise<void>;
        }) => {
          await onForceUpdate('7.0.0');
        },
      );
      openAndRender();
      const cta = screen.getByRole('button', { name: 'Download and verify' });
      fireEvent.click(cta);
      fireEvent.click(cta);
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(mockRelease).not.toHaveBeenCalled();
      expect(mockDownloadPackage).not.toHaveBeenCalled();
      expect(mockPushFullModal).not.toHaveBeenCalled();

      await act(async () => finishClose());
      expect(mockDownloadPackage).toHaveBeenCalledTimes(1);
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
    mockUpdateInfo.status = 'ready';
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
    const started = { ...mockUpdateInfo, status: 'downloadPackage' };
    mockDownloadPackage.mockImplementationOnce(
      async ({
        onDownloadStarted,
      }: {
        onDownloadStarted: (data: typeof started) => Promise<void>;
      }) => {
        expect(mockClose).toHaveBeenCalledTimes(1);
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

  it('desktop + force keeps closing dialog and pushing locked DownloadVerify', async () => {
    mockLiveLocked = true;
    mockUpdateInfo.updateStrategy = 1;
    openAndRender();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Download and verify' }),
      );
      await jest.advanceTimersByTimeAsync(500);
    });

    expect(mockDownloadPackage).toHaveBeenCalledWith();
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.AppUpdateModal, {
      screen: EAppUpdateRoutes.DownloadVerify,
      params: { isForceUpdate: true },
    });
    expect(mockRelease).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
  });

  it('desktop + force dynamically downgraded by whitelist uses capsule flow once unlocked', async () => {
    mockLiveLocked = false;
    mockUpdateInfo.updateStrategy = 2;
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
      { useSystemBrowser: true },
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
