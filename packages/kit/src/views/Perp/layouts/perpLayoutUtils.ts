import { PERP_LAYOUT_CONFIG } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  ORDER_BOOK_HORIZONTAL_ROW_HEIGHT,
  ORDER_BOOK_HORIZONTAL_ROW_MARGIN_TOP,
} from '../components/OrderBook/AnimatedDepthBlock.shared';

export const ORDER_BOOK_SIDE_RATIO_RESERVED_HEIGHT = 36;
export const ORDER_BOOK_SIDE_RATIO_GAP = 4;
export const ORDER_BOOK_SUMMARY_HEIGHT = 28;
export const ORDER_BOOK_CONTAINER_PADDING = 8;
export const ORDER_BOOK_HORIZONTAL_HEADER_HEIGHT = 16;
export const ORDER_BOOK_HORIZONTAL_SIDE_RATIO_HEIGHT = 24;
export const ORDER_BOOK_HORIZONTAL_DEFAULT_LEVELS = 13;
const ORDER_BOOK_HORIZONTAL_ROW_STEP =
  ORDER_BOOK_HORIZONTAL_ROW_HEIGHT + ORDER_BOOK_HORIZONTAL_ROW_MARGIN_TOP;
const ORDER_BOOK_HORIZONTAL_FIXED_HEIGHT =
  ORDER_BOOK_HORIZONTAL_HEADER_HEIGHT +
  ORDER_BOOK_HORIZONTAL_SIDE_RATIO_HEIGHT +
  ORDER_BOOK_SIDE_RATIO_GAP +
  ORDER_BOOK_CONTAINER_PADDING * 2;

export function getHorizontalOrderBookHeight(levels: number) {
  return (
    ORDER_BOOK_HORIZONTAL_FIXED_HEIGHT + levels * ORDER_BOOK_HORIZONTAL_ROW_STEP
  );
}

export function getHorizontalOrderBookLevels(height: number) {
  if (!Number.isFinite(height) || height <= 0)
    return ORDER_BOOK_HORIZONTAL_DEFAULT_LEVELS;
  return Math.max(
    1,
    Math.floor(
      (height - ORDER_BOOK_HORIZONTAL_FIXED_HEIGHT) /
        ORDER_BOOK_HORIZONTAL_ROW_STEP,
    ),
  );
}

export const PERP_DESKTOP_CHART_MIN_HEIGHT = 360;
export const PERP_DESKTOP_INFO_MIN_HEIGHT = 300;
export const PERP_DESKTOP_MARKET_SIDEBAR_WIDTH = 288;

const ORDER_BOOK_VERTICAL_PADDING = 2;
const ORDER_BOOK_VERTICAL_HEADER_HEIGHT = 24;
const ORDER_BOOK_VERTICAL_ROW_GAP = 1;
const ORDER_BOOK_VERTICAL_ROW_HEIGHT = 22;
export const ORDER_BOOK_VERTICAL_ROW_STEP =
  ORDER_BOOK_VERTICAL_ROW_HEIGHT + ORDER_BOOK_VERTICAL_ROW_GAP;
const ORDER_BOOK_VERTICAL_LEVELS_MIN = 3;
const ORDER_BOOK_VERTICAL_LEVELS_DEFAULT = 11;

const DESKTOP_LAYOUT_BASELINE_VIEWPORT = {
  width: 1512,
  height: 982,
} as const;

const DESKTOP_LAYOUT_HEIGHT_LIMITS = {
  marketContent: {
    min: 520,
    max: 860,
  },
  bottomPanel: {
    min: 380,
    max: 620,
  },
} as const;

const DESKTOP_LAYOUT_WIDTH_LIMITS = {
  orderBook: {
    min: 280,
    max: PERP_DESKTOP_MARKET_SIDEBAR_WIDTH,
  },
  tradingPanel: {
    min: 320,
    max: 420,
  },
} as const;

function clampSize(value: number, min: number, max: number) {
  return Math.round(Math.min(Math.max(value, min), max));
}

export function resetPerpDesktopLeftSplit<
  T extends {
    chartHeight?: number;
    orderBook?: unknown;
    marketSidebarCollapsed?: boolean;
  },
>(
  layoutState: T,
): Omit<T, 'chartHeight' | 'orderBook' | 'marketSidebarCollapsed'> {
  const {
    chartHeight: _chartHeight,
    orderBook: _orderBook,
    marketSidebarCollapsed: _marketSidebarCollapsed,
    ...rest
  } = layoutState;
  return rest;
}

function getVerticalSplitSizes({
  topDefaultHeight,
  bottomDefaultHeight,
  savedTopHeight,
  topMinHeight,
  bottomMinHeight,
}: {
  topDefaultHeight: number;
  bottomDefaultHeight: number;
  savedTopHeight?: number;
  topMinHeight: number;
  bottomMinHeight: number;
}) {
  const totalHeight = topDefaultHeight + bottomDefaultHeight;
  const topHeightCandidate =
    typeof savedTopHeight === 'number' && Number.isFinite(savedTopHeight)
      ? savedTopHeight
      : topDefaultHeight;
  const topHeight = clampSize(
    topHeightCandidate,
    topMinHeight,
    totalHeight - bottomMinHeight,
  );

  return [topHeight, totalHeight - topHeight];
}

