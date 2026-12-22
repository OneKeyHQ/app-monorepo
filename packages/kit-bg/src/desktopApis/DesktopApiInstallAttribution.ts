import {
  getDesktopPendingInstallAttribution,
  markDesktopInstallAttributionDelivered,
  markDesktopInstallAttributionReset,
} from '@onekeyhq/desktop/app/libs/installAttribution';
import type { IDesktopPendingInstallAttribution } from '@onekeyhq/desktop/app/libs/installAttribution';

import type { IDesktopApi } from './instance/IDesktopApi';

class DesktopApiInstallAttribution {
  constructor({ desktopApi }: { desktopApi: IDesktopApi }) {
    this.desktopApi = desktopApi;
  }

  desktopApi: IDesktopApi;

  async getPendingAttribution(): Promise<IDesktopPendingInstallAttribution | null> {
    return getDesktopPendingInstallAttribution();
  }

  async markAttributionDelivered(insertId: string): Promise<boolean> {
    return markDesktopInstallAttributionDelivered(insertId);
  }

  async markReset(): Promise<boolean> {
    return markDesktopInstallAttributionReset();
  }
}

export default DesktopApiInstallAttribution;
