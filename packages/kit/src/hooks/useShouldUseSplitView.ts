// Tablets render only the single-panel layout. Trade, Perps and Market split
// into two columns inside their own pages instead (see useIsInPageTwoColumn).
// The legacy split-view container, its settings switch and its first-launch
// prompt stay in the codebase for now and are removed once the single-panel
// layout has shipped for a release or two; this hook keeps them unreachable.
export function useShouldUseSplitView(): boolean {
  return false;
}
