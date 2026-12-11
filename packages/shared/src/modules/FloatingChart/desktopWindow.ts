/**
 * The desktop app's floating chart window. The page opens it by this name and
 * the app's main process keeps it above other windows.
 */
export const FLOATING_CHART_DESKTOP_WINDOW = {
  name: 'onekey-floating-chart',
  // The size at first, in the chart's proportions.
  width: 240,
  height: 367,
} as const;
