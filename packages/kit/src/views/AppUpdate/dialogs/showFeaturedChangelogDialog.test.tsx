/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IDialogContainerProps } from '@onekeyhq/components';
import { Dialog } from '@onekeyhq/components';
import { EAppUpdateStatus } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import {
  openStoreUrl,
  openUrlExternal,
} from '@onekeyhq/shared/src/utils/openUrlUtils';

import { BESIDE_PANEL_STYLES } from '../../Intercom/components/supportPanelLayout';
import { isForceUpdateUiActive } from '../hooks/forceUpdateSurfaces';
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
let mockPanel = false;
let mockForceUpdate = true;
let mockContainerProps: IDialogContainerProps;
const mockUpdateInfo: {
  status: EAppUpdateStatus;
  latestVersion: string;
  updateStrategy: number;
  storeUrl?: string;
  downloadUrl?: string;
  featuredChangelog: { features: Array<{ title: string }> };
} = {
  status: EAppUpdateStatus.notify,
  latestVersion: '99.0.0',
  updateStrategy: 1,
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
jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: { hairlineWidth: 1 },
}));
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
  EUpdateStrategy: { force: 1, manual: 2 },
  EUpdateFileType: { appShell: 1 },
  getUpdateFileType: () => 1,
  isAllowedFeaturedHref: () => false,
  isFirstLaunchAfterUpdated: () => false,
  updateIntent: () => 'intent',
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { appUpdate: { whatsNewClosed: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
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
  openStoreUrl: jest.fn(async () => true),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => {
  const { createCommandHost } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions')
  >('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');
  return {
    __esModule: true,
    default: {
      serviceAppUpdate: {
        fetchAppUpdateInfo: jest.fn(),
        getUpdateInfo: jest.fn(async () => mockUpdateInfo),
        runUpdateStep: createCommandHost(),
      },
    },
  };
});
jest.mock('../../../components/AppUpdate/useDownloadPackage', () => ({
  useDownloadPackage: () => ({ requestTransfer: jest.fn() }),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('../../../routes/config/deeplink', () => ({
  handleDeepLinkUrl: jest.fn(),
}));
jest.mock('../../Intercom/client', () => ({
  opensSupportInPanel: () => mockPanel,
}));
jest.mock('../components/FeaturedCarousel', () => ({
  FeaturedCarousel: () => null,
}));
jest.mock('../components/FeaturedFooter', () => ({
  FeaturedFooter: ({
    ctaText,
    onCtaPress,
    onContactSupportPress,
  }: {
    ctaText: string;
    onCtaPress: () => void;
    onContactSupportPress: () => void;
  }) => (
    <>
      <button onClick={onCtaPress}>{ctaText}</button>
      <button onClick={onContactSupportPress}>Contact support</button>
    </>
  ),
}));
jest.mock('../hooks/useForceUpdateContactSupport', () => ({
  markPendingContactSupportHandoff: jest.fn(),
  waitForContactSupportHandoff: () => mockWaitForHandoff(),
  useForceUpdateContactSupport: () => ({
    updateInfo: mockUpdateInfo,
    isForceUpdate: mockForceUpdate,
    handleContactSupport: mockOpenSupport,
  }),
}));

describe.each([false, true])(
  'featured update support with native=%s',
  (native) => {
    beforeEach(() => {
      mockNative = native;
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

it('stays locked and open beside the support panel', async () => {
  jest.clearAllMocks();
  mockNative = false;
  mockPanel = true;
  jest.mocked(Dialog.show).mockReturnValue({
    close: mockClose,
    isExist: () => true,
    getForm: () => undefined,
  });
  showFeaturedChangelogDialog({ isPreInstall: true });
  const props = jest.mocked(Dialog.show).mock.calls[0][0];
  render(<>{props.dialogContainer?.({ ref: { current: null } })}</>);
  fireEvent.click(screen.getByRole('button', { name: 'Contact support' }));
  expect(mockOpenSupport).toHaveBeenCalledTimes(1);
  // The dialog itself keeps the update mandatory: it does not close, so no
  // other page has to take over the lock.
  expect(mockClose).not.toHaveBeenCalled();
  expect(markPendingContactSupportHandoff).not.toHaveBeenCalled();
  expect(mockPushModal).not.toHaveBeenCalled();
  expect(mockContainerProps.disableSystemClose).toBe(true);
  expect(await props.onBeforeClose?.()).toBe(false);
  // The panel makes room for the card, so the update button stays free.
  const { className = '' } = mockContainerProps.floatingPanelProps ?? {};
  expect(BESIDE_PANEL_STYLES).toContain(`.${className} { translate: `);
});

describe('pre-install store CTA policy & HTTPS check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNative = false;
    mockPanel = false;
    mockForceUpdate = true;
    mockUpdateInfo.updateStrategy = 1;
    mockUpdateInfo.storeUrl = undefined;
    jest.mocked(Dialog.show).mockReturnValue({
      close: mockClose,
      isExist: () => true,
      getForm: () => undefined,
    });
  });

  afterEach(() => {
    mockForceUpdate = true;
    mockUpdateInfo.updateStrategy = 1;
    mockUpdateInfo.storeUrl = undefined;
  });

  it.each([true, false])(
    'holds only a mandatory update during the download transition (forced=%s)',
    async (forced) => {
      jest.useFakeTimers();
      mockForceUpdate = forced;
      mockUpdateInfo.updateStrategy = forced ? 1 : 2;
      mockUpdateInfo.downloadUrl = 'https://example.com/download';
      try {
        showFeaturedChangelogDialog({ isPreInstall: true });
        const props = jest.mocked(Dialog.show).mock.calls[0][0];
        render(<>{props.dialogContainer?.({ ref: { current: null } })}</>);
        await act(async () => {
          fireEvent.click(
            screen.getByRole('button', {
              name: ETranslations.update_download_and_verify_text,
            }),
          );
        });
        expect(mockClose).toHaveBeenCalled();
        expect(mockPushModal).not.toHaveBeenCalled();
        expect(isForceUpdateUiActive()).toBe(forced);
        await act(async () => jest.advanceTimersByTimeAsync(300));
        expect(mockPushModal).toHaveBeenCalledWith(
          EModalRoutes.AppUpdateModal,
          {
            screen: EAppUpdateRoutes.DownloadVerify,
            params: { isForceUpdate: forced },
          },
        );
        expect(isForceUpdateUiActive()).toBe(false);
      } finally {
        mockUpdateInfo.downloadUrl = undefined;
        jest.useRealTimers();
      }
    },
  );

  it('routes https:// storeUrl through openUpdateStore (openStoreUrl) and keeps dialog open on force update', async () => {
    mockUpdateInfo.storeUrl = 'https://apps.apple.com/app/onekey/id1609559473';
    showFeaturedChangelogDialog({ isPreInstall: true });
    const props = jest.mocked(Dialog.show).mock.calls[0][0];
    render(<>{props.dialogContainer?.({ ref: { current: null } })}</>);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: ETranslations.update_update_now }),
      );
    });

    expect(openStoreUrl).toHaveBeenCalledWith(
      'https://apps.apple.com/app/onekey/id1609559473',
    );
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('closes the dialog after opening https:// storeUrl on non-force update', async () => {
    mockForceUpdate = false;
    mockUpdateInfo.updateStrategy = 2;
    mockUpdateInfo.storeUrl = 'https://apps.apple.com/app/onekey/id1609559473';
    showFeaturedChangelogDialog({ isPreInstall: true });
    const props = jest.mocked(Dialog.show).mock.calls[0][0];
    render(<>{props.dialogContainer?.({ ref: { current: null } })}</>);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: ETranslations.update_update_now }),
      );
    });

    expect(openStoreUrl).toHaveBeenCalledWith(
      'https://apps.apple.com/app/onekey/id1609559473',
    );
    expect(mockClose).toHaveBeenCalledWith({ flag: 'programmatic' });
  });

  it('rejects non-HTTPS storeUrl and never invokes openStoreUrl or openUrlExternal', async () => {
    mockForceUpdate = false;
    mockUpdateInfo.updateStrategy = 2;
    mockUpdateInfo.storeUrl = 'http://insecure.example.com/store';
    showFeaturedChangelogDialog({ isPreInstall: true });
    const props = jest.mocked(Dialog.show).mock.calls[0][0];
    render(<>{props.dialogContainer?.({ ref: { current: null } })}</>);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: ETranslations.update_download_and_verify_text,
        }),
      );
    });

    expect(openStoreUrl).not.toHaveBeenCalled();
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledWith({ flag: 'programmatic' });
  });
});
