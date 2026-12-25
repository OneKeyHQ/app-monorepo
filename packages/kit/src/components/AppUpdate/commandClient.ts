import { connectCommands } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

// The BG host chooses the next Action. UI callbacks never cross the bridge.
export const { runFromSnapshot, runCommand, runCommandResult, subcommand } =
  connectCommands(
    (message) => backgroundApiProxy.serviceAppUpdate.runUpdateStep(message),
    () => generateUUID(),
    true,
  );
