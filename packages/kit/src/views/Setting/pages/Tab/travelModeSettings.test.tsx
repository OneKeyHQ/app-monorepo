/** @jest-environment jsdom */
/* cspell:ignore Infini */

import SettingTab from './';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalAddressBookRoutes,
  EModalRoutes,
  ESettingsTabNames,
  ETabDeveloperRoutes,
} from '@onekeyhq/shared/src/routes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { SettingTestIDs } from '../../testIDs';

import { useSettingsConfig } from './config';
import { useSettingsLayout } from './useIsTabNavigator';

const mockPlatform = platformEnv;
let mockGtMd = false;
let mockWindowDimensions = { width: 390, height: 844 };
let mockTravelMode = false;
let mockDevEnabled = false;
let mockKeylessPhase: EKeylessSunsetPhase | undefined;
let mockPaneIndex = 0;
let mockInactivePaneIndex = 0;
let mockLayoutVersion = 0;
const mockLayoutListeners = new Set<() => void>();
const mockNavigation = {
  dispatch: jest.fn(),
  emit: jest.fn(() => ({ defaultPrevented: false })),
  push: jest.fn(),
  pushModal: jest.fn(),
  setOptions: jest.fn(),
};
const mockCategoryOpened = jest.fn();
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };

jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('react-native', () => ({
  Dimensions: {
    get: () => mockWindowDimensions,
    addEventListener: () => ({ remove: jest.fn() }),
  },
  Keyboard: { dismiss: jest.fn() },
  StyleSheet: { hairlineWidth: 1 },
  useWindowDimensions: () => mockWindowDimensions,
}));
jest.mock('../../../../../../components/src/hooks/useStyle', () => ({
  useMedia: () => ({ gtMd: mockGtMd }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
    isNativeIOSPad: true,
    isNativeAndroid: false,
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({
      profile: { kind: mockTravelMode ? 'travel-mode' : 'normal' },
    }),
  },
}));
jest.mock('@onekeyhq/shared/src/locale', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/locale/enum/translations')
  >('@onekeyhq/shared/src/locale/enum/translations'),
);
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboardWithDelay: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    setting: {
      page: {
        settingsOpened: jest.fn(),
        settingCategoryOpened: (...args: unknown[]) => {
          mockCategoryOpened(...args);
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Stack = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Divider: () => null,
    Icon: { prefetch: jest.fn().mockResolvedValue(undefined) },
    Page: Object.assign(Stack, { Header: () => null, Body: Stack }),
    ScrollView: Stack,
    SearchBar: () => React.createElement('input', { 'aria-label': 'Search' }),
    XStack: Stack,
    YStack: Stack,
    getTokenValue: () => 16,
    isNativeTablet: () => mockPlatform.isNativeIOSPad || mockGtMd,
    useIsWideNativeWindow: jest.requireActual<
      typeof import('@onekeyhq/components/src/hooks/useIsWideNativeWindow')
    >('../../../../../../components/src/hooks/useIsWideNativeWindow')
      .useIsWideNativeWindow,
    useMedia: () => {
      React.useSyncExternalStore(
        (listener) => {
          mockLayoutListeners.add(listener);
          return () => {
            mockLayoutListeners.delete(listener);
          };
        },
        () => mockLayoutVersion,
      );
      return { gtMd: mockGtMd };
    },
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    DesktopTabItem: ({
      label,
      onPress,
      selected,
      testID,
    }: {
      label: string;
      onPress: () => void;
      selected: boolean;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        {
          onClick: onPress,
          'aria-current': selected ? 'page' : undefined,
          'data-testid': testID,
        },
        label,
      ),
  };
});
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ key: 'settings-root' }),
  useNavigationState: (selector: (state: unknown) => unknown) =>
    selector({
      routes: [
        {
          key: 'settings-root',
          state: {
            index: 0,
            routes: [
              { state: { index: mockPaneIndex } },
              { state: { index: mockInactivePaneIndex } },
            ],
          },
        },
      ],
    }),
  CommonActions: {
    navigate: (payload: unknown) => ({ type: 'NAVIGATE', payload }),
  },
}));
jest.mock('@react-navigation/bottom-tabs', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type IScreenProps = { name: string; options: Record<string, unknown> };
  return {
    createBottomTabNavigator: () => ({
      Screen: () => null,
      Navigator: ({
        children,
        initialRouteName,
        tabBar,
      }: {
        children: React.ReactNode;
        initialRouteName: string;
        tabBar: (props: unknown) => React.ReactNode;
      }) => {
        const screens = React.Children.toArray(children).filter(
          React.isValidElement<IScreenProps>,
        );
        const routes = screens.map(({ props }) => ({
          key: props.name,
          name: props.name,
          state: {
            index:
              props.name === initialRouteName
                ? mockPaneIndex
                : mockInactivePaneIndex,
          },
        }));
        return React.createElement(
          React.Fragment,
          null,
          mockPaneIndex > 0 || mockInactivePaneIndex > 0
            ? React.createElement('input', {
                'aria-label': 'Pane draft',
                defaultValue: '',
              })
            : null,
          tabBar({
            state: {
              key: 'settings-tabs',
              routes,
              index: routes.findIndex(({ name }) => name === initialRouteName),
            },
            descriptors: Object.fromEntries(
              screens.map(({ props }) => [
                props.name,
                { options: props.options },
              ]),
            ),
            navigation: mockNavigation,
          }),
        );
      },
    }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({
    children,
  }: {
    children: import('react').ReactNode;
  }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/AppUpdate', () => ({
  useAppUpdateInfo: () => ({ data: {} }),
  isShowAppUpdateUIWhenUpdating: () => false,
}));
jest.mock(
  '@onekeyhq/kit/src/components/KeylessWallet/useKeylessWallet',
  () => ({
    useKeylessWalletExistsLocal: () => !!mockKeylessPhase,
  }),
);
jest.mock('@onekeyhq/kit/src/components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({ isPrimeActive: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useBiometricAuthInfo', () => ({
  useBiometricAuthInfo: () => ({
    title: 'Biometrics',
    icon: 'FingerprintOutline',
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useHelpLink', () => ({
  useHelpLink: () => '',
}));
jest.mock('@onekeyhq/kit/src/hooks/useShowAddressBook', () => ({
  useShowAddressBook: () => jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: mockDevEnabled }],
  usePasswordBiologyAuthInfoAtom: () => [{ isSupport: false }],
  usePasswordPersistAtom: () => [{ isPasswordSet: true }],
  usePasswordWebAuthInfoAtom: () => [{ isSupport: false }],
  useSettingsPersistAtom: () => [
    { keylessSunsetConfig: { phase: mockKeylessPhase } },
  ],
}));
jest.mock('../../../Onboardingv2/hooks/useCloudBackup', () => ({
  useCloudBackup: () => ({
    cloudBackupFeatureInfo: { supportCloudBackup: true },
  }),
}));
jest.mock('./exportLogs/showExportLogsDialog', () => ({}));
jest.mock('./exportLogs/ExportDiagnosticLogsListItem', () => ({
  ExportDiagnosticLogsListItem: () => null,
}));
jest.mock('./SubSettings', () => ({
  SubSettings: () => null,
  SubSearchSettings: () => null,
}));
jest.mock('./SubSettingsLinkPanes', () => ({
  SubConnectionsSettings: () => null,
  SubNotificationsSettings: () => null,
}));
jest.mock('./useSearch', () => ({
  useSearch: () => ({ previousTabRoute: { current: undefined } }),
}));
jest.mock('./SearchView', () => ({ SearchView: () => null }));
jest.mock('./useSettingsPageStyle', () => ({
  useSettingsPageStyle: () => ({}),
}));
jest.mock('./RestoreInfiniPendingTransactionsListItem', () => ({
  RestoreInfiniPendingTransactionsListItem: () => null,
}));
jest.mock('./CustomElement', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    ...Object.fromEntries(
      [
        'AutoLockListItem',
        'BTCFreshAddressListItem',
        'BiologyAuthListItem',
        'ChangeOrSetPasswordListItem',
        'ClearAppCacheListItem',
        'ClearPendingTransactionsListItem',
        'CurrencyListItem',
        'DesktopBluetoothListItem',
        'HapticFeedbackListItem',
        'HardwareTransportTypeListItem',
        'LanguageListItem',
        'ListVersionItem',
        'MenuBarTrayListItem',
        'ResetAppListItem',
        'ResetPinListItem',
        'ThemeListItem',
        'TravelModeListItem',
        'UseGasAccountByDefaultListItem',
      ].map((name) => [name, () => null]),
    ),
    MobileSettingsVersionFooter: () =>
      React.createElement('div', { 'data-testid': 'setting-version' }),
    SocialButtonGroup: ({ hideChannels }: { hideChannels?: boolean }) =>
      React.createElement(
        'div',
        { 'data-testid': 'setting-version' },
        hideChannels
          ? null
          : React.createElement('div', {
              'data-testid': 'official-channels-and-support',
            }),
      ),
  };
});

