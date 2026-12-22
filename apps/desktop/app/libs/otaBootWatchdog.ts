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
  let finished = false;
  let waiting = false;
  let nextDocumentId = 0;
  let documentId: number | undefined;
  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    if (enabled) {
      deadline = performance.now() + remaining;
      timer = setTimeout(() => {
        timer = undefined;
        finished = true;
        documentId = undefined;
        onTimeout();
      }, remaining);
    }
  };
  const invalidateDocument = () => {
    documentId = undefined;
    if (waiting) {
      waiting = false;
      arm();
    }
  };

  return {
    beginDocument() {
      if (finished) return;
      invalidateDocument();
      if (succeeded) {
        succeeded = false;
        remaining = OTA_BOOT_TIMEOUT_MS;
      }
      if (timer === undefined) arm();
    },
    invalidateDocument() {
      if (!finished) invalidateDocument();
    },
    stop() {
      finished = true;
      waiting = false;
      documentId = undefined;
      clearTimer();
    },
    connectDocument() {
      if (finished) return undefined;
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
        remaining = Math.max(0, deadline - performance.now());
        clearTimer();
      } else {
        arm();
      }
    },
    markSucceeded(id: unknown) {
      if (documentId === undefined || id !== documentId || succeeded)
        return false;
      succeeded = true;
      waiting = false;
      clearTimer();
      return true;
    },
    hasSucceeded: () => succeeded,
  };
}
