import { createContext } from 'react';
import type { ReactNode } from 'react';

/**
 * Moves the desktop row's view actions, the expand toggle and the host's
 * trailing controls (e.g. a floating window or split layout button), out of
 * the row into a header the host owns. The row renders what this returns in
 * their place, e.g. a portal into that header, or nothing while the header
 * hides them.
 */
export const TradingViewDesktopHeaderActionsContext = createContext<
  ((actions: ReactNode) => ReactNode) | null
>(null);
