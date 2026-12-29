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

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { DeviceScannerUtils } from '@onekeyhq/shared/src/utils/DeviceScannerUtils';
import { EConnectDeviceChannel } from '@onekeyhq/shared/types/connectDevice';
import type { IThirdPartyHardwareSearchTarget } from '@onekeyhq/shared/types/device';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { OnboardingTestIDs } from '../testIDs';

import LedgerConnectionFlow from './ConnectionFlowLedger';
import TrezorConnectionFlow from './ConnectionFlowTrezor';
import { TREZOR_SCAN_MAX_TRY_COUNT } from './ConnectionFlowTrezorUtils';

import type { SearchDevice } from '@onekeyfe/hd-core';

const mockPlatform = platformEnv;
let mockFocused = true;
const mockPush = jest.fn();
const mockHidPermission = jest.fn();
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockScanner = {
  startDeviceScan: jest.fn<
    void,
    Parameters<DeviceScannerUtils['startDeviceScan']>
  >(),
  stopScan: jest.fn(),
  stopScanAndWait: jest.fn<Promise<void>, []>(),
};

jest.mock('@react-navigation/core', () => ({
  useIsFocused: () => mockFocused,
}));
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isExtension: false,
    isSupportDesktopBle: true,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: { getDeviceScanner: () => mockScanner },
}));
const mockGetDesktopBluetoothAvailability = jest.fn<
  Promise<string | null>,
  []
>();
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getDesktopBluetoothAvailability: () =>
        mockGetDesktopBluetoothAvailability(),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush }),
}));
jest.mock('../../../hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromptWebDeviceAccess', () => ({
  usePromptWebDeviceAccess: () => ({
    promptHidDeviceAccess: mockHidPermission,
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/avatarUtils', () => ({
  ThirdPartyWalletAvatarImages: { ledger: 'ledger' },
  getThirdPartyDeviceAvatarImage: () => 'ledger',
}));
jest.mock('../utils', () => ({
  getForceTransportType: jest.fn(),
  getThirdPartySearchTarget: (candidate?: {
    raw?: { searchTarget?: IThirdPartyHardwareSearchTarget };
  }) => candidate?.raw?.searchTarget,
  sortDevicesData: <T,>(devices: T[]) => devices,
}));
jest.mock('../../../components/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Button: ({
      children,
      onPress,
      disabled,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        { onClick: onPress, disabled, 'data-testid': testID },
        children,
      ),
    SegmentControl: ({
      options,
      onChange,
      value,
    }: {
      options: { value: string; label: string; testID: string }[];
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
              'data-testid': option.testID,
              'aria-pressed': value === option.value,
              onClick: () => onChange(option.value),
            },
            option.label,
          ),
        ),
      ),
    EVideoResizeMode: { COVER: 'cover' },
    Empty: ({
      title,
      description,
      buttonProps,
    }: {
      title?: string;
      description?: string;
      buttonProps?: { children?: ReactNode; onPress?: () => void };
    }) =>
      React.createElement(
        'div',
        { 'data-testid': 'desktop-ble-unavailable-empty' },
        React.createElement('div', null, title),
        React.createElement('div', null, description),
        buttonProps
          ? React.createElement(
              'button',
              { onClick: buttonProps.onPress },
              buttonProps.children,
            )
          : null,
      ),
    HeightTransition: Container,
    LottieView: () => null,
    Video: () => null,
    SizableText: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
    Toast: { error: jest.fn() },
  };
});
jest.mock('./ConnectionIndicator', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);
  return {
    ConnectionIndicator: Object.assign(Container, {
      Card: Container,
      Animation: Container,
      Content: Container,
      Title: Container,
      Footer: Container,
    }),
  };
});
jest.mock('../../../components/ListItem', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Item = ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) =>
    React.createElement(
      'button',
      { onClick: onPress, 'data-testid': testID },
      children,
    );
  return {
    ListItem: Object.assign(Item, {
      Text: ({ primary }: { primary?: string }) =>
        React.createElement('span', null, primary),
    }),
  };
});

function device(
  connectionType: 'usb' | 'ble',
  vendor = EHardwareVendor.ledger,
): SearchDevice {
  return {
    name: `${vendor === EHardwareVendor.ledger ? 'Ledger' : 'Trezor'} ${connectionType}`,
    connectId: `test-${connectionType}`,
    deviceId: null,
    uuid: '',
    deviceType: 'unknown',
    commType: 'bridge',
    raw: {
      connectionType,
      searchTarget: {
        searchTargetId: `test-${connectionType}`,
        vendor,
        kind: 'physical',
        connectionType,
      },
    },
  } as SearchDevice;
}

