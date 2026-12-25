import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

// Only the desktop app has these shortcuts.
export const closeWindowsThen = async (_goOn: () => void) => {};

export const runShortcut = (_event: EShortcutEvents) => {};
