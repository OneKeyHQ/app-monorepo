/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { UpdateReminder } from '.';

import { render, screen } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';

import { MoreActionButton, UpdateReminders } from '../MoreActionButton';

let mockFirmware = false;
let mockMissing = false;
let mockDesktop = true;
let mockFileType = EUpdateFileType.appShell;
let mockIsNeedUpdate = true;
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

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

jest.mock('@onekeyhq/components', () => ({
  Button: ({ children }: { children?: ReactNode }) => (
    <button>{children}</button>
  ),
  Icon: () => null,
  useIsDesktopModeUIInTabPages: () => true,
  useIsWebHorizontalLayout: () => false,
  useMedia: () => ({}),
  Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
    <>{renderTrigger}</>
  ),
  Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
    <>{renderTrigger}</>
  ),
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Stack: ({ children, bg }: { children?: ReactNode; bg?: string }) => (
    <div data-testid={bg === '$bgAccent' ? 'upgrade-dot' : undefined}>
      {children}
    </div>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children?: ReactNode }) => (
    <div data-testid="update-reminder-bar">{children}</div>
  ),
  usePopoverContext: () => ({ closePopover: jest.fn() }),
  useTooltipContext: () => ({ closeTooltip: jest.fn() }),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isWeb: false,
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

jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => ({
  useDownloadProgress: () => 50,
}));

jest.mock('../AppUpdate', () => {
  const strategy = jest.requireActual<
    typeof import('../AppUpdate/updateStrategy')
  >('../AppUpdate/updateStrategy');
  return {
    ...strategy,
    useAppUpdateInfo: () => ({
      isNeedUpdate: mockIsNeedUpdate,
      data: mockUpdateData,
      onUpdateActionDirect: jest.fn(),
    }),
  };
});

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useIntercomUnreadCount', () => ({
  useIntercomUnreadCount: () => 0,
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms',
  () => ({
    useActiveAccount: () => ({
      activeAccount: {
        wallet: { id: 'test' },
        device: { connectId: 'device' },
      },
    }),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useHardwareWalletXfpStatusAtom: () => [{ test: { xfpMissing: mockMissing } }],
  useNotificationsAtom: () => [{ firstTimeGuideOpened: true, badge: false }],
}));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { generateWalletsMissingMetaSilently: async () => {} },
  },
}));
jest.mock('../AccountSelector/AccountSelectorProvider', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock(
  '../../views/Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({
    HomeTokenListProviderMirror: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
  }),
);
jest.mock(
  '../../views/FirmwareUpdate/hooks/useFirmwareUpdateDetectStatus',
  () => ({
    useFirmwareUpdateDetectStatus: () => ({ hasUpgrade: mockFirmware }),
  }),
);
jest.mock(
  '../../views/FirmwareUpdate/components/HomeFirmwareUpdateDetect',
  () => ({ HomeFirmwareUpdateDetect: () => null }),
);
jest.mock(
  '../../views/FirmwareUpdate/components/HomeFirmwareUpdateReminder',
  () => ({
    HomeFirmwareUpdateReminder: () =>
      mockFirmware ? <span>firmware</span> : null,
  }),
);
jest.mock(
  '../../views/Home/components/WalletXfpStatusReminder/WalletXfpStatusReminder',
  () => ({
    WalletXfpStatusReminder: () => (mockMissing ? <span>xfp</span> : null),
  }),
);
jest.mock('../OneKeyAuth/useOneKeyAuth', () => ({}));
jest.mock('../SupportUnreadDot', () => ({}));
jest.mock('../../hooks/useShowAddressBook', () => ({}));
jest.mock('../../states/jotai/contexts/tokenList/cells', () => ({}));
jest.mock('../../views/Intercom/client', () => ({}));
jest.mock('../../hooks/useOnLock', () => ({}));
jest.mock('../../hooks/usePromiseResult', () => ({}));
jest.mock('../../hooks/useReferFriends', () => ({}));
jest.mock('../../hooks/useThemeVariant', () => ({}));
jest.mock(
  '../../states/jotai/contexts/deviceDetails/deviceStateManagement',
  () => ({}),
);
jest.mock('../../views/BulkSend/access', () => ({}));
jest.mock('../../views/BulkSend/hooks/useBulkSendModeDialog', () => ({}));
jest.mock('../../views/BulkSend/hooks/useNavigateToBulkSend', () => ({}));
jest.mock(
  '../../views/DeviceManagement/hooks/useDeviceManagerNavigation',
  () => ({}),
);
jest.mock('../../views/Prime/hooks/usePrimeAvailable', () => ({}));
jest.mock('../../views/Prime/hooks/usePrimeFeatureAccess', () => ({}));
jest.mock('../../views/Prime/hooks/usePrimeToolNavigation', () => ({}));
jest.mock('../../views/ScanQrCode/hooks/useScanQrCodeLazy', () => ({}));
jest.mock('../../views/Setting/pages/Tab/settingsAnalytics', () => ({}));
jest.mock('../MultipleClickStack', () => ({}));
jest.mock('../OneKeyIdAvatar', () => ({}));
jest.mock('../ReviewControl', () => ({}));
jest.mock('../WalletAvatar', () => ({}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({}));
beforeEach(() => {
  mockFirmware = false;
  mockMissing = false;
  mockDesktop = true;
  mockFileType = EUpdateFileType.appShell;
  mockIsNeedUpdate = true;
  mockUpdateData = {
    latestVersion: '6.9.0',
    updateAt: 0,
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
  };
});

describe('UpdateReminder desktop capsule deduplication (change #5)', () => {
  it('hides reminder bar for desktop capsule-managed manual appShell update', () => {
    const { container } = render(<UpdateReminder />);
    expect(container.firstChild).toBeNull();
  });

  it('hides reminder bar for desktop capsule-managed silent ready appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.silent,
    };
    const { container } = render(<UpdateReminder />);
    expect(container.firstChild).toBeNull();
  });

  it('renders reminder bar for desktop store appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      storeUrl: 'https://apps.apple.com/app/onekey',
    };
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });

  it('renders reminder bar for desktop manualInstall appShell update', () => {
    mockUpdateData = {
      ...mockUpdateData,
      status: EAppUpdateStatus.manualInstall,
    };
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });

  it('renders reminder bar for mobile optional appShell update', () => {
    mockDesktop = false;
    const { getByRole } = render(<UpdateReminder />);
    expect(getByRole('button')).toBeTruthy();
  });
});

