/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { UpdatePreviewActionButton } from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

const mockPush = jest.fn();
const mockPushFullModal = jest.fn();
const mockAutoDownload = jest.fn(async () => true);
const mockGetUpdateInfo = jest.fn<Promise<IAppUpdateInfo>, []>();
const mockRelease = jest.fn();
const mockCloseDesktopUpdateDetails = jest.fn(async () => {});
const mockLocked = jest.fn(async () => false);
const mockProtected = jest.fn(() => false);

const mockPopStack = jest.fn();
const mockDownloadPackage = jest.fn();
const mockDownloadASC = jest.fn(async () => {});
const mockRequestTransfer = jest.fn();
const mockOpenUrlExternal = jest.fn<void, unknown[]>();
const mockOpenDesktopUpdateDetails = jest
  .fn<Promise<boolean>, unknown[]>()
  .mockResolvedValue(true);

let mockDesktop = true;
let mockFileType = EUpdateFileType.appShell;
let mockUpdateData: IAppUpdateInfo = {
  latestVersion: '6.9.0',
  updateAt: 0,
  status: EAppUpdateStatus.notify,
  updateStrategy: EUpdateStrategy.manual,
  downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Page: any = ({ children }: { children: ReactNode }) => <>{children}</>;
  Page.Footer = ({ children }: { children: ReactNode }) => <>{children}</>;
  Page.FooterActions = ({
    onConfirm,
    onConfirmText,
  }: {
    onConfirm?: () => void;
    onConfirmText?: string;
  }) => <button onClick={onConfirm}>{onConfirmText}</button>;
  return {
    acquireDeferredGuideBlocker: () => mockRelease,
    Page,
    YStack: ({ children }: { children: ReactNode }) => <>{children}</>,
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDesktop() {
      return mockDesktop;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/appUpdate', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appUpdate')
  >('@onekeyhq/shared/src/appUpdate');
  return {
    ...actual,
    getUpdateFileType: () => mockFileType,
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    update: { app: { log: jest.fn() } },
    app: { appUpdate: { changelogUpdateClicked: jest.fn() } },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => mockOpenUrlExternal(...args),
}));

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEnableAutoDownloadAppUpdate: () => mockAutoDownload(),
    },
    serviceAppUpdate: { getUpdateInfo: () => mockGetUpdateInfo() },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockPush,
    pushFullModal: mockPushFullModal,
    popStack: mockPopStack,
  }),
}));

