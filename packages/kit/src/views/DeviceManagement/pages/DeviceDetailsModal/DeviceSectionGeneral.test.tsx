/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { DeviceManagementTestIDs } from '../../testIDs';

import DeviceSectionGeneral, {
  useDeviceGeneralOptions,
} from './DeviceSectionGeneral';

const mockPushModal = jest.fn<void, [EModalRoutes, unknown]>();
const mockGetDeviceThemeConfig = jest.fn<
  Promise<{ supported: boolean }>,
  [{ dbDeviceId: string }]
>();
const mockGetWalletWithDevice = jest.fn<
  Promise<{ device: IDBDevice | undefined; wallet: { id: string } }>,
  []
>();
const mockUseCurrentDeviceTheme = jest.fn<
  { id: string; label: string; activeThemeGuid: string | null },
  []
>(() => ({
  id: 'default',
  label: 'Default',
  activeThemeGuid: null,
}));

let mockDeviceType: EDeviceType | undefined = EDeviceType.Pro2;
let mockDevice: IDBDevice | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Select: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', null, children),
    XStack: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', null, children),
    useDeferredPromise: () => ({
      promise: Promise.resolve(null),
      resolve: jest.fn(),
      reset: jest.fn(),
    }),
    useNetInfo: () => ({ isRawInternetReachable: true }),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
  };
});

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const ListItem = Object.assign(
    ({
      title,
      onPress,
      testID,
      children,
    }: {
      title?: string;
      onPress?: () => void;
      testID?: string;
      children?: ReactNode;
    }) =>
      React.createElement(
        'button',
        { type: 'button', 'data-testid': testID, onClick: onPress },
        title,
        children,
      ),
    {
      Text: ({ primary }: { primary?: string }) =>
        React.createElement('span', null, primary),
      StatefulItem: () => null,
    },
  );
  return { ListItem };
});

