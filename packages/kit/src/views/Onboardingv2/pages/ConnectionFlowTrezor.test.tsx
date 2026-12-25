/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhCN from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { DeviceScannerUtils } from '@onekeyhq/shared/src/utils/DeviceScannerUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import TrezorConnectionFlow from './ConnectionFlowTrezor';

const mockPromptWebUsbDeviceAccess = jest.fn<Promise<USBDevice>, [unknown]>();
const mockGetDesktopBluetoothAvailability = jest.fn<
  Promise<string | null>,
  []
>();
const mockSetDesktopBluetoothAtom = jest.fn<Promise<void>, [unknown]>();
let mockMessages = enUS;
const mockIntl = {
  formatMessage: ({ id }: { id: string }) =>
    mockMessages[id as keyof typeof enUS] ?? id,
};
const mockScanner = {
  startDeviceScan: jest.fn<
    void,
    Parameters<DeviceScannerUtils['startDeviceScan']>
  >(),
  stopScan: jest.fn(),
  stopScanAndWait: jest.fn<Promise<void>, []>(),
};

jest.mock('@react-navigation/core', () => ({
  useIsFocused: () => true,
}));
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isDesktop: false,
    isExtension: true,
    isWeb: true,
    isSupportDesktopBle: false,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: { getDeviceScanner: () => mockScanner },
}));
jest.mock(
  '@onekeyhq/kit/assets/animations/bluetooth_signal_spreading.json',
  () => ({}),
);
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      searchDevices: jest.fn(),
    },
    serviceSetting: {
      getDesktopBluetoothAvailability: () =>
        mockGetDesktopBluetoothAvailability(),
      setDesktopBluetoothAtom: (value: unknown) =>
        mockSetDesktopBluetoothAtom(value),
    },
    serviceThirdPartyHardware: {},
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: jest.fn() }),
}));
jest.mock('../../../hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromptWebDeviceAccess', () => ({
  usePromptWebDeviceAccess: () => ({
    promptWebUsbDeviceAccess: (vendor: unknown) =>
      mockPromptWebUsbDeviceAccess(vendor),
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/avatarUtils', () => ({
  ThirdPartyWalletAvatarImages: { trezor: 'trezor' },
  getThirdPartyDeviceAvatarImage: () => 'trezor',
}));
jest.mock('../utils', () => ({
  getForceTransportType: jest.fn(async () => undefined),
  getThirdPartySearchTarget: jest.fn(() => undefined),
  sortDevicesData: <T,>(devices: T[]) => devices,
}));
jest.mock('../../../components/ListItem', () => ({
  ListItem: Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    { Text: () => null },
  ),
}));
jest.mock('../../../components/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));
jest.mock('./ConnectionIndicator', () => {
  const Wrap = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ConnectionIndicator: Object.assign(Wrap, {
      Animation: Wrap,
      Card: Wrap,
      Content: Wrap,
      Footer: Wrap,
      Title: Wrap,
    }),
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Wrap = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Button: ({
      children,
      testID,
      onPress,
      disabled,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': testID,
          disabled: Boolean(disabled),
          onClick: onPress,
        },
        children,
      ),
    EVideoResizeMode: { CONTAIN: 'contain' },
    Empty: Wrap,
    HeightTransition: Wrap,
    LottieView: () => null,
    SegmentControl: ({
      options,
      onChange,
      value,
    }: {
      options: { value: string; label: string }[];
      onChange: (next: string) => void;
      value: string;
    }) =>
      React.createElement(
        'div',
        null,
        options.map((option) =>
          React.createElement(
            'button',
            {
              key: option.value,
              type: 'button',
              'aria-pressed': value === option.value,
              onClick: () => onChange(option.value),
            },
            option.label,
          ),
        ),
      ),
    SizableText: Wrap,
    Stack: Wrap,
    Toast: {
      error: jest.fn(),
    },
    Video: () => null,
    XStack: Wrap,
    YStack: Wrap,
  };
});

describe('TrezorConnectionFlow WebUSB vendor guard (OK-56440)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPromptWebUsbDeviceAccess.mockReset();
    mockGetDesktopBluetoothAvailability.mockResolvedValue(null);
    mockSetDesktopBluetoothAtom.mockResolvedValue(undefined);
    mockScanner.stopScanAndWait.mockResolvedValue(undefined);
    Object.assign(platformEnv, {
      isNative: false,
      isDesktop: false,
      isExtension: true,
      isWeb: true,
      isSupportDesktopBle: false,
    });
    mockMessages = enUS;
  });

  afterEach(() => {
    cleanup();
  });

  const device = (
    manufacturerName?: string,
    productName?: string,
    forget?: USBDevice['forget'],
  ) =>
    ({
      vendorId: 0x12_09,
      productId: 0x53_c1,
      manufacturerName,
      productName,
      forget,
    }) as USBDevice;

  it.each([
    ['English', enUS],
    ['Simplified Chinese', zhCN],
  ] as const)(
    'lets the user immediately retry after choosing a known OneKey in %s',
    async (_locale, messages) => {
      mockMessages = messages;
      const forget = jest.fn(async () => undefined);
      mockPromptWebUsbDeviceAccess
        .mockResolvedValueOnce(device('OneKey', 'OneKey Pro', forget))
        .mockResolvedValueOnce(device('SatoshiLabs', 'TREZOR'));

      render(<TrezorConnectionFlow />);
      await act(async () => {
        fireEvent.click(screen.getByTestId('trezor-start-connection'));
      });

      expect(mockPromptWebUsbDeviceAccess).toHaveBeenCalledWith(
        EHardwareVendor.trezor,
      );
      expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
      expect(forget).not.toHaveBeenCalled();
      expect(Toast.error).toHaveBeenCalledWith({
        title: messages[ETranslations.hardware_not_same],
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId('trezor-start-connection'));
      });

      expect(mockPromptWebUsbDeviceAccess).toHaveBeenCalledTimes(2);
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('trezor-start-connection')).toBeNull();
    },
  );

  it.each([
    ['a Trezor', 'SatoshiLabs', 'TREZOR'],
    ['an ambiguous shared VID/PID device', undefined, undefined],
  ])('scans after selecting %s', async (_description, maker, product) => {
    mockPromptWebUsbDeviceAccess.mockResolvedValue(device(maker, product));

    render(<TrezorConnectionFlow />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('trezor-start-connection'));
    });

    await waitFor(() => {
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1);
    });
    expect(Toast.error).not.toHaveBeenCalled();
    expect(screen.queryByTestId('trezor-start-connection')).toBeNull();
  });

  it('stays in init state when the WebUSB picker is cancelled', async () => {
    mockPromptWebUsbDeviceAccess.mockRejectedValue(
      new DOMException('No device selected.', 'NotFoundError'),
    );

    render(<TrezorConnectionFlow />);

    const startButton = screen.getByTestId('trezor-start-connection');
    await act(async () => {
      fireEvent.click(startButton);
      await Promise.resolve();
    });

    expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
    expect(screen.getByTestId('trezor-start-connection')).toBeTruthy();
  });

  it('keeps scanning when re-pressing the active desktop Bluetooth tab', async () => {
    Object.assign(platformEnv, {
      isNative: false,
      isDesktop: true,
      isExtension: false,
      isWeb: false,
      isSupportDesktopBle: true,
    });

    render(<TrezorConnectionFlow />);

    await waitFor(() => {
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1);
    });

    const bleTab = screen.getByRole('button', {
      name: enUS[ETranslations.global_bluetooth],
    });
    fireEvent.click(bleTab);

    await waitFor(() => {
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.getByText(enUS[ETranslations.trezor_ble_binding_searching__desc]),
    ).toBeTruthy();

    mockScanner.stopScan.mockClear();
    mockScanner.startDeviceScan.mockClear();

    fireEvent.click(bleTab);
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockScanner.stopScan).not.toHaveBeenCalled();
    expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
    expect(
      screen.getByText(enUS[ETranslations.trezor_ble_binding_searching__desc]),
    ).toBeTruthy();
  });
});
