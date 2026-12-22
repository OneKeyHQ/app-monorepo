/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IDialogContainerProps } from '@onekeyhq/components';
import { Dialog } from '@onekeyhq/components';
import type {
  IAppUpdateInfo,
  IFeaturedItem,
} from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { markPendingContactSupportHandoff } from '../hooks/useForceUpdateContactSupport';

import { showFeaturedChangelogDialog } from './showFeaturedChangelogDialog';

const mockClose = jest.fn<Promise<void>, []>();
const mockRelease = jest.fn();
const mockPushModal = jest.fn();
const mockOpenSupport = jest.fn(async () => {});
let mockAcceptHandoff: (accepted: boolean) => void = () => {};
const mockWaitForHandoff = jest.fn(
  () =>
    new Promise<boolean>((resolve) => {
      mockAcceptHandoff = resolve;
    }),
);
let mockNative = false;
let mockIsSheet = false;
let mockContainerProps: IDialogContainerProps;
const initialUpdateInfo: Pick<
  IAppUpdateInfo,
  | 'latestVersion'
  | 'updateStrategy'
  | 'featuredChangelog'
  | 'featuredChangelogs'
  | 'storeUrl'
> = {
  latestVersion: '99.0.0',
  updateStrategy: 1,
  storeUrl: 'https://example.com/update',
  featuredChangelog: {
    version: '99.0.0',
    features: [
      {
        title: 'Test update',
        mediaUrl: 'https://example.com/update.png',
        mediaType: 'image',
      },
    ],
  },
};
let mockUpdateInfo = initialUpdateInfo;
const installedFeatured = {
  version: '1.0.0',
  features: [
    {
      title: 'Installed update',
      mediaUrl: 'https://example.com/installed.png',
      mediaType: 'image' as const,
    },
  ],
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
    useDialogSheetLayout: () => ({ isSheet: mockIsSheet, bodyHeight: 0 }),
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
  EAppUpdateStatus: { notify: 'notify' },
  EUpdateStrategy: { force: 1 },
  EUpdateFileType: { appShell: 1 },
  getUpdateFileType: () => 1,
  isAllowedFeaturedHref: () => false,
  getFeaturedChangelogForEntry: jest.requireActual<
    typeof import('@onekeyhq/shared/src/appUpdate/featuredChangelog')
  >('@onekeyhq/shared/src/appUpdate/featuredChangelog')
    .getFeaturedChangelogForEntry,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { appUpdate: { whatsNewClosed: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    version: '1.0.0',
    get isNative() {
      return mockNative;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/notificationsUtils', () => ({
  parseNotificationPayload: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceAppUpdate: { fetchAppUpdateInfo: jest.fn() } },
}));
jest.mock('../../../components/AppUpdate/useDownloadPackage', () => ({
  useDownloadPackage: () => ({ downloadPackage: jest.fn() }),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('../../../routes/config/deeplink', () => ({
  handleDeepLinkUrl: jest.fn(),
}));
jest.mock('../components/FeaturedCarousel', () => ({
  FeaturedCarousel: ({
    features,
    lockHeightToTallest,
  }: {
    features: IFeaturedItem[];
    lockHeightToTallest: boolean;
  }) => (
    <div data-height-locked={String(lockHeightToTallest)}>
      {features[0]?.title}
    </div>
  ),
}));
jest.mock('../components/FeaturedFooter', () => ({
  FeaturedFooter: ({
    ctaText,
    onCtaPress,
    showContactSupport,
    onContactSupportPress,
  }: {
    ctaText: string;
    onCtaPress: () => void;
    showContactSupport?: boolean;
    onContactSupportPress: () => void;
  }) => (
    <>
      <button onClick={onCtaPress}>{ctaText}</button>
      {showContactSupport ? (
        <button onClick={onContactSupportPress}>Contact support</button>
      ) : null}
    </>
  ),
}));
jest.mock('../hooks/useForceUpdateContactSupport', () => ({
  markPendingContactSupportHandoff: jest.fn(),
  waitForContactSupportHandoff: () => mockWaitForHandoff(),
  useForceUpdateContactSupport: () => ({
    updateInfo: mockUpdateInfo,
    isForceUpdate: true,
    handleContactSupport: mockOpenSupport,
  }),
}));

describe.each([false, true])(
  'featured update support with native=%s',
  (native) => {
    beforeEach(() => {
      mockNative = native;
      mockIsSheet = true;
      mockUpdateInfo = initialUpdateInfo;
      jest.clearAllMocks();
      jest.useFakeTimers();
      jest.mocked(Dialog.show).mockReturnValue({
        close: mockClose,
        isExist: () => true,
        getForm: () => undefined,
      });
    });
    afterEach(() => jest.useRealTimers());

    it('keeps the update and support actions when a force refresh clears the cards', async () => {
      showFeaturedChangelogDialog({ isPreInstall: true });
      const props = jest.mocked(Dialog.show).mock.calls[0][0];
      const container = props.dialogContainer?.({ ref: { current: null } });
      const { rerender } = render(<>{container}</>);
      expect(
        screen.getByText('Test update').getAttribute('data-height-locked'),
      ).toBe(String(native));

      mockUpdateInfo = { ...mockUpdateInfo, featuredChangelog: null };
      rerender(<>{props.dialogContainer?.({ ref: { current: null } })}</>);

      expect(screen.queryByText('Test update')).toBeNull();
      expect(await props.onBeforeClose?.()).toBe(false);
      expect(mockContainerProps.disableSystemClose).toBe(true);
      expect(
        screen.getByRole('button', { name: 'Contact support' }),
      ).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: ETranslations.update_update_now }),
      );
      expect(openUrlExternal).toHaveBeenCalledWith(initialUpdateInfo.storeUrl, {
        useSystemBrowser: true,
      });
      expect(mockClose).not.toHaveBeenCalled();
    });

    it('keeps the installed cards when the next check selects a release without cards', () => {
      mockIsSheet = false;
      mockUpdateInfo = {
        latestVersion: '1.0.0',
        updateStrategy: 0,
        featuredChangelogs: { '1.0.0': installedFeatured },
      };
      showFeaturedChangelogDialog({ isPreInstall: false });
      const props = jest.mocked(Dialog.show).mock.calls[0][0];
      const { rerender } = render(
        <>{props.dialogContainer?.({ ref: { current: null } })}</>,
      );
      expect(
        screen.getByText('Installed update').getAttribute('data-height-locked'),
      ).toBe('false');

      mockUpdateInfo = {
        latestVersion: '2.0.0',
        updateStrategy: 0,
        featuredChangelogs: { '1.0.0': installedFeatured, '2.0.0': null },
      };
      rerender(<>{props.dialogContainer?.({ ref: { current: null } })}</>);

      expect(screen.getByText('Installed update')).toBeTruthy();
    });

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
