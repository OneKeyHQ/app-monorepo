import type { IPerpWorkspaceHeaderActions } from './usePerpWorkspaceHeaderActions.types';

// Native charts use the mobile controls, which keep their actions in place.
export function usePerpWorkspaceHeaderActions(_props: {
  isShown: boolean;
  testID: string;
}): IPerpWorkspaceHeaderActions {
  return { slot: null, renderActions: null };
}
