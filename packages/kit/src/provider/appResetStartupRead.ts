// The startup gate has to read the reset marker the way the background does,
// before the background service can answer.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { readAppResetMarker } from '@onekeyhq/kit-bg/src/services/appResetState';

/**
 * What the reset control store says, read without the background service.
 * - `clear`: it holds no reset marker, so no reset is waiting for a decision.
 * - `check`: it holds a marker, or it could not be read. Only the background
 *   service can tell what that means.
 */
export type IAppResetStartupRead = 'clear' | 'check';

async function readControlStore(): Promise<IAppResetStartupRead> {
  try {
    return (await readAppResetMarker()) ? 'check' : 'clear';
  } catch {
    return 'check';
  }
}

// The first mount's read starts while the bundle is still being evaluated, so
// its answer is normally in before React renders the gate: on web, desktop and
// the extension the IndexedDB request runs alongside the rest of startup, and
// on native MMKV answers within the same task.
const initialRead = readControlStore();
let startupRead: Promise<IAppResetStartupRead> | undefined = initialRead;
let startupResult: IAppResetStartupRead | undefined;
void initialRead.then((result) => {
  if (startupRead === initialRead) startupResult = result;
});

/** The answer of the startup read if it is already in. Never waits. */
export function peekAppResetStartupRead(): IAppResetStartupRead | undefined {
  return startupResult;
}

/**
 * The read one mount of the startup gate decides from. The first mount takes
 * the read started at module load. A later mount is not app startup any more,
 * so it reads the store again instead of reusing that answer.
 */
export function takeAppResetStartupRead(): Promise<IAppResetStartupRead> {
  const read = startupRead ?? readControlStore();
  startupRead = undefined;
  startupResult = undefined;
  return read;
}
