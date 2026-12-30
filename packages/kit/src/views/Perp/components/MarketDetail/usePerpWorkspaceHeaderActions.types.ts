import type { ReactNode } from 'react';

export interface IPerpWorkspaceHeaderActions {
  /** Goes at the end of the header row. */
  slot: ReactNode;
  /** The chart's way to put its actions in the slot. */
  renderActions: ((actions: ReactNode) => ReactNode) | null;
}
