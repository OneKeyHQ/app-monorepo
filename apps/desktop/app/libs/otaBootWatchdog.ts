export const OTA_BOOT_TIMEOUT_MS = 120_000;

export function createOtaBootWatchdog({
  enabled,
  onTimeout,
}: {
  enabled: boolean;
  onTimeout: () => void;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline = 0;
  let remaining = OTA_BOOT_TIMEOUT_MS;
  let succeeded = false;
  let waiting = false;
  let nextDocumentId = 0;
  let documentId: number | undefined;
  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    clearTimer();
    if (enabled) {
      deadline = Date.now() + remaining;
      timer = setTimeout(onTimeout, remaining);
    }
  };

  return {
    beginDocument() {
      documentId = undefined;
      succeeded = false;
      waiting = false;
      remaining = OTA_BOOT_TIMEOUT_MS;
      arm();
    },
    stop() {
      documentId = undefined;
      clearTimer();
    },
    connectDocument() {
      if (documentId === undefined) {
        nextDocumentId += 1;
        documentId = nextDocumentId;
      }
      return documentId;
    },
    setResetPromptWaiting(id: unknown, nextWaiting: unknown) {
      if (
        documentId === undefined ||
        id !== documentId ||
        typeof nextWaiting !== 'boolean' ||
        succeeded ||
        waiting === nextWaiting
      ) {
        return;
      }
      waiting = nextWaiting;
      if (waiting) {
        remaining = Math.max(0, deadline - Date.now());
        clearTimer();
      } else {
        arm();
      }
    },
    markSucceeded(id: unknown) {
      if (documentId === undefined || id !== documentId) return false;
      succeeded = true;
      clearTimer();
      return true;
    },
    hasSucceeded: () => succeeded,
  };
}
