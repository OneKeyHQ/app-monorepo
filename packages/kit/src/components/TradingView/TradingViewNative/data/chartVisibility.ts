import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/components/src/hooks/useVisibilityChange';

// A desktop window next to another focused app still shows the chart, so it
// keeps streaming until the window is hidden or minimized.
const CHART_VISIBILITY_OPTIONS = { ignoreDesktopFocus: true };

/**
 * Whether the chart is on screen. One in another window of the app's page,
 * such as a floating one, follows that window: it stays on screen while the
 * app itself is in the background.
 */
export function getChartVisibilityState(hostDocument: Document | undefined) {
  return hostDocument
    ? hostDocument.visibilityState === 'visible'
    : getCurrentVisibilityState(CHART_VISIBILITY_OPTIONS);
}

export function onChartVisibilityStateChange(
  hostDocument: Document | undefined,
  callback: (visible: boolean) => void,
) {
  if (!hostDocument) {
    return onVisibilityStateChange(callback, CHART_VISIBILITY_OPTIONS);
  }
  const handleChange = () =>
    callback(hostDocument.visibilityState === 'visible');
  hostDocument.addEventListener('visibilitychange', handleChange);
  return () =>
    hostDocument.removeEventListener('visibilitychange', handleChange);
}
