import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  type IDesktopIndexedDbFault,
  dismissDesktopIndexedDbRuntimeFault,
  getDesktopIndexedDbRecoveryFault,
  getDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbFault,
  subscribeDesktopIndexedDbRecovery,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useDesktopRecoveryIntl } from '../../desktopRecoveryLocale';

import { getLocalBackupRestoreCopy } from './localBackupRestoreCopy';
import { reloadDesktopProfile } from './reloadProfile';

const RELOAD_TIMEOUT_MS = 5000;

export function DesktopIndexedDbRecovery() {
  const fault = useSyncExternalStore(
    subscribeDesktopIndexedDbRecovery,
    getDesktopIndexedDbRecoveryFault,
    getDesktopIndexedDbRecoveryFault,
  );
  const startupFault = useSyncExternalStore(
    subscribeDesktopIndexedDbRecovery,
    getDesktopIndexedDbStartupFault,
    getDesktopIndexedDbStartupFault,
  );
  if (!fault) return null;
  return (
    <RecoveryDialog
      key={JSON.stringify(fault)}
      fault={fault}
      dismiss={
        startupFault
          ? undefined
          : () => dismissDesktopIndexedDbRuntimeFault(fault)
      }
    />
  );
}

function RecoveryDialog({
  fault,
  dismiss,
}: {
  fault: IDesktopIndexedDbFault;
  dismiss: (() => void) | undefined;
}) {
  const intl = useDesktopRecoveryIntl();
  const backupCopy = getLocalBackupRestoreCopy(intl.locale);
  const [confirmingBackup, setConfirmingBackup] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const restoringBackup = useRef(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreTimedOut, setRestoreTimedOut] = useState(false);
  const canRestoreBackup = !dismiss && fault.category === 'backup-confirmation';
  const [retryFailed, setRetryFailed] = useState(false);
  const [reloading, setReloading] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const restoreTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const restartTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    mounted.current = true;
    const dialog = dialogRef.current;
    // The top layer remains interactive when the wallet lock inerts the
    // renderer root. The dialog itself must stay inside that root.
    dialog?.showModal();
    return () => {
      mounted.current = false;
      dialog?.close();
      clearTimeout(restoreTimer.current);
      clearTimeout(restartTimer.current);
      clearTimeout(reloadTimer.current);
    };
  }, []);

  let title: { id: ETranslations; defaultMessage: string };
  let description = {
    id: ETranslations.desktop_indexeddb_recovery__desc,
    defaultMessage:
      'Click Retry to reload OneKey. If that doesn’t work, quit the app. Contact support before resetting OneKey or restoring your wallet.',
  };
  if (fault.category === 'backup-confirmation') {
    title = {
      id: ETranslations.desktop_indexeddb_backup_confirmation__title,
      defaultMessage: 'Wallet backup found on this device',
    };
    description = {
      id: ETranslations.desktop_indexeddb_backup_confirmation__desc,
      defaultMessage:
        'We couldn’t verify that this backup belongs to your current wallet. Don’t delete your data. Contact support before restoring the backup.',
    };
  } else if (fault.phase === 'read') {
    title = {
      id: ETranslations.desktop_indexeddb_read_error__title,
      defaultMessage: 'Some data couldn’t be read',
    };
  } else {
    title = {
      id: ETranslations.desktop_indexeddb_open_error__title,
      defaultMessage: 'OneKey couldn’t access local data',
    };
  }

  const retry = () => {
    if (reloadTimer.current !== undefined) return;
    const fail = (error: unknown) => {
      reloadTimer.current = undefined;
      reportDesktopIndexedDbFault('desktop-profile', 'reload', error);
      setReloading(false);
      setRetryFailed(true);
    };
    setRetryFailed(false);
    setReloading(true);
    try {
      // This reloads the current webContents and storage partition directly.
      // A missing main-process bridge cannot turn Retry into a silent no-op.
      reloadDesktopProfile();
      reloadTimer.current = setTimeout(
        () =>
          fail(
            new DOMException('Desktop profile did not reload', 'TimeoutError'),
          ),
        RELOAD_TIMEOUT_MS,
      );
    } catch (error) {
      fail(error);
    }
  };

  const restore = async () => {
    if (!confirmingBackup || restoring || restoringBackup.current) return;
    restoringBackup.current = true;
    setRestoring(true);
    setRestoreFailed(false);
    setRestoreTimedOut(false);
    restoreTimer.current = setTimeout(() => {
      reportDesktopIndexedDbFault(
        'desktop-profile',
        'backup-restore-request',
        new DOMException(
          'Desktop backup restore is still pending',
          'TimeoutError',
        ),
      );
      setRestoreTimedOut(true);
    }, RELOAD_TIMEOUT_MS);
    let restored = false;
    try {
      restored =
        await backgroundApiProxy.serviceDBBackup.forceRestoreFromLocalBackup();
    } catch {
      // Keep the wallet behind the startup gate after a failed restore.
    } finally {
      clearTimeout(restoreTimer.current);
      restoringBackup.current = false;
    }
    if (!mounted.current) return;
    const failRestore = () => {
      setRestoreFailed(true);
      setRestoring(false);
      setConfirmingBackup(false);
    };
    if (restored) {
      restartTimer.current = setTimeout(() => {
        reportDesktopIndexedDbFault(
          'desktop-profile',
          'reload',
          new DOMException('Desktop profile did not reload', 'TimeoutError'),
        );
        failRestore();
      }, RELOAD_TIMEOUT_MS);
    } else {
      failRestore();
    }
  };
  let recoveryDescription = backupCopy.description;
  if (!confirmingBackup) {
    recoveryDescription =
      fault.category === 'version'
        ? intl.formatMessage({
            id: ETranslations.database_read_error_update_app__msg,
            defaultMessage:
              'Database read error. Please make sure you are using the latest version of the app.',
          })
        : intl.formatMessage(description);
  }
  return (
    <dialog
      ref={dialogRef}
      data-testid="desktop-indexeddb-recovery"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={({ currentTarget: dialog }) => {
        if (!dismiss && mounted.current && dialog.isConnected && !dialog.open) {
          dialog.showModal();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (confirmingBackup) {
          if (!restoring) setConfirmingBackup(false);
        } else {
          dismiss?.();
        }
      }}
      style={{
        width: 'min(100% - 32px, 440px)',
        border: '1px solid GrayText',
        borderRadius: 16,
        padding: 24,
        colorScheme: 'light dark',
        color: 'CanvasText',
        backgroundColor: 'Canvas',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <h2 id={titleId} style={{ margin: 0, fontSize: 20 }}>
        {confirmingBackup ? backupCopy.title : intl.formatMessage(title)}
      </h2>
      <p id={descriptionId} style={{ lineHeight: 1.5, marginBottom: 20 }}>
        {recoveryDescription}
      </p>
      {restoreFailed ? <p role="status">{backupCopy.error}</p> : null}
      {retryFailed ? (
        <p role="status">
          {intl.formatMessage({
            id: ETranslations.desktop_indexeddb_retry_failed__desc,
            defaultMessage:
              'OneKey couldn’t reload. Quit and reopen the app. If it still won’t load, contact support.',
          })}
        </p>
      ) : null}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        {confirmingBackup ? (
          <>
            <button
              type="button"
              disabled={restoring}
              onClick={() => setConfirmingBackup(false)}
            >
              {intl.formatMessage({
                id: ETranslations.global_cancel,
                defaultMessage: 'Cancel',
              })}
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => void restore()}
            >
              {backupCopy.confirm}
            </button>
          </>
        ) : (
          <>
            {dismiss ? (
              <button type="button" onClick={dismiss}>
                {intl.formatMessage({
                  id: ETranslations.global_close,
                  defaultMessage: 'Close',
                })}
              </button>
            ) : null}
            {canRestoreBackup ? (
              <button
                type="button"
                disabled={reloading}
                onClick={() => setConfirmingBackup(true)}
              >
                {backupCopy.button}
              </button>
            ) : null}
          </>
        )}
        {!confirmingBackup || restoreTimedOut ? (
          <button type="button" onClick={retry} disabled={reloading}>
            {intl.formatMessage({
              id: ETranslations.global_retry,
              defaultMessage: 'Retry',
            })}
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
