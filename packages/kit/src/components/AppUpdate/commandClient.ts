import {
  connectCommands,
  runFromSnapshot as runLocal,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

// The BG host chooses the next Action. UI callbacks never cross the bridge.
export const { runFromSnapshot, runCommand, runCommandResult, subcommand } =
  connectCommands(
    (message) => backgroundApiProxy.serviceAppUpdate.runUpdateStep(message),
    () => generateUUID(),
    true,
  );

// window.open needs the original click on single-runtime Desktop and Web.
export const runStoreCommand =
  platformEnv.isNative || platformEnv.isExtension ? runFromSnapshot : runLocal;
