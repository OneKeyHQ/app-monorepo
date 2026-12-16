import { createContext, useContext, useMemo } from 'react';

import { useInPagePane } from './useInPageTwoColumn';
import { useIsSplitView } from './useOrientation';

export enum ESplitViewType {
  MAIN = 'main',
  SUB = 'sub',
  UNKNOWN = 'unknown',
}

export interface ISplitViewContext {
  viewType: ESplitViewType;
}

export const SplitViewContext = createContext<ISplitViewContext>({
  viewType: ESplitViewType.UNKNOWN,
});

function useSplitView() {
  return useContext(SplitViewContext);
}

export function useSplitViewType() {
  const splitViewContext = useSplitView();
  return splitViewContext.viewType;
}

export function useSplitMainView() {
  const splitViewContext = useSplitView();
  return useMemo(
    () => splitViewContext.viewType === ESplitViewType.MAIN,
    [splitViewContext],
  );
}

export function useSplitSubView() {
  const splitViewContext = useSplitView();
  return useMemo(
    () => splitViewContext.viewType === ESplitViewType.SUB,
    [splitViewContext],
  );
}

// True when the current component is being rendered inside the sub pane of
// the dual-pane split-view layout AND that layout is currently visible
// (landscape on iPad, spanning on dual-screen). Use to hide UI that should
// not appear in the detail pane of the split view, while still showing it in
// portrait/single-pane mode where the same screen acts as the full UI.
// The secondary column of an in-page two-column layout counts as well: its page
// has a pane only while there are two.
export function useIsSplitDetailActive() {
  const isSubView = useSplitSubView();
  const pane = useInPagePane();
  const isLandscape = useIsSplitView();
  return pane === 'secondary' || (isSubView && isLandscape);
}

// Symmetric counterpart to useIsSplitDetailActive: true when the current
// component is being rendered inside the main pane while the dual-pane layout
// is visible. Use to hide UI in the main (master) pane that becomes
// redundant once the detail pane is showing alongside it. The primary column
// of an in-page two-column layout counts as well.
export function useIsSplitMainActive() {
  const isMainView = useSplitMainView();
  const pane = useInPagePane();
  const isLandscape = useIsSplitView();
  return pane === 'primary' || (isMainView && isLandscape);
}