describe('Settings Reset PIN', () => {
  afterEach(() => {
    mockKeylessPhase = undefined;
  });

  it('removes Reset PIN when recovery ends for an existing local wallet', () => {
    mockKeylessPhase = EKeylessSunsetPhase.RecoveryOnly;
    const { result, rerender } = renderHook(() => useSettingsConfig());
    const resetPin = () =>
      result.current
        .flatMap((category) => category?.configs.flat() ?? [])
        .find((row) => row?.id === 'reset-pin');
    expect(resetPin()?.renderElement).toBeTruthy();
    mockKeylessPhase = EKeylessSunsetPhase.Retired;
    rerender();
    expect(resetPin()).toBeUndefined();
  });
});

describe.each(['desktop', 'extension'])('Developer entry on %s', (platform) => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTravelMode = false;
    mockDevEnabled = false;
    Object.assign(mockPlatform, {
      isNative: false,
      isNativeIOS: false,
      isNativeIOSPad: false,
      isDev: true,
      isDesktop: platform === 'desktop',
      isExtension: platform === 'extension',
    });
  });
  afterEach(() => {
    mockDevEnabled = false;
    Object.assign(mockPlatform, {
      isDev: false,
      isDesktop: false,
      isExtension: false,
      isNative: true,
    });
  });

  it('exports only a reachable Developer row without an empty settings placeholder while disabled', () => {
    const { result } = renderHook(() => useSettingsConfig());
    const category = result.current.find(
      (item) => item?.name === ESettingsTabNames.Dev,
    );
    const rows = category?.configs.flat().filter((item) => !!item) ?? [];
    expect(rows.map((item) => item?.id)).toEqual(['developer-pages']);
    const entry = rows[0];
    const { result: navigation } = renderHook(() => useAppNavigation());
    const view = render(
      <button onClick={() => entry?.onPress?.(navigation.current)}>
        {entry?.title}
      </button>,
    );
    fireEvent.click(view.getByRole('button'));
    expect(mockNavigation.pushModal).toHaveBeenCalledWith(
      EModalRoutes.DeveloperModal,
      {
        screen: ETabDeveloperRoutes.TabDeveloper,
      },
    );
    expect(entry?.renderElement).toBeUndefined();
  });

  it('mounts the settings section only after runtime developer settings are enabled', () => {
    mockDevEnabled = true;
    const { result } = renderHook(() => useSettingsConfig());
    const rows = result.current
      .find((item) => item?.name === ESettingsTabNames.Dev)
      ?.configs.flat()
      .filter(Boolean);
    expect(rows?.map((item) => item?.id)).toEqual([
      'developer-pages',
      'dev-mode',
    ]);
    expect(
      rows?.find((item) => item?.id === 'dev-mode')?.renderElement,
    ).toBeTruthy();
  });
});
jest.mock('./ListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    MobileTabSettingsSection: ({ children }: { children: React.ReactNode }) =>
      children,
    TabSettingsInsetDivider: () => null,
    TabSettingsListGrid: () => null,
    TabSettingsListItem: ({
      title,
      onPress,
      testID,
    }: {
      title: string;
      onPress: () => void;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        { onClick: onPress, 'data-testid': testID },
        title,
      ),
  };
});

