import type { IElectronUpdateListeners } from './type';

export const electronUpdateListeners = {
  onProgressUpdate: () => {},
  onDownloaded: () => {},
  onUpdateError: () => {},
} as IElectronUpdateListeners;