export function getPerpDesktopChartSplitSizes({
  marketContentHeight,
  bottomPanelHeight,
  savedChartHeight,
}: {
  marketContentHeight: number;
  bottomPanelHeight: number;
  savedChartHeight?: number;
}) {
  return getVerticalSplitSizes({
    topDefaultHeight: marketContentHeight,
    bottomDefaultHeight: bottomPanelHeight,
    savedTopHeight: savedChartHeight,
    topMinHeight: PERP_DESKTOP_CHART_MIN_HEIGHT,
    bottomMinHeight: PERP_DESKTOP_INFO_MIN_HEIGHT,
  });
}

export function getResponsivePerpDesktopLayout(
  viewportWidth: number,
  viewportHeight: number,
) {
  const widthScale = Math.max(
    viewportWidth / DESKTOP_LAYOUT_BASELINE_VIEWPORT.width,
    1,
  );
  const heightScale = Math.max(
    viewportHeight / DESKTOP_LAYOUT_BASELINE_VIEWPORT.height,
    1,
  );
  const baseLayout = PERP_LAYOUT_CONFIG.desktop;

  return {
    ...baseLayout,
    marketContentHeight: clampSize(
      baseLayout.marketContentHeight * heightScale,
      baseLayout.marketContentHeight,
      DESKTOP_LAYOUT_HEIGHT_LIMITS.marketContent.max,
    ),
    bottomPanelHeight: clampSize(
      baseLayout.bottomPanelHeight * heightScale,
      baseLayout.bottomPanelHeight,
      DESKTOP_LAYOUT_HEIGHT_LIMITS.bottomPanel.max,
    ),
    widths: {
      orderBook: clampSize(
        baseLayout.widths.orderBook * widthScale,
        baseLayout.widths.orderBook,
        DESKTOP_LAYOUT_WIDTH_LIMITS.orderBook.max,
      ),
      trading: clampSize(
        baseLayout.widths.trading * widthScale,
        baseLayout.widths.trading,
        DESKTOP_LAYOUT_WIDTH_LIMITS.tradingPanel.max,
      ),
    },
  };
}

export function getVerticalOrderBookLayout(
  containerHeight: number,
  maxLevelsPerSide: number,
  fixedRows = false,
  middleRowHeight = ORDER_BOOK_VERTICAL_ROW_STEP,
) {
  const availableHeight =
    containerHeight - ORDER_BOOK_SIDE_RATIO_RESERVED_HEIGHT;
  const bookBodyHeight =
    availableHeight -
    ORDER_BOOK_VERTICAL_PADDING -
    ORDER_BOOK_VERTICAL_HEADER_HEIGHT -
    (middleRowHeight - ORDER_BOOK_VERTICAL_ROW_STEP);

  if (bookBodyHeight <= 0) {
    return {
      levelsPerSide: Math.max(
        ORDER_BOOK_VERTICAL_LEVELS_MIN,
        Math.min(maxLevelsPerSide, ORDER_BOOK_VERTICAL_LEVELS_DEFAULT),
      ),
      extraBidLevels: 0,
      rowHeight: ORDER_BOOK_VERTICAL_ROW_HEIGHT,
    };
  }

  // Pick the level count from the fixed-height baseline, then spread the
  // leftover height evenly across rows so the ladder always fills the pane
  // with no bottom gap.
  const fittedRows = Math.floor(bookBodyHeight / ORDER_BOOK_VERTICAL_ROW_STEP);
  const levelsPerSide = Math.max(
    ORDER_BOOK_VERTICAL_LEVELS_MIN,
    Math.min(Math.floor((fittedRows - 1) / 2), maxLevelsPerSide),
  );
  if (fixedRows) {
    return {
      levelsPerSide,
      extraBidLevels: 0,
      rowHeight: ORDER_BOOK_VERTICAL_ROW_HEIGHT,
    };
  }
  // Symmetric sides always leave 0-1 spare rows; give a spare row to the bid
  // side before stretching so the leftover stays under one row height.
  const extraBidLevels =
    fittedRows - 1 - levelsPerSide * 2 >= 1 && levelsPerSide < maxLevelsPerSide
      ? 1
      : 0;
  const totalRows = 2 * levelsPerSide + 1 + extraBidLevels;

  return {
    levelsPerSide,
    extraBidLevels,
    rowHeight: Math.max(
      ORDER_BOOK_VERTICAL_ROW_HEIGHT,
      bookBodyHeight / totalRows - ORDER_BOOK_VERTICAL_ROW_GAP,
    ),
  };
}
