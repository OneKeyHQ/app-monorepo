export interface IPerpsChartWindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const PERPS_CHART_WINDOW_DEFAULT_SIZE = { width: 420, height: 300 };
export const PERPS_CHART_WINDOW_MIN_SIZE = { width: 280, height: 200 };

// Gap between a newly placed window and the edges of its screen.
const EDGE_MARGIN = 24;
// The window is dragged by the strip along its top, so that strip is what has
// to stay on a screen for the window to be brought back.
const DRAG_STRIP_HEIGHT = 36;
const MIN_VISIBLE_DRAG_STRIP = { width: 120, height: 24 };

function isRect(value: unknown): value is IPerpsChartWindowRect {
  if (!value || typeof value !== 'object') return false;
  const rect = value as Partial<IPerpsChartWindowRect>;
  return [rect.x, rect.y, rect.width, rect.height].every(
    (item) => typeof item === 'number' && Number.isFinite(item),
  );
}

function getVisibleSize(
  rect: IPerpsChartWindowRect,
  area: IPerpsChartWindowRect,
) {
  return {
    width:
      Math.min(rect.x + rect.width, area.x + area.width) -
      Math.max(rect.x, area.x),
    height:
      Math.min(rect.y + rect.height, area.y + area.height) -
      Math.max(rect.y, area.y),
  };
}

/**
 * Where the floating chart window opens: where the user left it, as long as
 * that is still on a connected screen, and otherwise the bottom right corner
 * of the screen the app is on.
 */
export function resolvePerpsChartWindowBounds({
  savedBounds,
  workAreas,
  defaultWorkArea,
}: {
  savedBounds: unknown;
  /** The work area of every connected screen. */
  workAreas: readonly IPerpsChartWindowRect[];
  /** The work area of the screen the app is on. */
  defaultWorkArea: IPerpsChartWindowRect;
}): IPerpsChartWindowRect {
  if (isRect(savedBounds)) {
    const saved = {
      x: Math.round(savedBounds.x),
      y: Math.round(savedBounds.y),
      width: Math.max(
        PERPS_CHART_WINDOW_MIN_SIZE.width,
        Math.round(savedBounds.width),
      ),
      height: Math.max(
        PERPS_CHART_WINDOW_MIN_SIZE.height,
        Math.round(savedBounds.height),
      ),
    };
    const dragStrip = { ...saved, height: DRAG_STRIP_HEIGHT };
    const isReachable = workAreas.some((area) => {
      const visible = getVisibleSize(dragStrip, area);
      return (
        visible.width >= MIN_VISIBLE_DRAG_STRIP.width &&
        visible.height >= MIN_VISIBLE_DRAG_STRIP.height
      );
    });
    if (isReachable) return saved;
  }
  const width = Math.min(
    PERPS_CHART_WINDOW_DEFAULT_SIZE.width,
    defaultWorkArea.width,
  );
  const height = Math.min(
    PERPS_CHART_WINDOW_DEFAULT_SIZE.height,
    defaultWorkArea.height,
  );
  return {
    x: Math.max(
      defaultWorkArea.x,
      defaultWorkArea.x + defaultWorkArea.width - width - EDGE_MARGIN,
    ),
    y: Math.max(
      defaultWorkArea.y,
      defaultWorkArea.y + defaultWorkArea.height - height - EDGE_MARGIN,
    ),
    width,
    height,
  };
}
