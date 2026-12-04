/**
 * The desktop app's floating chart window. The page opens it by this name and
 * the app's main process keeps it above other windows.
 */
export const FLOATING_CHART_DESKTOP_WINDOW = {
  name: 'onekey-floating-chart',
  // The size at first: room for the chart's controls in one row.
  width: 640,
  height: 540,
  // Below this the chart's controls and price scale no longer fit.
  minWidth: 320,
  minHeight: 280,
} as const;