jest.mock('@onekeyhq/kit/src/components/AppUpdate', () => {
  const strategy = jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AppUpdate/updateStrategy')
  >('@onekeyhq/kit/src/components/AppUpdate/updateStrategy');
  return {
    ...strategy,
    useAppUpdateInfo: () => ({ data: mockUpdateData }),
    useDownloadPackage: () => ({
      requestTransfer: mockRequestTransfer,
      downloadPackage: mockDownloadPackage,
      downloadASC: mockDownloadASC,
    }),
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/AppUpdate/openDesktopUpdateDetails',
  () => ({
    isDesktopUpdatePreviewBlocked: async () =>
      (await mockLocked()) || mockProtected(),
    closeDesktopUpdateDetails: () => mockCloseDesktopUpdateDetails(),
    openDesktopUpdateDetails: (...args: unknown[]) =>
      mockOpenDesktopUpdateDetails(...args),
  }),
);

beforeEach(() => {
  jest.clearAllMocks();
  mockLocked.mockResolvedValue(false);
  mockProtected.mockReturnValue(false);
  mockDownloadPackage.mockReset();
  mockGetUpdateInfo.mockReset();
  mockDesktop = true;
  mockFileType = EUpdateFileType.appShell;
  mockUpdateData = {
    latestVersion: '6.9.0',
    updateAt: 0,
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
  };
  mockGetUpdateInfo.mockImplementation(async () => mockUpdateData);
});

describe('UpdatePreviewActionButton desktop capsule consolidation (change #2)', () => {
  it('desktop + capsule-managed + notify starts download and pops modal stack without pushing DownloadVerify', async () => {
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({ onForceUpdate: expect.any(Function) }),
    );
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + downloadASCFailed requests a manual receipt retry and pops stack', async () => {
    mockUpdateData.status = EAppUpdateStatus.downloadASCFailed;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(mockDownloadASC).not.toHaveBeenCalled();
    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedStatus: EAppUpdateStatus.downloadASCFailed,
        userInitiated: true,
        intent: expect.any(String),
      }),
    );
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + failed calls userInitiated downloadPackage and pops stack', async () => {
    mockUpdateData.status = EAppUpdateStatus.failed;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(mockDownloadPackage).toHaveBeenCalledWith(
      expect.objectContaining({ userInitiated: true }),
    );
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + ready pops stack and opens desktop details', async () => {
    const { rerender } = render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    mockUpdateData = { ...mockUpdateData, status: EAppUpdateStatus.ready };
    rerender(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      mockUpdateData,
      expect.objectContaining({ waitForOverlayExit: true }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([EAppUpdateStatus.notify, EAppUpdateStatus.failed])(
    'hands off %s to a locked preview when preflight publishes a force update',
    async (status) => {
      mockUpdateData.status = status;
      const forceTarget = {
        ...mockUpdateData,
        latestVersion: '7.0.0',
        updateStrategy: EUpdateStrategy.force,
      };
      mockDownloadPackage.mockImplementationOnce(
        async ({
          onForceUpdate,
        }: {
          onForceUpdate: (version: string) => Promise<void>;
        }) => {
          expect(mockPopStack).toHaveBeenCalledTimes(1);
          mockGetUpdateInfo.mockResolvedValue(forceTarget);
          await onForceUpdate('7.0.0');
        },
      );
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => {
        const cta = screen.getByRole('button');
        fireEvent.click(cta);
        fireEvent.click(cta);
      });
      expect(mockDownloadPackage).toHaveBeenCalledTimes(1);
      expect(mockDownloadPackage).toHaveBeenCalledWith(
        expect.objectContaining({
          userInitiated: true,
        }),
      );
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
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
    },
  );

  it.each(['force', 'replacement', 'unlocked'])(
    'rechecks the same-version force retry before pushing the preview (%s)',
    async (outcome) => {
      mockUpdateData.status = EAppUpdateStatus.failed;
      const force = {
        ...mockUpdateData,
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.force,
      };
      mockDownloadPackage.mockImplementationOnce(
        async ({
          onDownloadStarted,
        }: {
          onDownloadStarted: (data: IAppUpdateInfo) => Promise<void>;
        }) => {
          mockGetUpdateInfo.mockResolvedValueOnce(force).mockResolvedValueOnce({
            ...force,
            latestVersion:
              outcome === 'replacement' ? '7.0.0' : force.latestVersion,
            updateStrategy:
              outcome === 'unlocked'
                ? EUpdateStrategy.manual
                : EUpdateStrategy.force,
          });
          await onDownloadStarted(force);
        },
      );
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockCloseDesktopUpdateDetails).toHaveBeenCalledTimes(1);
      expect(mockPushFullModal).toHaveBeenCalledTimes(
        outcome === 'force' ? 1 : 0,
      );
      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(2);
    },
  );

  it.each([true, false])(
    'rechecks auto-download for a silent replacement (enabled=%s)',
    async (enabled) => {
      mockUpdateData.updateStrategy = EUpdateStrategy.silent;
      mockAutoDownload.mockResolvedValueOnce(enabled);
      mockDownloadPackage.mockImplementationOnce(async () => {
        mockGetUpdateInfo.mockResolvedValue({
          ...mockUpdateData,
          latestVersion: '7.0.0',
        });
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockAutoDownload).toHaveBeenCalledTimes(1);
      expect(mockDownloadPackage).toHaveBeenCalledTimes(1);
      expect(mockPushFullModal).toHaveBeenCalledTimes(enabled ? 0 : 1);
      if (!enabled)
        expect(mockPushFullModal).toHaveBeenCalledWith(
          EModalRoutes.AppUpdateModal,
          expect.objectContaining({
            screen: EAppUpdateRoutes.UpdatePreview,
            params: { latestVersion: '7.0.0', autoClose: true },
          }),
        );
    },
  );

  it.each(['new release', 'mandatory store', 'withdrawn', 'unchanged'])(
    'reconciles preflight without a transfer (%s)',
    async (outcome) => {
      const forceStore = outcome === 'mandatory store';
      if (forceStore)
        mockUpdateData.status = EAppUpdateStatus.downloadPackageFailed;
      const replacement = {
        ...mockUpdateData,
        latestVersion:
          outcome === 'new release' ? '7.0.0' : mockUpdateData.latestVersion,
        updateStrategy: forceStore
          ? EUpdateStrategy.force
          : EUpdateStrategy.manual,
        storeUrl: forceStore ? 'https://store.example.com' : undefined,
        status:
          outcome === 'withdrawn'
            ? EAppUpdateStatus.done
            : mockUpdateData.status,
      };
      mockDownloadPackage.mockImplementationOnce(async () => {
        mockGetUpdateInfo.mockResolvedValue(replacement);
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockDownloadPackage).toHaveBeenCalledTimes(1);
      expect(mockDownloadPackage).toHaveBeenCalledWith(
        expect.objectContaining({ userInitiated: true }),
      );
      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      if (forceStore || outcome === 'new release') {
        expect(mockPushFullModal).toHaveBeenCalledTimes(1);
        expect(mockPushFullModal).toHaveBeenCalledWith(
          EModalRoutes.AppUpdateModal,
          {
            screen: EAppUpdateRoutes.UpdatePreview,
            params: {
              latestVersion: replacement.latestVersion,
              ...(forceStore && { isForceUpdate: true }),
              autoClose: true,
            },
          },
        );
      } else {
        expect(mockPushFullModal).not.toHaveBeenCalled();
      }
    },
  );

  test.each([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.ready,
  ])(
    'shows same-release progress after dismissal without a new transfer %s',
    async (status) => {
      const next = {
        ...mockUpdateData,
        status,
        currentUpdateAttemptId: 'another',
      };
      mockPopStack.mockImplementationOnce(() => {
        mockGetUpdateInfo.mockResolvedValue(next);
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockDownloadPackage).not.toHaveBeenCalled();
      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
    },
  );
  test.each([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.ready,
  ])(
    'shows same-release progress after declined transfer %s',
    async (status) => {
      const next = {
        ...mockUpdateData,
        status,
        currentUpdateAttemptId: 'another',
      };
      mockDownloadPackage.mockImplementationOnce(async () => {
        mockGetUpdateInfo.mockResolvedValue(next);
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['artifact', 'attempt', 'signed url'])(
    'pins consent while closing the preview (%s)',
    async (change) => {
      mockUpdateData.sha256 = 'a'.repeat(64);
      const next = {
        ...mockUpdateData,
        sha256: change === 'artifact' ? 'b'.repeat(64) : mockUpdateData.sha256,
        currentUpdateAttemptId: change === 'attempt' ? 'new' : undefined,
        downloadUrl: 'https://cdn.onekey.so/installer.dmg?renewed',
      };
      mockPopStack.mockImplementationOnce(() => {
        mockGetUpdateInfo.mockResolvedValue(next);
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockDownloadPackage).toHaveBeenCalledTimes(
        change === 'signed url' ? 1 : 0,
      );
      expect(mockPushFullModal).toHaveBeenCalledTimes(
        change === 'artifact' ? 1 : 0,
      );
    },
  );

  it.each(['lock', 'overlay', 'withdrawal'])(
    'does not interrupt a protected flow or show a stale replacement (%s)',
    async (change) => {
      mockDownloadPackage.mockImplementationOnce(async () => {
        const next = { ...mockUpdateData, latestVersion: '7.0.0' };
        mockGetUpdateInfo
          .mockResolvedValueOnce(next)
          .mockResolvedValue(
            change === 'withdrawal'
              ? { ...next, status: EAppUpdateStatus.done }
              : next,
          );
        mockLocked.mockResolvedValue(change === 'lock');
        mockProtected.mockReturnValue(change === 'overlay');
      });
      render(
        <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
      );
      await act(async () => fireEvent.click(screen.getByRole('button')));
      expect(mockDownloadPackage).toHaveBeenCalledTimes(1);
      expect(mockPushFullModal).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
    },
  );

  it('opens progress when an automatic download starts during preview dismissal', async () => {
    const started = {
      ...mockUpdateData,
      status: EAppUpdateStatus.downloadPackage,
    };
    mockPopStack.mockImplementationOnce(() => {
      mockGetUpdateInfo.mockResolvedValue(started);
    });
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => fireEvent.click(screen.getByRole('button')));
    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      started,
      expect.objectContaining({ onlyIfHostUnavailable: true }),
    );
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it('requests progress from settings after the accepted download begins', async () => {
    const started = {
      ...mockUpdateData,
      status: EAppUpdateStatus.downloadPackage,
    };
    mockDownloadPackage.mockImplementationOnce(
      async ({
        onDownloadStarted,
      }: {
        onDownloadStarted: (data: IAppUpdateInfo) => Promise<void>;
      }) => {
        expect(mockPopStack).toHaveBeenCalledTimes(1);
        mockGetUpdateInfo.mockResolvedValue(started);
        await onDownloadStarted(started);
      },
    );
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      started,
      expect.objectContaining({
        onlyIfHostUnavailable: true,
        waitForOverlayExit: true,
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + force keeps pushing locked DownloadVerify and does not pop stack', () => {
    mockUpdateData.updateStrategy = EUpdateStrategy.force;
    render(<UpdatePreviewActionButton autoClose={false} isForceUpdate />);
    fireEvent.click(screen.getByRole('button'));

    expect(mockRequestTransfer).toHaveBeenCalledWith(
      EAppUpdateStatus.notify,
      expect.any(String),
    );
    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(EAppUpdateRoutes.DownloadVerify, {
      isForceUpdate: true,
    });
  });

  it('desktop + jsBundle keeps pushing DownloadVerify', () => {
    mockFileType = EUpdateFileType.jsBundle;
    mockUpdateData.jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/bundle.zip',
    };
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(EAppUpdateRoutes.DownloadVerify, {
      isForceUpdate: false,
    });
  });

  it('desktop + storeUrl keeps opening external store', () => {
    mockUpdateData.storeUrl = 'https://apps.apple.com/app/onekey';
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://apps.apple.com/app/onekey',
      false,
    );
    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('mobile + optional appShell keeps pushing DownloadVerify', () => {
    mockDesktop = false;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockPopStack).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(EAppUpdateRoutes.DownloadVerify, {
      isForceUpdate: false,
    });
  });
});

jest.mock('@onekeyhq/kit/src/components/AppUpdate/updateDialogs', () => ({
  openUpdateStore: (...args: unknown[]) => mockOpenUrlExternal(...args),
}));
