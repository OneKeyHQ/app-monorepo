import type { IDesktopOpenUrlEventData } from '@onekeyhq/desktop/app/libs/deepLinkHandler';

export type IRegisterHandler = (
  handler: (
    data: IDesktopOpenUrlEventData,
    isCurrentDelivery?: () => boolean,
  ) => void | Promise<void>,
) => void;
