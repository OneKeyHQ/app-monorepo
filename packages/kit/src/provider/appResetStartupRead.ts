import { readAppResetStartupMarker } from '@onekeyhq/kit-bg/src/apis/appResetStartupMarker';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

/**
 * What the reset control store says, read without the background service.
 * - `clear`: it holds no reset marker, so no reset is waiting for a decision.
 * - `check`: it holds a marker, or it could not be read. Only the background
 *   service can tell what that means.
 */
export type IAppResetStartupRead = 'clear' | 'check';

// Only the kind of failure is logged: the message of a parse error can quote
// the stored value.
function describeReadFailure(error: unknown) {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return `name=${typeof name === 'string' ? name : 'unknown'} code=${
    typeof code === 'string' || typeof code === 'number' ? code : 'none'
  }`;
}

async function readControlStore(): Promise<IAppResetStartupRead> {
  try {
    return (await readAppResetStartupMarker()) ? 'check' : 'clear';
  } catch (error) {
    defaultLogger.app.error.log(
      `[AppResetStartupGate] control store read failed: ${describeReadFailure(error)}`,
    );
    return 'check';
  }
}

// Only native decides from a read taken before the gate mounts. There this
// process is the store's only writer and a reset starts from the mounted app,
// so the answer cannot change in between, and MMKV gives it within the task
// that loads this module. Elsewhere other pages share the store (web tabs,
// extension pages) and can start a reset at any time, so the gate reads the
// store when it mounts.
const initialRead = platformEnv.isNative ? readControlStore() : undefined;
let startupRead = initialRead;
let startupResult: IAppResetStartupRead | undefined;
void initialRead?.then((result) => {
  if (startupRead === initialRead) startupResult = result;
});

/** The answer of the read taken at module load if it is in. Never waits. */
export function peekAppResetStartupRead(): IAppResetStartupRead | undefined {
  return startupResult;
}

/**
 * The read one mount of the startup gate decides from: a read of the store
 * made now, except for the first mount on native, which takes the read started
 * at module load. A later mount is not app startup any more, so it never
 * reuses that answer.
 */
export function takeAppResetStartupRead(): Promise<IAppResetStartupRead> {
  const read = startupRead ?? readControlStore();
  startupRead = undefined;
  startupResult = undefined;
  return read;
}
