import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

import type { IPerpWorkspaceHeaderActions } from './usePerpWorkspaceHeaderActions.types';

/**
 * A place at the end of the workspace header for the chart's view actions,
 * and how the chart puts them there. While the header does not show them,
 * e.g. on another view, they are not rendered at all, so a menu of theirs
 * cannot stay open over that view.
 */
export function usePerpWorkspaceHeaderActions({
  isShown,
  testID,
}: {
  isShown: boolean;
  testID: string;
}): IPerpWorkspaceHeaderActions {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const renderActions = useCallback(
    (actions: ReactNode) =>
      isShown && container ? createPortal(actions, container) : null,
    [container, isShown],
  );
  return {
    slot: (
      <div
        ref={setContainer}
        data-testid={testID}
        style={{
          display: isShown ? 'flex' : 'none',
          alignItems: 'center',
          flexShrink: 0,
          marginLeft: 'auto',
        }}
      />
    ),
    renderActions,
  };
}
