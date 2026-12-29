import type { Session } from 'electron';

type IOverlaySessionLike = Pick<
  Session,
  | 'setPermissionCheckHandler'
  | 'setPermissionRequestHandler'
  | 'setDevicePermissionHandler'
  | 'removeAllListeners'
  | 'on'
>;

type IWebviewSessionDownloadTarget = Pick<
  Session,
  'setDevicePermissionHandler' | 'removeAllListeners' | 'on'
>;

export function configureOverlaySessionPermissions(
  overlaySession: IOverlaySessionLike,
): void {
  overlaySession.setPermissionCheckHandler(() => false);
  overlaySession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => {
      callback(false);
    },
  );
  overlaySession.setDevicePermissionHandler(() => false);
  // Block all file downloads initiated from untrusted notification/deeplink
  // overlay pages to prevent drive-by downloads. Clear prior listeners first
  // so MAS soft restarts do not stack duplicate handlers on the persistent session.
  overlaySession.removeAllListeners('will-download');
  overlaySession.on('will-download', (event) => {
    event.preventDefault();
  });
}

export function configureWebviewSessionDeviceAndDownloadPolicy({
  webviewSession,
  onAutomaticDownloadBlocked,
}: {
  webviewSession: IWebviewSessionDownloadTarget;
  onAutomaticDownloadBlocked?: () => void;
}): void {
  // Deny direct WebUSB / WebHID / WebSerial device access from DApp webviews
  // so pages cannot bypass background hardware-wallet services.
  webviewSession.setDevicePermissionHandler(() => false);
  // Require Electron's user gesture for the download itself.
  webviewSession.removeAllListeners('will-download');
  webviewSession.on('will-download', (event, item) => {
    if (!item.hasUserGesture()) {
      event.preventDefault();
      onAutomaticDownloadBlocked?.();
    }
  });
}
