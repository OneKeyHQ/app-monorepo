import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { LOG_ARCHIVE_LOAD_ERROR_NAME } from '@onekeyhq/shared/src/logger/logArchiveLoadError';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';

const LOG_ARCHIVE_LOAD_TIMEOUT_MS = 30_000;

const createLoadError = (message: string) =>
  Object.assign(new OneKeyLocalError(message), {
    name: LOG_ARCHIVE_LOAD_ERROR_NAME,
  });

// While a request hangs, the bundler hands out that same load to every new
// import, for minutes. The code from a new address completes that load. The new
// script replaces the hanging one, and stays until the load has ended to mark it.
async function importLogArchive() {
  const hanging = document.querySelector<HTMLScriptElement>(
    'script[src*="/log-archive."]',
  );
  const loading = import(
    /* webpackChunkName: "log-archive" */ './createLogArchive'
  );
  if (!hanging) return loading;
  const script = document.createElement('script');
  script.src = `${hanging.src.split('?')[0]}?again=${Date.now()}`;
  script.integrity = hanging.integrity;
  script.crossOrigin = hanging.crossOrigin;
  const failed = new Promise<never>((_resolve, reject) => {
    script.onerror = () =>
      reject(new OneKeyLocalError(`Loading ${script.src} failed`));
  });
  hanging.replaceWith(script);
  const removeScript = () => script.remove();
  loading.then(removeScript, removeScript);
  return Promise.race([loading, failed]);
}

/** Web only: the other platforms do not fetch this code over the network. */
export async function loadLogArchive() {
  const loaded = await resolveBeforeTimeout(
    importLogArchive(),
    LOG_ARCHIVE_LOAD_TIMEOUT_MS,
  ).catch((error: unknown) => {
    throw createLoadError(
      error instanceof Error ? error.message : String(error),
    );
  });
  if (!loaded) throw createLoadError('Loading the log export code timed out');
  return loaded;
}