const restrictedCategories = [
  { name: ESettingsTabNames.Backup, title: ETranslations.global_backup },
  { name: ESettingsTabNames.Network, title: ETranslations.global_networks },
  { name: ESettingsTabNames.AppData, title: ETranslations.app_data__title },
];

describe.each([
  {
    name: 'iPhone',
    isIOSPad: false,
    isAndroid: false,
    gtMd: false,
    isWideWindow: false,
  },
  {
    name: 'iPhone Duo inner display',
    isIOSPad: false,
    isAndroid: false,
    gtMd: false,
    isWideWindow: true,
  },
  {
    name: 'iPad',
    isIOSPad: true,
    isAndroid: false,
    gtMd: false,
    isWideWindow: true,
  },
  {
    name: 'narrow iPad',
    isIOSPad: true,
    isAndroid: false,
    gtMd: false,
    isWideWindow: false,
  },
  {
    name: 'wide Android',
    isIOSPad: false,
    isAndroid: true,
    gtMd: true,
    isWideWindow: false,
  },
])(
  'Travel Mode settings on $name',
  ({ isIOSPad, isAndroid, gtMd, isWideWindow }) => {
    const isTabNavigator = gtMd || isWideWindow;
    beforeEach(() => {
      jest.clearAllMocks();
      mockTravelMode = true;
      mockGtMd = gtMd;
      mockWindowDimensions = isWideWindow
        ? { width: 834, height: 669 }
        : { width: 390, height: 844 };
      mockPlatform.isNativeIOSPad = isIOSPad;
      mockPlatform.isNativeIOS = !isAndroid;
      mockPlatform.isNativeAndroid = isAndroid;
    });

    it('shares the hidden and inert category policy across layouts', () => {
      const { result } = renderHook(() => useSettingsConfig());
      expect(
        result.current.find(
          (category) => category?.name === ESettingsTabNames.About,
        ),
      ).toEqual(expect.objectContaining({ isHidden: true }));
      for (const { name } of restrictedCategories) {
        expect(
          result.current.find((category) => category?.name === name),
        ).toEqual(expect.objectContaining({ ignorePress: true }));
      }
      const itemIds = result.current.flatMap(
        (category) => category?.configs.flat().map((item) => item?.id) ?? [],
      );
      expect(itemIds).not.toContain('manual-backup');
      // Search still reaches inert categories, so restoring must be removed.
      expect(itemIds).toContain('cloud-backup');
      expect(itemIds).not.toContain('cloud-backup-import');
      expect(itemIds).not.toContain('address-book');
      expect(itemIds).not.toContain('add-network');
      expect(itemIds).not.toContain('custom-rpc');
    });

    it('hides About, search, official channels and Support', () => {
      const view = render(<SettingTab />);
      expect(view.queryByTestId(SettingTestIDs.aboutItem)).toBeNull();
      expect(view.queryByRole('textbox')).toBeNull();
      expect(view.queryByTestId('official-channels-and-support')).toBeNull();
      expect(view.getByTestId(SettingTestIDs.versionItem)).toBeTruthy();
    });

    it('keeps restricted rows visible without navigating or emitting tab events', async () => {
      const view = render(<SettingTab />);
      for (const { title } of restrictedCategories) {
        const button = view.getByRole('button', { name: title });
        expect(button.hasAttribute('disabled')).toBe(false);
        fireEvent.click(button);
      }
      expect(mockNavigation.dispatch).not.toHaveBeenCalled();
      expect(mockNavigation.push).not.toHaveBeenCalled();
      expect(mockNavigation.emit).not.toHaveBeenCalled();
      expect(mockCategoryOpened).not.toHaveBeenCalled();

      fireEvent.click(view.getByTestId(SettingTestIDs.securityItem));
      await waitFor(() => {
        expect(mockCategoryOpened).toHaveBeenCalledWith({
          category: ESettingsTabNames.Security,
          source: isTabNavigator ? 'sidebar' : 'mobileHome',
        });
      });
      expect(
        isTabNavigator ? mockNavigation.dispatch : mockNavigation.push,
      ).toHaveBeenCalledTimes(1);
    });

    it('restores categories, search and navigation in normal mode', async () => {
      mockTravelMode = false;
      const view = render(<SettingTab />);
      expect(view.getByTestId(SettingTestIDs.aboutItem)).toBeTruthy();
      expect(view.getByRole('textbox')).toBeTruthy();
      if (isTabNavigator) {
        expect(view.getByTestId('official-channels-and-support')).toBeTruthy();
      }
      for (const { title } of restrictedCategories) {
        fireEvent.click(view.getByRole('button', { name: title }));
      }
      await waitFor(() => {
        expect(
          isTabNavigator ? mockNavigation.dispatch : mockNavigation.push,
        ).toHaveBeenCalledTimes(3);
      });
    });
  },
);

