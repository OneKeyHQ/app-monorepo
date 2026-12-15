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
import { ETranslationsMock } from '@onekeyhq/shared/src/locale/enum/translationsMock';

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
  const canRestoreBackup = !dismiss && fault.category === 'backup-confirmation';
  const [retryFailed, setRetryFailed] = useState(false);
  const [reloading, setReloading] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    // The top layer remains interactive when the wallet lock inerts the
    // renderer root. The dialog itself must stay inside that root.
    dialog?.showModal();
    return () => {
      dialog?.close();
      clearTimeout(timerRef.current);
    };
  }, []);

  let title: ETranslationsMock;
  let description = ETranslationsMock.desktop_indexeddb_recovery__desc;
  if (fault.category === 'backup-confirmation') {
    title = ETranslationsMock.desktop_indexeddb_backup_confirmation__title;
    description = ETranslationsMock.desktop_indexeddb_backup_confirmation__desc;
  } else if (fault.phase === 'read') {
    title = ETranslationsMock.desktop_indexeddb_read_error__title;
  } else {
    title = ETranslationsMock.desktop_indexeddb_open_error__title;
  }

  const retry = () => {
    const fail = (error: unknown) => {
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
      timerRef.current = setTimeout(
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
    try {
      const restored =
        await backgroundApiProxy.serviceDBBackup.forceRestoreFromLocalBackup();
      if (restored) {
        timerRef.current = setTimeout(() => {
          reportDesktopIndexedDbFault(
            'desktop-profile',
            'reload',
            new DOMException('Desktop profile did not reload', 'TimeoutError'),
          );
          setRestoreFailed(true);
          setRestoring(false);
          setConfirmingBackup(false);
        }, RELOAD_TIMEOUT_MS);
        return;
      }
    } catch {
      // Keep the wallet behind the startup gate after a failed restore.
    } finally {
      restoringBackup.current = false;
    }
    setRestoreFailed(true);
    setRestoring(false);
    setConfirmingBackup(false);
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
        : intl.formatMessage({ id: description, defaultMessage: description });
  }
  return (
    <dialog
      ref={dialogRef}
      data-testid="desktop-indexeddb-recovery"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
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
        {confirmingBackup
          ? backupCopy.title
          : intl.formatMessage({ id: title, defaultMessage: title })}
      </h2>
      <p id={descriptionId} style={{ lineHeight: 1.5, marginBottom: 20 }}>
        {recoveryDescription}
      </p>
      {restoreFailed ? <p role="status">{backupCopy.error}</p> : null}
      {retryFailed ? (
        <p role="status">
          {intl.formatMessage({
            id: ETranslationsMock.desktop_indexeddb_retry_failed__desc,
            defaultMessage:
              ETranslationsMock.desktop_indexeddb_retry_failed__desc,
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
            <button type="button" onClick={retry} disabled={reloading}>
              {intl.formatMessage({
                id: ETranslations.global_retry,
                defaultMessage: 'Retry',
              })}
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
