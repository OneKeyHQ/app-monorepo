const currentRevision = {
  version: 0,
  isAligned: true,
  isCurrent: () => true,
  isOwnerCurrent: () => true,
  isSelectionCurrent: () => true,
};

export function useEarnSelectorRevision() {
  return currentRevision;
}
