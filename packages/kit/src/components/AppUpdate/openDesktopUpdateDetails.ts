import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import type { ETranslations } from '@onekeyhq/shared/src/locale';

export type IOpenDesktopUpdateDetailsOptions = {
  formatMessage: (descriptor: { id: ETranslations }) => string;
  isLocked?: boolean;
  source?: 'menu' | 'preview' | 'foreground' | 'download-verify' | 'download';
  onlyIfHostUnavailable?: boolean;
  canPresent?: () => Promise<boolean>;
  /**
   * Retry a covered header once after the closing dialog or navigation modal
   * has had time to leave the screen.
   */
  waitForOverlayExit?: boolean;
};

export function openDesktopUpdateDetails(
  _target: IAppUpdateInfo,
  _options: IOpenDesktopUpdateDetailsOptions,
): Promise<boolean> {
  return Promise.resolve(false);
}

export function closeDesktopUpdateDetails(): Promise<void> {
  return Promise.resolve();
}

export function isDesktopUpdateDetailsOpen(): boolean {
  return false;
}

export function isDesktopUpdatePreviewBlocked(): Promise<boolean> {
  return Promise.resolve(true);
}

export function openUpdatePreviewLink(
  _formatMessage: IOpenDesktopUpdateDetailsOptions['formatMessage'],
  preview: () => void,
): Promise<void> {
  preview();
  return Promise.resolve();
}
