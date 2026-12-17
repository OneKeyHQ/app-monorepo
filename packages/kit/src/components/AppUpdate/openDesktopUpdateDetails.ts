import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import type { ETranslations } from '@onekeyhq/shared/src/locale';

export type IOpenDesktopUpdateDetailsOptions = {
  formatMessage: (descriptor: { id: ETranslations }) => string;
  isLocked?: boolean;
  source?: 'menu' | 'preview' | 'foreground' | 'download-verify' | 'download';
  onlyIfHostUnavailable?: boolean;
  canPresent?: () => Promise<boolean>;
  /**
   * When triggered from a confirmation dialog's `onConfirm`, the closing dialog
   * may still sit in `overlayStore` for one tick. Waiting briefly lets the
   * header capsule claim the request instead of unnecessarily falling back to a
   * centered details dialog.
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
