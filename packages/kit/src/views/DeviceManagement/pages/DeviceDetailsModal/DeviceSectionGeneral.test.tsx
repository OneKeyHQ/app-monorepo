/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { DeviceManagementTestIDs } from '../../testIDs';

import DeviceSectionGeneral from './DeviceSectionGeneral';

const mockPushModal = jest.fn();
const mockGetWalletWithDevice = jest.fn();
let mockDeviceType: EDeviceType = EDeviceType.Pro2;
let mockDeviceVendor: EHardwareVendor = EHardwareVendor.onekey;
let mockIsTrezor = false;
let mockDevice: Record<string, unknown> = {
  id: 'device-1',
  deviceType: EDeviceType.Pro2,
  vendor: EHardwareVendor.onekey,
  connectId: 'connect-1',
  deviceId: 'hw-1',
};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: (...args: unknown[]) => {
      mockPushModal(...args);
    },
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/deviceDetails', () => ({
  resolveDeviceWithCurrentType: (
    device: Record<string, unknown>,
    deviceType: EDeviceType,
  ) => ({
    ...device,
    deviceType,
  }),
  useDeviceAtom: () => [mockDevice],
  useDeviceTypeAtom: () => [mockDeviceType],
  useDeviceMetaStaticAtom: () => [{ isTrezor: mockIsTrezor }],
  useDeviceLanguageAtom: () => ['en-US'],
  useDeviceAutoLockDelayMsAtom: () => [60_000],
  useDeviceAutoShutDownDelayMsAtom: () => [300_000],
  useDeviceBrightnessAtom: () => [50],
  useDeviceHapticFeedbackAtom: () => [true],
  useDeviceDetailsActions: () => ({
    getWalletWithDevice: mockGetWalletWithDevice,
    updateLanguage: jest.fn(),
    updateAutoLockDelayMs: jest.fn(),
    updateAutoShutDownDelayMs: jest.fn(),
    updateBrightness: jest.fn(),
    updateHapticFeedback: jest.fn(),
  }),
}));

jest.mock('./DeviceBrightnessSlider', () => ({
  DeviceBrightnessSlider: () => null,
}));

jest.mock('./RowSwitch', () => ({
  RowSwitch: () => null,
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ListItem = ({
    title,
    onPress,
    testID,
    children,
  }: {
    title?: string;
    onPress?: () => void;
    testID?: string;
    children?: ReactNode;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
      {children}
    </button>
  );
  ListItem.Text = ({ primary }: { primary?: string }) => <span>{primary}</span>;
  ListItem.DrillIn = () => null;
  ListItem.StatefulItem = ({
    title,
    value,
    onAction,
    children,
  }: {
    title?: string;
    value?: boolean;
    onAction?: (v: boolean) => Promise<void>;
    children?: (props: {
      value: boolean;
      disabled: boolean;
      onChange: (v: boolean) => void;
    }) => ReactNode;
  }) => (
    <div>
      <span>{title}</span>
      {children?.({
        value: Boolean(value),
        disabled: false,
        onChange: (v) => {
          void onAction?.(v);
        },
      })}
    </div>
  );

  return { ListItem };
});

jest.mock('../ListItemGroup', () => {
  const ListItemGroup = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  ListItemGroup.Separator = () => null;
  return { ListItemGroup };
});

jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: jest.fn() },
  Icon: () => null,
  RowSwitch: () => null,
  Select: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

describe('DeviceSectionGeneral theme entry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeviceType = EDeviceType.Pro2;
    mockDeviceVendor = EHardwareVendor.onekey;
    mockIsTrezor = false;
    mockDevice = {
      id: 'device-1',
      deviceType: EDeviceType.Pro2,
      vendor: EHardwareVendor.onekey,
      connectId: 'connect-1',
      deviceId: 'hw-1',
    };
    mockGetWalletWithDevice.mockImplementation(async () => ({
      device: mockDevice,
    }));
  });

  const generalOptions = {
    builtFor: 'pro2|V2|',
    languageOptions: [{ label: 'English', value: 'en-US' }],
    autoLockOptions: [{ label: '1m', value: 60_000 }],
    autoShutDownOptions: [{ label: '5m', value: 300_000 }],
  };

  it.each([EDeviceType.Pro2, EDeviceType.Neo] as const)(
    'shows the Theme item for %s and opens HardwareThemeModal on press',
    async (deviceType) => {
      mockDeviceType = deviceType;
      mockDevice = {
        ...mockDevice,
        deviceType,
      };

      render(<DeviceSectionGeneral options={generalOptions} />);

      const themeItem = screen.getByTestId(DeviceManagementTestIDs.themeItem);
      expect(themeItem).toBeTruthy();

      await act(async () => {
        fireEvent.click(themeItem);
      });

      await waitFor(() => {
        expect(mockPushModal).toHaveBeenCalledWith(
          EModalRoutes.AccountManagerStacks,
          {
            screen: EAccountManagerStacksRoutes.HardwareThemeModal,
            params: {
              device: mockDevice,
            },
          },
        );
      });
    },
  );

  it.each([EDeviceType.Pro, EDeviceType.Classic, EDeviceType.Touch] as const)(
    'hides the Theme item for %s',
    (deviceType) => {
      mockDeviceType = deviceType;
      mockDevice = {
        ...mockDevice,
        deviceType,
      };

      render(<DeviceSectionGeneral options={generalOptions} />);

      expect(
        screen.queryByTestId(DeviceManagementTestIDs.themeItem),
      ).toBeNull();
    },
  );

  it('hides the Theme item for Trezor devices', () => {
    mockDeviceType = EDeviceType.Pro2;
    mockDeviceVendor = EHardwareVendor.trezor;
    mockIsTrezor = true;
    mockDevice = {
      ...mockDevice,
      vendor: mockDeviceVendor,
    };

    render(<DeviceSectionGeneral options={generalOptions} />);

    expect(screen.queryByTestId(DeviceManagementTestIDs.themeItem)).toBeNull();
  });
});
