import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { LOG_ARCHIVE_LOAD_ERROR_NAME } from '@onekeyhq/shared/src/logger/logArchiveLoadError';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';

const LOG_ARCHIVE_LOAD_TIMEOUT_MS = 30_000;

const createLoadError = (message: string) =>
  Object.assign(new OneKeyLocalError(message), {
    name: LOG_ARCHIVE_LOAD_ERROR_NAME,
  });

/** Web only: the other platforms do not fetch this code over the network. */
export async function loadLogArchive() {
  const loaded = await resolveBeforeTimeout(
    import('./createLogArchive'),
    LOG_ARCHIVE_LOAD_TIMEOUT_MS,
  ).catch((error: unknown) => {
    throw createLoadError(
      error instanceof Error ? error.message : String(error),
    );
  });
  if (!loaded) throw createLoadError('Loading the log export code timed out');
  return loaded;
}