describe('Hardware onboarding transport tabs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocused = true;
    Object.assign(mockPlatform, {
      isNative: false,
      isExtension: false,
      isSupportDesktopBle: true,
    });
    mockScanner.stopScanAndWait.mockResolvedValue(undefined);
    mockGetDesktopBluetoothAvailability.mockResolvedValue(null);
  });
  afterEach(cleanup);

  it.each(['ble', 'usb'] as const)(
    'keeps Trezor %s results and allows one new scan after the last poll',
    async (transport) => {
      render(<TrezorConnectionFlow />);
      fireEvent.click(
        transport === 'ble'
          ? screen.getByText(ETranslations.global_bluetooth)
          : screen.getByTestId('trezor-start-connection'),
      );
      await waitFor(() =>
        expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1),
      );
      const [poll] = mockScanner.startDeviceScan.mock.calls[0];
      const target = device(transport, EHardwareVendor.trezor);
      act(() => {
        for (let i = 0; i < TREZOR_SCAN_MAX_TRY_COUNT; i += 1) {
          poll({ success: true, payload: [target] });
        }
      });
      expect(screen.getByText(`Trezor ${transport}`)).toBeTruthy();
      expect(
        screen.queryByText(
          transport === 'ble'
            ? ETranslations.trezor_ble_binding_searching__desc
            : `${ETranslations.onboarding_bluetooth_connect_help_text}...`,
        ),
      ).toBeNull();
      fireEvent.click(screen.getByTestId('trezor-start-connection'));
      await waitFor(() =>
        expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(2),
      );
      expect(screen.queryByText(`Trezor ${transport}`)).toBeNull();
    },
  );

  it.each(['bluetoothDisabledInApp', 'bluetoothTurnedOff', 'permissionDenied'])(
    'blocks BLE discovery and shows a prompt for %s',
    async (reason) => {
      mockGetDesktopBluetoothAvailability.mockResolvedValue(reason);
      render(<LedgerConnectionFlow />);

      fireEvent.click(
        screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
      );

      await waitFor(() =>
        expect(
          screen.getByTestId('desktop-ble-unavailable-empty'),
        ).toBeTruthy(),
      );
      expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
    },
  );

  it('uses USB by default and starts BLE discovery without HID permission on the BLE tab', async () => {
    render(<LedgerConnectionFlow />);
    expect(
      screen
        .getByTestId(OnboardingTestIDs.connectionFlowLedgerUsbTab)
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerStartBtn),
    );
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1),
    );
    expect(mockScanner.startDeviceScan.mock.calls[0][6]).toMatchObject({
      transportType: 'usb',
      discoveryMethod: 'searchDeviceTargets',
    });
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
    );
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(2),
    );
    expect(mockScanner.startDeviceScan.mock.calls[1][6]).toMatchObject({
      transportType: 'ble',
      waitForAllTransports: true,
    });
    expect(mockHidPermission).not.toHaveBeenCalled();
    expect(
      screen
        .getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab)
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('filters mixed results and hands the selected BLE target to wallet setup', async () => {
    render(<LedgerConnectionFlow />);
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
    );
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1),
    );
    act(() =>
      mockScanner.startDeviceScan.mock.calls[0][0]({
        success: true,
        payload: [device('usb'), device('ble')],
      }),
    );
    expect(screen.queryByText('Ledger usb')).toBeNull();
    expect(screen.getByText('Ledger ble')).toBeTruthy();
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerDeviceOption(0)),
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush.mock.calls[0][1]).toMatchObject({
      tabValue: EConnectDeviceChannel.bluetooth,
      deviceData: {
        searchTarget: { searchTargetId: 'test-ble', connectionType: 'ble' },
      },
    });
  });

  it('drains the previous scan and ignores its late results while switching tabs', async () => {
    render(<LedgerConnectionFlow />);
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerStartBtn),
    );
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1),
    );
    const oldCallback = mockScanner.startDeviceScan.mock.calls[0][0];
    let finishDrain: (() => void) | undefined;
    mockScanner.stopScanAndWait.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishDrain = resolve;
        }),
    );
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
    );
    act(() => oldCallback({ success: true, payload: [device('usb')] }));
    expect(screen.queryByText('Ledger usb')).toBeNull();
    expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishDrain?.();
    });
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(2),
    );
  });

  it('does not restart a pending scan after leaving the page', async () => {
    let finishDrain: (() => void) | undefined;
    mockScanner.stopScanAndWait.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishDrain = resolve;
        }),
    );
    const view = render(<LedgerConnectionFlow />);
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
    );
    await waitFor(() =>
      expect(mockScanner.stopScanAndWait).toHaveBeenCalledTimes(1),
    );
    mockFocused = false;
    view.rerender(<LedgerConnectionFlow />);
    await act(async () => {
      finishDrain?.();
    });
    expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
  });

  it('keeps native on BLE without exposing desktop tabs', async () => {
    Object.assign(mockPlatform, { isNative: true, isSupportDesktopBle: false });
    render(<LedgerConnectionFlow />);
    expect(
      screen.queryByTestId(OnboardingTestIDs.connectionFlowLedgerUsbTab),
    ).toBeNull();
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerStartBtn),
    );
    await waitFor(() =>
      expect(mockScanner.startDeviceScan).toHaveBeenCalledTimes(1),
    );
    expect(mockScanner.startDeviceScan.mock.calls[0][6]).toMatchObject({
      transportType: 'ble',
    });
    expect(mockHidPermission).not.toHaveBeenCalled();
  });

  it('keeps the extension USB permission gate and does not expose BLE', async () => {
    Object.assign(mockPlatform, {
      isExtension: true,
      isSupportDesktopBle: false,
    });
    mockHidPermission.mockResolvedValue(null);
    render(<LedgerConnectionFlow />);
    expect(
      screen.queryByTestId(OnboardingTestIDs.connectionFlowLedgerBleTab),
    ).toBeNull();
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.connectionFlowLedgerStartBtn),
    );
    await waitFor(() => expect(mockHidPermission).toHaveBeenCalledTimes(1));
    expect(mockScanner.startDeviceScan).not.toHaveBeenCalled();
  });
});