test.each(['silent', 'store', 'manualInstall', 'mobile'])(
  'More button and reminder use the same app-update visibility for %s',
  (kind) => {
    if (kind === 'silent')
      mockUpdateData = {
        ...mockUpdateData,
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.silent,
      };
    if (kind === 'mobile') mockDesktop = false;
    if (kind === 'store')
      mockUpdateData = {
        ...mockUpdateData,
        storeUrl: 'https://apps.apple.com/test',
      };
    if (kind === 'manualInstall')
      mockUpdateData = {
        ...mockUpdateData,
        status: EAppUpdateStatus.manualInstall,
      };
    render(
      <>
        <MoreActionButton />
        <UpdateReminders />
      </>,
    );
    expect(Boolean(screen.queryByTestId('upgrade-dot'))).toBe(
      kind !== 'silent',
    );
    expect(screen.queryAllByTestId('update-reminder-bar').length > 0).toBe(
      kind !== 'silent',
    );
  },
);

test.each(['firmware', 'xfp'])(
  'the desktop More button and reminders follow %s independently of an active capsule',
  async (kind) => {
    const panel = () => (
      <>
        <MoreActionButton />
        <UpdateReminders />
      </>
    );
    const { rerender } = render(panel());
    expect(screen.queryByTestId('upgrade-dot')).toBeNull();
    mockFirmware = kind === 'firmware';
    mockMissing = kind === 'xfp';
    rerender(panel());
    expect(await screen.findByText(kind)).toBeTruthy();
    expect(screen.queryByTestId('upgrade-dot')).toBeTruthy();
    expect(screen.queryByTestId('update-reminder-bar')).toBeNull();
    mockFirmware = false;
    mockMissing = false;
    rerender(panel());
    expect(screen.queryByTestId('upgrade-dot')).toBeNull();
    expect(screen.queryByText(kind)).toBeNull();
  },
);
