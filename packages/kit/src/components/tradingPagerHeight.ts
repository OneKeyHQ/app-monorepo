export function getTradingPagerHeight({
  activeTab,
  pageHeights,
  useIntrinsicHeight,
  minHeight = 0,
}: {
  activeTab: string;
  pageHeights: Record<string, number>;
  useIntrinsicHeight: boolean;
  minHeight?: number;
}) {
  if (!useIntrinsicHeight) {
    return undefined;
  }

  // Give the native body a nonzero first viewport so the initial page can
  // measure. During a long-to-short switch keep the old scroll offset reachable.
  return Math.max(1, pageHeights[activeTab] ?? 0, minHeight);
}