describe.each([false, true])(
  'resizing Settings with isIOSPad=%s',
  (isIOSPad) => {
    it('preserves a native pane draft until returning to its root', () => {
      Object.assign(mockPlatform, {
        isNative: true,
        isNativeIOS: true,
        isNativeIOSPad: isIOSPad,
      });
      mockGtMd = false;
      mockWindowDimensions = { width: 912, height: 669 };
      mockPaneIndex = 1;
      mockInactivePaneIndex = 0;
      const refreshLayout = () =>
        act(() => {
          mockLayoutVersion += 1;
          mockLayoutListeners.forEach((listener) => listener());
        });
      render(<SettingTab />);
      const draft = screen.getByLabelText('Pane draft');
      fireEvent.change(draft, { target: { value: 'Unsubmitted network' } });

      mockWindowDimensions = { width: 390, height: 844 };
      refreshLayout();
      expect(screen.getByLabelText('Pane draft')).toBe(draft);
      expect((draft as HTMLInputElement).value).toBe('Unsubmitted network');
      expect(screen.queryByLabelText('Search')).toBeNull();
      expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
        headerShown: false,
      });

      mockWindowDimensions = { width: 912, height: 669 };
      refreshLayout();
      expect(screen.getByLabelText('Pane draft')).toBe(draft);

      mockWindowDimensions = { width: 390, height: 844 };
      mockPaneIndex = 0;
      refreshLayout();
      expect(screen.queryByLabelText('Pane draft')).toBeNull();
      expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
        headerShown: true,
      });
    });

    it('retains an inactive category draft when folding from another category root', () => {
      Object.assign(mockPlatform, {
        isNative: true,
        isNativeIOS: true,
        isNativeIOSPad: isIOSPad,
      });
      mockGtMd = false;
      mockWindowDimensions = { width: 912, height: 669 };
      mockPaneIndex = 0;
      mockInactivePaneIndex = 1;
      const refreshLayout = () =>
        act(() => {
          mockLayoutVersion += 1;
          mockLayoutListeners.forEach((listener) => listener());
        });
      render(<SettingTab />);
      const draft = screen.getByLabelText('Pane draft');
      fireEvent.change(draft, { target: { value: 'Inactive network draft' } });

      mockWindowDimensions = { width: 390, height: 844 };
      refreshLayout();
      expect(screen.getByLabelText('Pane draft')).toBe(draft);
      expect((draft as HTMLInputElement).value).toBe('Inactive network draft');
      expect(screen.getByLabelText('Search')).toBeTruthy();

      mockWindowDimensions = { width: 912, height: 669 };
      refreshLayout();
      expect(screen.getByLabelText('Pane draft')).toBe(draft);
      expect((draft as HTMLInputElement).value).toBe('Inactive network draft');

      mockWindowDimensions = { width: 390, height: 844 };
      mockInactivePaneIndex = 0;
      refreshLayout();
      expect(screen.queryByLabelText('Pane draft')).toBeNull();
      expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
        headerShown: true,
      });
    });
  },
);

