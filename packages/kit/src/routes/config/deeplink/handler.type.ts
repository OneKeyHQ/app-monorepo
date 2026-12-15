import type { IDesktopOpenUrlEventData } from '@onekeyhq/desktop/app/libs/deepLinkHandler';

export type IRegisterHandler = (
  handler: (data: IDesktopOpenUrlEventData) => void | Promise<void>,
) => void;
