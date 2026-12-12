/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { UpdatePreviewActionButton } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EAppUpdateRoutes } from '@onekeyhq/shared/src/routes/appUpdate';

const mockPush = jest.fn();
const mockPopStack = jest.fn();
const mockDownloadPackage = jest.fn();
const mockDownloadASC = jest.fn();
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
    app: { appUpdate: { changelogUpdateClicked: jest.fn() } },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => mockOpenUrlExternal(...args),
}));

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockPush,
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
      downloadPackage: mockDownloadPackage,
      downloadASC: mockDownloadASC,
    }),
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/AppUpdate/openDesktopUpdateDetails',
  () => ({
    openDesktopUpdateDetails: (...args: unknown[]) =>
      mockOpenDesktopUpdateDetails(...args),
  }),
);

beforeEach(() => {
  jest.clearAllMocks();
  mockDesktop = true;
  mockFileType = EUpdateFileType.appShell;
  mockUpdateData = {
    latestVersion: '6.9.0',
    updateAt: 0,
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
  };
});

describe('UpdatePreviewActionButton desktop capsule consolidation (change #2)', () => {
  it('desktop + capsule-managed + notify starts download and pops modal stack without pushing DownloadVerify', () => {
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockDownloadPackage).toHaveBeenCalledWith();
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + downloadASCFailed calls downloadASC and pops stack', () => {
    mockUpdateData.status = EAppUpdateStatus.downloadASCFailed;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockDownloadASC).toHaveBeenCalledTimes(1);
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + failed calls userInitiated downloadPackage and pops stack', () => {
    mockUpdateData.status = EAppUpdateStatus.failed;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockDownloadPackage).toHaveBeenCalledWith({ userInitiated: true });
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + capsule-managed + ready pops stack and opens desktop details', () => {
    mockUpdateData.status = EAppUpdateStatus.ready;
    render(
      <UpdatePreviewActionButton autoClose={false} isForceUpdate={false} />,
    );
    fireEvent.click(screen.getByRole('button'));

    expect(mockDownloadPackage).not.toHaveBeenCalled();
    expect(mockPopStack).toHaveBeenCalledTimes(1);
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
      mockUpdateData,
      expect.objectContaining({ waitForOverlayExit: true }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('desktop + force keeps pushing locked DownloadVerify and does not pop stack', () => {
    mockUpdateData.updateStrategy = EUpdateStrategy.force;
    render(<UpdatePreviewActionButton autoClose={false} isForceUpdate />);
    fireEvent.click(screen.getByRole('button'));

    expect(mockDownloadPackage).toHaveBeenCalledWith();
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
      { useSystemBrowser: true },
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