it.each([
  { isIOSPad: true, width: 320, height: 1024, sidebar: false },
  { isIOSPad: true, width: 410, height: 1024, sidebar: false },
  { isIOSPad: true, width: 640, height: 1024, sidebar: false },
  { isIOSPad: true, width: 767, height: 1024, sidebar: false },
  { isIOSPad: true, width: 768, height: 1024, sidebar: true },
  { isIOSPad: true, width: 1024, height: 600, sidebar: true },
  { isIOSPad: false, width: 669, height: 912, sidebar: true },
  { isIOSPad: false, width: 912, height: 669, sidebar: true },
  { isIOSPad: false, width: 420, height: 912, sidebar: false },
  { isIOSPad: false, width: 912, height: 420, sidebar: false },
])(
  'uses sidebar=$sidebar at $width x $height with isIOSPad=$isIOSPad',
  ({ isIOSPad, width, height, sidebar }) => {
    Object.assign(mockPlatform, {
      isNative: true,
      isNativeIOS: true,
      isNativeIOSPad: isIOSPad,
    });
    mockGtMd = false;
    mockWindowDimensions = { width, height };
    const { result } = renderHook(() => useSettingsLayout());
    expect(result.current.isTabNavigator).toBe(sidebar);
    expect(result.current.isMobileLayout).toBe(!sidebar);
  },
);

describe('Address book entry in universal search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTravelMode = false;
  });

  it('names its page inside Settings, so search can open it there', () => {
    const { result } = renderHook(() => useSettingsConfig());
    const entry = result.current
      .flatMap((category) => category?.configs.flat() ?? [])
      .find((item) => item?.id === 'address-book');
    expect(entry?.settingRoute).toBe(EModalAddressBookRoutes.ListItemModal);
  });
});
