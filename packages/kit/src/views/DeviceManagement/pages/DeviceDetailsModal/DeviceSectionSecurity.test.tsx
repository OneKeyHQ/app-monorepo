/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, waitFor } from '@testing-library/react';

import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { DeviceManagementTestIDs } from '../../testIDs';

import DeviceSectionSecurity from './DeviceSectionSecurity';

const mockChangePin = jest.fn<
  Promise<void>,
  [{ walletId: string; connectId?: string; remove: boolean }]
>();
const mockPushToAuthenticator = jest.fn();
let mockDevice: { deviceType?: string } | undefined;
const mockGetWalletWithDevice = jest.fn<
  Promise<{
    wallet: { id: string; name?: string };
    device: {
      vendor: EHardwareVendor;
      connectId: string;
      bleConnectId?: string;
      deviceType?: string;
      name?: string;
      uuid?: string;
    };
  }>,
  []
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      changePin: (...args: Parameters<typeof mockChangePin>) =>
        mockChangePin(...args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/deviceDetails', () => ({
  useDeviceAtom: () => [mockDevice],
  useDeviceMetaStaticAtom: () => [{ serialNo: 'P2D33J0005D' }],
  useDeviceDetailsActions: () => ({
    getWalletWithDevice: () => mockGetWalletWithDevice(),
  }),
}));
jest.mock('../../hooks/useDeviceManagerNavigation', () => ({
  useDeviceManagerNavigation: () => ({
    pushToAuthenticator: (...args: unknown[]) =>
      mockPushToAuthenticator(...args),
  }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    title,
    onPress,
    testID,
  }: {
    title: string;
    onPress: () => void;
    testID: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
    </button>
  ),
}));
jest.mock('../ListItemGroup', () => ({
  ListItemGroup: ({ children }: { children: ReactNode }) => children,
}));

describe('device change PIN entry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDevice = undefined;
  });

  it.each([
    [EHardwareVendor.trezor, ''],
    [EHardwareVendor.trezor, 'legacy-locator'],
    [EHardwareVendor.onekey, 'onekey-locator'],
  ])(
    'routes %s with locator "%s" using its wallet identity',
    async (vendor, connectId) => {
      mockGetWalletWithDevice.mockResolvedValue({
        wallet: { id: 'hw-current' },
        device: { vendor, connectId, bleConnectId: 'saved-ble' },
      });
      const { getByTestId } = render(<DeviceSectionSecurity />);
      fireEvent.click(getByTestId(DeviceManagementTestIDs.changePinItem));
      await waitFor(() =>
        expect(mockChangePin).toHaveBeenCalledWith({
          walletId: 'hw-current',
          connectId,
          remove: false,
        }),
      );
    },
  );

  it('preserves the OneKey empty-locator guard', async () => {
    mockGetWalletWithDevice.mockResolvedValue({
      wallet: { id: 'hw-current' },
      device: { vendor: EHardwareVendor.onekey, connectId: '' },
    });
    const { getByTestId } = render(<DeviceSectionSecurity />);
    fireEvent.click(getByTestId(DeviceManagementTestIDs.changePinItem));
    await waitFor(() =>
      expect(mockGetWalletWithDevice).toHaveBeenCalledTimes(1),
    );
    expect(mockChangePin).not.toHaveBeenCalled();
  });

  it('renders Authenticator inside Security section for Protocol V2 devices only', async () => {
    mockDevice = { deviceType: 'classic1s' };
    const { queryByTestId, rerender } = render(<DeviceSectionSecurity />);
    expect(queryByTestId(DeviceManagementTestIDs.authenticatorItem)).toBeNull();

    mockDevice = { deviceType: 'pro2' };
    mockGetWalletWithDevice.mockResolvedValue({
      wallet: { id: 'hw-pro2', name: 'My Pro 2' },
      device: {
        vendor: EHardwareVendor.onekey,
        connectId: 'P2D33J0005D',
        deviceType: 'pro2',
      },
    });
    rerender(<DeviceSectionSecurity />);
    const authBtn = queryByTestId(DeviceManagementTestIDs.authenticatorItem);
    expect(authBtn).not.toBeNull();
    if (authBtn) {
      fireEvent.click(authBtn);
    }
    await waitFor(() =>
      expect(mockPushToAuthenticator).toHaveBeenCalledWith({
        walletId: 'hw-pro2',
        connectId: 'P2D33J0005D',
        deviceName: 'My Pro 2',
        deviceType: 'pro2',
        deviceColor: 'Orange',
      }),
    );
  });
});