jest.mock('../ListItemGroup', () => ({
  ListItemGroup: ({ children }: { children?: ReactNode }) => children,
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: (...args: [EModalRoutes, unknown]) => mockPushModal(...args),
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      getDeviceThemeConfig: (params: { dbDeviceId: string }) =>
        mockGetDeviceThemeConfig(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/deviceDetails', () => ({
  resolveDeviceWithCurrentType: (device: IDBDevice, currentType: EDeviceType) =>
    ({ ...device, deviceType: currentType }) as IDBDevice,
  useDeviceAtom: () => [mockDevice],
  useDeviceAutoLockDelayMsAtom: () => [undefined],
  useDeviceAutoShutDownDelayMsAtom: () => [undefined],
  useDeviceBrightnessAtom: () => [50],
  useDeviceHapticFeedbackAtom: () => [false],
  useDeviceLanguageAtom: () => ['en_US'],
  useDeviceMetaStaticAtom: () => [
    {
      firmwareVersion: '1.0.0',
      addWallpaperTitleId: 'wallpaper',
    },
  ],
  useDeviceTypeAtom: () => [mockDeviceType],
  useDeviceDetailsActions: () => ({
    getWalletWithDevice: () => mockGetWalletWithDevice(),
    getSupportedLanguage: async () => [],
    getSupportedAutoLockDelayMs: async () => [],
    getSupportedAutoShutDownDelayMs: async () => [],
    updateBrightness: async () => undefined,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/hardwareThemeDemo',
  () => ({
    useCurrentDeviceTheme: () => mockUseCurrentDeviceTheme(),
  }),
);

jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  ESupportSettings: {
    Language: 'Language',
    AutoLock: 'AutoLock',
    AutoShutDown: 'AutoShutDown',
    HapticFeedback: 'HapticFeedback',
    Brightness: 'Brightness',
  },
  default: {
    supportSettings: () => false,
    getLanguageConfig: async () => [],
    getAutoLockOptions: async () => [],
    getAutoShutDownOptions: async () => [],
  },
}));

jest.mock('./DeviceBrightnessSlider', () => ({
  DeviceBrightnessSlider: () => null,
}));

jest.mock('./RowSwitch', () => ({
  RowSwitch: () => null,
}));

function buildDbDevice(
  deviceType: EDeviceType,
  vendor = EHardwareVendor.onekey,
  connectProtocol: 'V1' | 'V2' = 'V2',
) {
  return {
    id: `db-${deviceType}`,
    uuid: `uuid-${deviceType}`,
    deviceId: `dev-${deviceType}`,
    connectId: `conn-${deviceType}`,
    connectProtocol,
    deviceType,
    vendor,
    name: `OneKey ${deviceType}`,
    features: '{}',
    settingsRaw: '{}',
    createdAt: 0,
    updatedAt: 0,
  } as IDBDevice;
}

function buildOptions(supportsTheme: boolean) {
  return {
    builtFor: 'pro2|V2||db-pro2',
    languageOptions: [],
    autoLockOptions: [],
    autoShutDownOptions: [],
    supportsTheme,
  };
}

describe('useDeviceGeneralOptions & DeviceSectionGeneral theme entry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeviceType = EDeviceType.Pro2;
    mockDevice = buildDbDevice(EDeviceType.Pro2);
    mockGetWalletWithDevice.mockResolvedValue({
      device: mockDevice,
      wallet: { id: 'hw-1' },
    });
    mockUseCurrentDeviceTheme.mockReturnValue({
      id: 'orange',
      label: 'Orange',
      activeThemeGuid: 'b86cc246-33e2-4c55-a56a-daedf8f0354f',
    });
  });

  it('queries getDeviceThemeConfig for V2 OneKey devices and exposes supportsTheme', async () => {
    mockGetDeviceThemeConfig.mockResolvedValue({ supported: true });
    const { result } = renderHook(() => useDeviceGeneralOptions());

    await waitFor(() => {
      expect(result.current.options?.supportsTheme).toBe(true);
    });
    expect(mockGetDeviceThemeConfig).toHaveBeenCalledWith({
      dbDeviceId: 'db-pro2',
    });
  });

  it('skips getDeviceThemeConfig for V1, Classic, and Trezor devices', async () => {
    mockDeviceType = EDeviceType.Classic;
    mockDevice = buildDbDevice(
      EDeviceType.Classic,
      EHardwareVendor.onekey,
      'V1',
    );
    const { result, rerender } = renderHook(() => useDeviceGeneralOptions());

    await waitFor(() => {
      expect(result.current.isCurrent).toBe(true);
      expect(result.current.options?.supportsTheme).toBe(false);
    });
    expect(mockGetDeviceThemeConfig).not.toHaveBeenCalled();

    mockDeviceType = EDeviceType.Pro2;
    mockDevice = buildDbDevice(EDeviceType.Pro2, EHardwareVendor.trezor, 'V2');
    rerender();

    await waitFor(() => {
      expect(result.current.isCurrent).toBe(true);
      expect(result.current.options?.supportsTheme).toBe(false);
    });
    expect(mockGetDeviceThemeConfig).not.toHaveBeenCalled();
  });

  it('shows the Device theme entry and navigates with device params when supported', async () => {
    render(<DeviceSectionGeneral options={buildOptions(true)} />);

    const themeItem = screen.getByTestId(DeviceManagementTestIDs.themeItem);
    expect(themeItem.textContent).toContain('Device theme');
    expect(themeItem.textContent).toContain('Orange');

    fireEvent.click(themeItem);
    await waitFor(() => {
      expect(mockPushModal).toHaveBeenCalledWith(
        EModalRoutes.AccountManagerStacks,
        {
          screen: EAccountManagerStacksRoutes.HardwareThemeDemoModal,
          params: {
            device: expect.objectContaining({
              id: mockDevice?.id,
              deviceType: EDeviceType.Pro2,
            }),
          },
        },
      );
    });
  });

  it('hides the Device theme entry when supportsTheme is false or on non-V2 devices', () => {
    const { rerender } = render(
      <DeviceSectionGeneral options={buildOptions(false)} />,
    );
    expect(screen.queryByTestId(DeviceManagementTestIDs.themeItem)).toBeNull();

    mockDeviceType = EDeviceType.Classic;
    mockDevice = buildDbDevice(
      EDeviceType.Classic,
      EHardwareVendor.onekey,
      'V1',
    );
    rerender(<DeviceSectionGeneral options={buildOptions(true)} />);
    expect(screen.queryByTestId(DeviceManagementTestIDs.themeItem)).toBeNull();
  });

  it('renders simulator themeDemo entry instead of real device theme entry', () => {
    const onOpenDemo = jest.fn();
    render(
      <DeviceSectionGeneral
        options={buildOptions(true)}
        themeDemo={{
          title: 'Device theme',
          current: 'Default',
          open: onOpenDemo,
        }}
      />,
    );

    const demoItem = screen.getByTestId('device-theme-demo-entry');
    expect(screen.queryByTestId(DeviceManagementTestIDs.themeItem)).toBeNull();
    fireEvent.click(demoItem);
    expect(onOpenDemo).toHaveBeenCalledTimes(1);
  });
});
