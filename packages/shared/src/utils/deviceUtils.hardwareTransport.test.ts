import { EHardwareTransportType } from '@onekeyhq/shared/types';

import platformEnv from '../platformEnv';

import deviceUtils from './deviceUtils';

jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktopLinux: false,
    isNative: false,
    isSupportDesktopBle: true,
    isSupportWebUSB: true,
  },
}));

jest.mock('../hardware/instance', () => ({
  CoreSDKLoader: jest.fn(),
}));

describe('deviceUtils hardware transport policy', () => {
  const mockPlatformEnv = platformEnv as { isDesktopLinux: boolean };

  beforeEach(() => {
    mockPlatformEnv.isDesktopLinux = false;
  });

  it('returns WebUSB for desktop USB transport and migrates legacy bridge settings', () => {
    mockPlatformEnv.isDesktopLinux = true;

    expect(deviceUtils.getDesktopUsbTransportType()).toBe(
      EHardwareTransportType.WEBUSB,
    );
    expect(
      deviceUtils.normalizeHardwareTransportTypeForPlatform({
        transportType: 'bridge' as EHardwareTransportType,
      }),
    ).toBe(EHardwareTransportType.WEBUSB);
  });

  it('returns WebUSB on non-Linux desktop platforms', () => {
    expect(deviceUtils.getDesktopUsbTransportType()).toBe(
      EHardwareTransportType.WEBUSB,
    );
  });

  it('uses WebUSB for Protocol V2 USB traffic', () => {
    expect(
      deviceUtils.getDesktopUsbTransportType({
        connectProtocol: 'V2',
      }),
    ).toBe(EHardwareTransportType.WEBUSB);
    expect(
      deviceUtils.normalizeHardwareTransportTypeForPlatform({
        transportType: 'bridge' as EHardwareTransportType,
        connectProtocol: 'V2',
      }),
    ).toBe(EHardwareTransportType.WEBUSB);
  });
});
