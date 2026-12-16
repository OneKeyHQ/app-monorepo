import desktopApiProxy from '@onekeyhq/kit-bg/src/desktopApis/instance/desktopApiProxy';
import { registerDesktopSystemInfoProbe } from '@onekeyhq/shared/src/appDeviceInfo/desktopSystemInfoProbe';

import { isTrayRenderer } from './isTrayRenderer';

if (!isTrayRenderer()) {
  registerDesktopSystemInfoProbe(() => desktopApiProxy.system.getSystemInfo());
}
