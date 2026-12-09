import type { IHwQrWalletWithDevice } from '../../types/account';
import type { EHardwareVendor } from '../../types/device';

export enum ETabDeviceManagementRoutes {
  GuideModal = 'GuideModal',
  DeviceList = 'DeviceList',
  DeviceDetail = 'DeviceDetail',
  DeviceAuthenticator = 'DeviceAuthenticator',
  BuyOneKeyHardwareWallet = 'BuyOneKeyHardwareWallet',
  HardwareTroubleshooting = 'HardwareTroubleshooting',
}

export type ITabDeviceManagementParamList = {
  [ETabDeviceManagementRoutes.GuideModal]: undefined;
  [ETabDeviceManagementRoutes.DeviceList]: undefined;
  [ETabDeviceManagementRoutes.DeviceDetail]: {
    walletId: string;
    initialDeviceVendor?: EHardwareVendor;
  };
  [ETabDeviceManagementRoutes.DeviceAuthenticator]: {
    walletId: string;
    connectId: string;
    deviceName?: string;
    deviceType?: string;
    deviceColor?: string;
  };
  [ETabDeviceManagementRoutes.BuyOneKeyHardwareWallet]: undefined;
  [ETabDeviceManagementRoutes.HardwareTroubleshooting]: {
    walletWithDevice: IHwQrWalletWithDevice;
  };
};
