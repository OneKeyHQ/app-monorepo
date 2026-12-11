import type { CoreApi } from '@onekeyfe/hd-core';

export type IMockHardwareSDKFactory = () => Promise<CoreApi>;

let registeredMockHardwareSDKFactory: IMockHardwareSDKFactory | undefined;

export function registerMockHardwareSDKFactory(
  factory: IMockHardwareSDKFactory,
): void {
  registeredMockHardwareSDKFactory = factory;
}

export function getMockHardwareSDKFactory():
  | IMockHardwareSDKFactory
  | undefined {
  return registeredMockHardwareSDKFactory;
}
