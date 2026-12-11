import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';

import type {
  IElectronUpdateListeners,
  IUpdateDownloadedEvent,
  IUpdateProgressUpdate,
} from './type';

export const electronUpdateListeners: IElectronUpdateListeners = {
  onProgressUpdate: (callback: (params: IUpdateProgressUpdate) => void) => {
    return globalThis.desktopApi.on(
      ipcMessageKeys.UPDATE_DOWNLOADING,
      callback,
    );
  },
  onDownloaded: (callback: (params: IUpdateDownloadedEvent) => void) => {
    return globalThis.desktopApi.on(ipcMessageKeys.UPDATE_DOWNLOADED, callback);
  },
  onUpdateError: (callback: (params: { message: string }) => void) => {
    return globalThis.desktopApi.on(ipcMessageKeys.UPDATE_ERROR, callback);
  },
};
