import {
  TRADING_VIEW_NATIVE_AXIS_FONT_SIZE as AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING as CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CHART_TOP_PADDING as CHART_TOP_PADDING,
  TRADING_VIEW_NATIVE_FLOATING_PRICE_LABEL_HORIZONTAL_PADDING as FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
  MARKET_DETAIL_BADGE_HEIGHT,
  MARKET_DETAIL_BADGE_PADDING_X,
  TRADING_VIEW_NATIVE_ORDER_LINE_LABEL_FONT_SIZE as ORDER_LINE_LABEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_ORDER_LINE_LABEL_HEIGHT as ORDER_LINE_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_ORDER_LINE_LABEL_PADDING as ORDER_LINE_LABEL_PADDING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_TEXT_BASELINE_OFFSET as PRICE_AXIS_TEXT_BASELINE_OFFSET,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_HEIGHT as PRICE_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_TEXT_COLOR as PRICE_LABEL_TEXT_COLOR,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_GAP as REFERENCE_LINE_DASH_GAP,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_LENGTH as REFERENCE_LINE_DASH_LENGTH,
  TRADING_VIEW_NATIVE_REFERENCE_LINE_LABEL_HORIZONTAL_PADDING as REFERENCE_LINE_LABEL_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_REFERENCE_LINE_LABEL_SEPARATOR_WIDTH as REFERENCE_LINE_LABEL_SEPARATOR_WIDTH,
  TRADING_VIEW_NATIVE_TRADING_LINE_LABEL_FONT_SIZE as TRADING_LINE_LABEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_TRADING_LINE_LABEL_HEIGHT as TRADING_LINE_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_TRADING_LINE_LABEL_PADDING as TRADING_LINE_LABEL_PADDING,
} from '../chartConstants';

import {
  formatTradingViewNativePriceTick,
  getTradingViewNativeCurrentPriceLayout,
  getTradingViewNativePriceLabelPositions,
} from './chartLayout';

import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartSceneFont,
  ITradingViewNativeChartScenePaintStyle,
  ITradingViewNativeChartSceneRect,
  ITradingViewNativeSceneComponents,
} from './chartScene';
import type { IDrawing } from '../drawings/model';
import type {
  ITradingViewNativePriceScaleMode,
  ITradingViewNativeReferenceLineComponent,
} from '../types';

const TRADING_LABEL_STYLES = {
  compact: {
    font: 'referenceLineLabel',
    size: undefined,
    height: MARKET_DETAIL_BADGE_HEIGHT,
    padding: MARKET_DETAIL_BADGE_PADDING_X,
  },
  order: {
    font: 'orderLineLabel',
    size: ORDER_LINE_LABEL_FONT_SIZE,
    height: ORDER_LINE_LABEL_HEIGHT,
    padding: ORDER_LINE_LABEL_PADDING,
  },
  trading: {
    font: 'tradingLineLabel',
    size: TRADING_LINE_LABEL_FONT_SIZE,
    height: TRADING_LINE_LABEL_HEIGHT,
    padding: TRADING_LINE_LABEL_PADDING,
  },
} as const;
const CURRENT_PRICE_LABEL_ID = 'system.currentPriceLabel';

interface ITradingViewNativeChartComponentCommandLayers {
  currentPriceLabelTop?: number;
  priceLabelTops: Record<string, number>;
  /** Of the lines that reserve their price's place on the axis. */
  reservedPriceLabelTops: number[];
  priceLabelCommands: ITradingViewNativeChartSceneCommand[];
  textLabelCommands: ITradingViewNativeChartSceneCommand[];
  hitRegions: ITradingViewNativeReferenceLineHitRegion[];
  /**
   * Where each drawn order or position line, its labels and cancel buttons
   * are, every hit region included, also those that take no press, e.g. a
   * position's PnL label or a pending order.
   */
  lineRects: ITradingViewNativeChartSceneRect[];
}

export interface ITradingViewNativeReferenceLineHitRegion {
  id: string;
  action: 'cancel' | 'drag';
  price: number;
  rect: ITradingViewNativeChartSceneRect;
  loadingColor?: string;
  disabled?: boolean;
  /**
   * The line itself and not one of its labels. A legend row or a fill marker
   * drawn over it takes its press.
   */
  isLine?: boolean;
}

/** Where a line across the plot at `lineY` takes a press. */
export function getTradingViewNativeLineHitRect(
  lineY: number,
  priceAxisX: number,
): ITradingViewNativeChartSceneRect {
  'worklet';

  return {
    x: CHART_HORIZONTAL_PADDING,
    y: lineY - 4,
    width: priceAxisX - CHART_HORIZONTAL_PADDING,
    height: 8,
  };
}

function getReferenceLinePaintId(id: string, part: 'label' | 'line' | 'text') {
  'worklet';

  return `chart.component.referenceLine.${id}.${part}`;
}

function getDrawingPriceLabelTextColor(color: string) {
  'worklet';

  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.040_45
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  // This threshold selects the higher contrast of black and white text.
  return luminance > 0.179 ? '#000000' : PRICE_LABEL_TEXT_COLOR;
}

function appendTradingLineLabelCommands({
  compact,
  priceAxisFontSize,
  slotHeight,
  component,
  commands,
  customPaintStyles,
  hitRegions,
  labelTop,
  lineRects,
  maxX,
  measureTextWidth,
  shorterTitlesPrefix,
}: {
  compact: boolean;
  priceAxisFontSize: number;
  slotHeight: number;
  component: ITradingViewNativeReferenceLineComponent;
  commands: ITradingViewNativeChartSceneCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  hitRegions: ITradingViewNativeReferenceLineHitRegion[];
  labelTop: number;
  lineRects: ITradingViewNativeChartSceneRect[];
  maxX: number;
  measureTextWidth: (
    text: string,
    font: ITradingViewNativeChartSceneFont,
  ) => number;
  shorterTitlesPrefix?: string;
}) {
  'worklet';

  const {
    anchor,
    color,
    title,
    label,
    interactive,
    cancelable,
    draggable,
    pending,
  } = component.props;
  if (!label) return;
  const isOrderLabel = label.variant === 'order';
  const {
    font: labelFont,
    size: fontSize = priceAxisFontSize,
    height: labelHeight,
    padding: labelPadding,
  } = TRADING_LABEL_STYLES[compact ? 'compact' : (label.variant ?? 'trading')];
  const dragHandleWidth = isOrderLabel && interactive && draggable ? 6 : 0;
  const isCancelPending = pending === 'cancel';
  const opacity = pending && !isCancelPending ? 0.5 : 1;
  const paintId = `${getReferenceLinePaintId(component.id, 'label')}.trading`;
  const bodyPaintId = `${paintId}.body`;
  const bodyTextPaintId = `${paintId}.bodyText`;
  const quantityPaintId = `${paintId}.quantity`;
  const quantityTextPaintId = `${paintId}.quantityText`;
  const borderPaintId = `${paintId}.border`;
  const cancelBackgroundPaintId = `${paintId}.cancelBackground`;
  customPaintStyles[bodyPaintId] = {
    color: label.backgroundColor,
    opacity,
  };
  customPaintStyles[bodyTextPaintId] = {
    color: label.color,
    opacity,
  };
  customPaintStyles[borderPaintId] = {
    color,
    opacity,
    drawStyle: 'stroke',
  };
  if (label.quantity) {
    customPaintStyles[quantityPaintId] = {
      color: label.quantity.backgroundColor,
      opacity,
    };
    customPaintStyles[quantityTextPaintId] = {
      color: label.quantity.color,
      opacity,
    };
  }

  const preferredCancelWidth = interactive && cancelable ? labelHeight : 0;
  const minimumTitleWidth = labelPadding * 2 + dragHandleWidth;
  const minLeft = CHART_HORIZONTAL_PADDING + (label.inset ?? 0);
  // Cut short, a text can read as another one, `$4.6M` as `$4.6`: of the
  // texts a label was given, the first that fits whole is the one shown, and
  // none where no text fits. A label with a title alone keeps it, cut.
  const { shorterTitles = [] } = label;
  const prefixedTitles = shorterTitlesPrefix
    ? shorterTitles.map((candidate) => `${shorterTitlesPrefix}${candidate}`)
    : [];
  const text = [title, ...prefixedTitles, ...shorterTitles].find(
    (candidate) =>
      !label.shorterTitles ||
      measureTextWidth(candidate, labelFont) + minimumTitleWidth <=
        maxX - minLeft,
  );
  if (text === undefined) return;
  const preferredTitleWidth =
    measureTextWidth(text, labelFont) + minimumTitleWidth;
  const preferredQuantityWidth = label.quantity
    ? measureTextWidth(label.quantity.text, labelFont) + labelPadding * 2
    : 0;
  const { offset } = label;
  const labelOffset =
    typeof offset === 'number'
      ? offset
      : ((maxX - CHART_HORIZONTAL_PADDING) * offset.value) / 100;
  const left = Math.max(
    minLeft,
    Math.min(
      minLeft + labelOffset,
      maxX -
        preferredTitleWidth -
        preferredQuantityWidth -
        preferredCancelWidth,
    ),
  );
  const availableWidth = Math.max(maxX - left, 0);
  if (availableWidth <= minimumTitleWidth) return;
  // Reserve the full title before enabling cancellation or adding quantity.
  const cancelWidth =
    availableWidth >= preferredTitleWidth + preferredCancelWidth
      ? preferredCancelWidth
      : 0;
  const titleWidth = Math.min(
    preferredTitleWidth,
    availableWidth - cancelWidth,
  );
  const quantityWidth =
    availableWidth - titleWidth - cancelWidth >= preferredQuantityWidth
      ? preferredQuantityWidth
      : 0;
  // Keep compact labels centered in the shared collision-avoidance slots.
  const top = labelTop + (slotHeight - labelHeight) / 2;
  const labelRect = {
    x: left,
    y: top,
    width: titleWidth + quantityWidth + cancelWidth,
    height: labelHeight,
  };
  lineRects.push(labelRect);
  const shape = compact
    ? { kind: 'roundRect' as const, radius: 4 }
    : { kind: 'rect' as const };
  const textY =
    top +
    labelHeight / 2 +
    (compact ? 0 : fontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET);
  commands.push(
    {
      ...labelRect,
      ...shape,
      paint: 'background',
      customPaintId: bodyPaintId,
    },
    {
      kind: 'clip',
      rect: { ...labelRect, width: titleWidth },
    },
    {
      kind: 'text',
      paint: 'axisText',
      customPaintId: bodyTextPaintId,
      font: labelFont,
      text,
      centerInk: compact,
      x: compact
        ? left + preferredTitleWidth / 2
        : left + labelPadding + dragHandleWidth,
      y: textY,
    },
    { kind: 'restore' },
  );
  if (dragHandleWidth > 0) {
    for (let row = 0; row < 6; row += 1) {
      commands.push({
        kind: 'rect',
        paint: 'axisText',
        customPaintId: bodyTextPaintId,
        x: left + labelPadding - 1,
        y: top + labelHeight / 2 - 5.5 + row * 2,
        width: 2,
        height: 1,
      });
    }
  }
  if (label.quantity && quantityWidth > 0) {
    const quantityRect = {
      ...labelRect,
      x: left + titleWidth,
      width: quantityWidth,
    };
    commands.push(
      { kind: 'clip', rect: quantityRect },
      {
        ...(compact ? labelRect : quantityRect),
        ...shape,
        paint: 'background',
        customPaintId: quantityPaintId,
      },
      {
        kind: 'text',
        paint: 'axisText',
        customPaintId: quantityTextPaintId,
        font: labelFont,
        text: label.quantity.text,
        centerInk: compact,
        x: quantityRect.x + (compact ? quantityWidth / 2 : labelPadding),
        y: textY,
      },
      { kind: 'restore' },
      {
        kind: 'line',
        paint: 'gridLine',
        customPaintId: borderPaintId,
        x1: quantityRect.x + 0.5,
        x2: quantityRect.x + 0.5,
        y1: top,
        y2: top + labelHeight,
      },
    );
  }
  // A label that takes no press still covers the lines under it.
  hitRegions.push({
    id: component.id,
    action: 'drag',
    price: anchor.price,
    rect: { ...labelRect, width: titleWidth + quantityWidth },
    disabled: !interactive || !draggable || Boolean(pending),
  });
  if (cancelWidth > 0) {
    const cancelRect = {
      ...labelRect,
      x: left + titleWidth + quantityWidth,
      width: cancelWidth,
    };
    const centerX = cancelRect.x + cancelWidth / 2;
    const centerY = top + labelHeight / 2;
    const iconRadius = isOrderLabel ? 3.5 : 3;
    if (isOrderLabel) {
      customPaintStyles[cancelBackgroundPaintId] = {
        color,
        opacity: opacity * 0.08,
      };
      commands.push({
        ...cancelRect,
        kind: 'rect',
        paint: 'background',
        customPaintId: cancelBackgroundPaintId,
      });
    }
    commands.push({
      kind: 'line',
      paint: 'gridLine',
      customPaintId: borderPaintId,
      x1: cancelRect.x + 0.5,
      x2: cancelRect.x + 0.5,
      y1: top,
      y2: top + labelHeight,
    });
    if (!isCancelPending)
      commands.push(
        {
          kind: 'line',
          paint: 'gridLine',
          customPaintId: bodyTextPaintId,
          x1: centerX - iconRadius,
          x2: centerX + iconRadius,
          y1: centerY - iconRadius,
          y2: centerY + iconRadius,
        },
        {
          kind: 'line',
          paint: 'gridLine',
          customPaintId: bodyTextPaintId,
          x1: centerX - iconRadius,
          x2: centerX + iconRadius,
          y1: centerY + iconRadius,
          y2: centerY - iconRadius,
        },
      );
    hitRegions.push({
      id: component.id,
      action: 'cancel',
      price: anchor.price,
      rect: cancelRect,
      loadingColor: isCancelPending ? label.color : undefined,
      disabled: Boolean(pending),
    });
  }
  commands.push({
    ...shape,
    paint: 'gridLine',
    customPaintId: borderPaintId,
    x: left + 0.5,
    y: top + 0.5,
    width: labelRect.width - 1,
    height: labelRect.height - 1,
  });
}

export function appendTradingViewNativeChartComponentCommands({
  commands,
  components: {
    nodes: components,
    priceLabelRight,
    marketDetailLayout = false,
    compactPriceLabels = marketDetailLayout,
    priceChartTop,
  },
  currentPriceLabel,
  customPaintStyles,
  drawings,
  maxPrice,
  measureTextWidth,
  minPrice,
  priceAxisFontSize,
  priceAxisX,
  priceChartHeight,
  priceDecimalPlaces,
  priceScaleMode,
  showYAxis,
  width,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  components: ITradingViewNativeSceneComponents;
  currentPriceLabel?: { price: number; top: number };
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  drawings: readonly IDrawing[];
  maxPrice: number;
  measureTextWidth: (
    text: string,
    font: ITradingViewNativeChartSceneFont,
  ) => number;
  minPrice: number;
  priceAxisFontSize: number;
  priceAxisX: number;
  priceChartHeight: number;
  priceDecimalPlaces?: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
  showYAxis: boolean;
  width: number;
}): ITradingViewNativeChartComponentCommandLayers {
  'worklet';

  const priceLabelCommands: ITradingViewNativeChartSceneCommand[] = [];
  const textLabelCommands: ITradingViewNativeChartSceneCommand[] = [];
  const hitRegions: ITradingViewNativeReferenceLineHitRegion[] = [];
  const lineHitRegions: ITradingViewNativeReferenceLineHitRegion[] = [];
  const lineRects: ITradingViewNativeChartSceneRect[] = [];
  const reservedPriceLabelTops: number[] = [];
  const drawingLabels = drawings.flatMap((drawing, renderIndex) => {
    const point = drawing.points[0];
    if (
      !showYAxis ||
      drawing.hidden ||
      !point ||
      !['horizontal', 'horizontalRay', 'cross'].includes(drawing.tool)
    ) {
      return [];
    }
    const priceLayout = getTradingViewNativeCurrentPriceLayout({
      labelHeight: PRICE_LABEL_HEIGHT,
      maxPrice,
      minPrice,
      price: point.price,
      priceChartTop,
      priceChartHeight,
      priceScaleMode,
    });
    return priceLayout
      ? [
          {
            // Clone previews retain the source ID until the drag is committed.
            id: `drawing.${drawing.id}.${renderIndex}`,
            color: drawing.color,
            price: point.price,
            priceLayout,
          },
        ]
      : [];
  });
  const referenceLines = components.flatMap((component) => {
    if (component.type !== 'referenceLine') {
      return [];
    }
    const priceLayout = getTradingViewNativeCurrentPriceLayout({
      labelHeight: PRICE_LABEL_HEIGHT,
      maxPrice,
      minPrice,
      price: component.props.anchor.price,
      priceChartTop,
      priceChartHeight,
      priceScaleMode,
    });
    return priceLayout ? [{ component, priceLayout }] : [];
  });
  const slotHeight =
    marketDetailLayout &&
    referenceLines.every(({ component }) => !component.props.interactive)
      ? MARKET_DETAIL_BADGE_HEIGHT + 3
      : TRADING_LINE_LABEL_HEIGHT;
  const tradingLabelTops = getTradingViewNativePriceLabelPositions({
    labels: referenceLines.flatMap(({ component, priceLayout }) =>
      component.props.label
        ? [
            {
              id: component.id,
              price: component.props.anchor.price,
              top: priceLayout.lineY - slotHeight / 2,
            },
          ]
        : [],
    ),
    labelHeight: slotHeight,
    minTop: priceChartTop ?? CHART_TOP_PADDING,
    maxBottom: (priceChartTop ?? CHART_TOP_PADDING) + priceChartHeight,
  });
  const drawingLabelCapacity = Math.max(
    0,
    Math.floor(priceChartHeight / PRICE_LABEL_HEIGHT) -
      referenceLines.length -
      (currentPriceLabel ? 1 : 0),
  );
  // Reserve space for market prices and keep the topmost drawings when full.
  const visibleDrawingLabels = drawingLabels.slice(
    Math.max(0, drawingLabels.length - drawingLabelCapacity),
  );
  const labelTops: Record<string, number> = showYAxis
    ? getTradingViewNativePriceLabelPositions({
        labels: [
          ...visibleDrawingLabels.map(({ id, price, priceLayout }) => ({
            id,
            price,
            top: priceLayout.labelTop,
          })),
          ...referenceLines.map(({ component, priceLayout }) => ({
            id: component.id,
            price: component.props.anchor.price,
            top: priceLayout.labelTop,
          })),
          ...(currentPriceLabel
            ? [{ id: CURRENT_PRICE_LABEL_ID, ...currentPriceLabel }]
            : []),
        ],
        anchorId: CURRENT_PRICE_LABEL_ID,
        labelHeight: PRICE_LABEL_HEIGHT,
        minTop: priceChartTop ?? CHART_TOP_PADDING,
        maxBottom: (priceChartTop ?? CHART_TOP_PADDING) + priceChartHeight,
      })
    : {};
  const currentPriceLabelTop =
    labelTops[CURRENT_PRICE_LABEL_ID] ?? currentPriceLabel?.top;
  visibleDrawingLabels.forEach(({ id, color, price, priceLayout }) => {
    const labelTop = labelTops[id] ?? priceLayout.labelTop;
    const text = formatTradingViewNativePriceTick(price, 4, priceDecimalPlaces);
    const labelWidth =
      measureTextWidth(text, 'priceAxis') +
      FLOATING_PRICE_LABEL_HORIZONTAL_PADDING * 2;
    const labelLeft =
      priceLabelRight === undefined
        ? Math.min(priceAxisX, width - labelWidth)
        : priceLabelRight - labelWidth;
    const paintId = `chart.${id}.label`;
    const textPaintId = `chart.${id}.text`;
    customPaintStyles[paintId] = { color, opacity: 1 };
    customPaintStyles[textPaintId] = {
      color: getDrawingPriceLabelTextColor(color),
      opacity: 1,
    };
    priceLabelCommands.push(
      {
        customPaintId: paintId,
        kind: 'rect',
        paint: 'background',
        x: labelLeft,
        y: labelTop,
        width: labelWidth,
        height: PRICE_LABEL_HEIGHT,
      },
      {
        customPaintId: textPaintId,
        kind: 'text',
        font: 'priceAxis',
        paint: 'currentPriceLabelText',
        text,
        x: labelLeft + FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
        y:
          labelTop +
          PRICE_LABEL_HEIGHT / 2 +
          priceAxisFontSize / 2 +
          PRICE_AXIS_TEXT_BASELINE_OFFSET,
      },
    );
  });
  referenceLines.forEach(({ component, priceLayout }) => {
    const {
      anchor,
      color,
      style,
      title,
      interactive,
      cancelable,
      draggable,
      pending,
      label,
    } = component.props;
    const compact = compactPriceLabels && !!label && !interactive;
    const canCancel = interactive && cancelable;
    const canDrag = interactive && draggable && !pending;
    const labelTop = labelTops[component.id] ?? priceLayout.labelTop;
    if (component.props.reservesPriceLabel) {
      reservedPriceLabelTops.push(labelTop);
    }
    const priceLabel = formatTradingViewNativePriceTick(
      anchor.price,
      4,
      priceDecimalPlaces,
    );
    const priceLabelPadding =
      marketDetailLayout && compact
        ? MARKET_DETAIL_BADGE_PADDING_X
        : FLOATING_PRICE_LABEL_HORIZONTAL_PADDING;
    const priceLabelWidth =
      measureTextWidth(priceLabel, 'priceAxis') + priceLabelPadding * 2;
    const rightAlignedX = (priceLabelRight ?? width) - priceLabelWidth;
    const axisLabelX =
      (marketDetailLayout && compact) || priceLabelRight !== undefined
        ? rightAlignedX
        : Math.min(priceAxisX, rightAlignedX);
    const priceLabelLeft = showYAxis ? axisLabelX : priceAxisX;
    const lineEndX =
      priceLabelRight === undefined ? priceAxisX : priceLabelLeft;
    const linePaintId = getReferenceLinePaintId(component.id, 'line');
    const labelPaintId = getReferenceLinePaintId(component.id, 'label');
    const textPaintId = getReferenceLinePaintId(component.id, 'text');
    let dash: [number, number] | undefined;
    if (style === 'dotted') {
      dash = [1, 3];
    } else if (style === 'dashed') {
      dash = [
        label ? 6 : REFERENCE_LINE_DASH_LENGTH,
        label ? 6 : REFERENCE_LINE_DASH_GAP,
      ];
    }
    customPaintStyles[linePaintId] = {
      color,
      dash,
      opacity: 1,
    };
    customPaintStyles[labelPaintId] = {
      color: label?.priceBadgeBackgroundColor ?? color,
      opacity: pending && pending !== 'cancel' ? 0.5 : 1,
    };
    customPaintStyles[textPaintId] = {
      color: compact ? color : PRICE_LABEL_TEXT_COLOR,
      opacity: 1,
    };

    commands.push({
      customPaintId: linePaintId,
      kind: 'line',
      paint: 'gridLine',
      x1: CHART_HORIZONTAL_PADDING,
      x2: lineEndX,
      y1: priceLayout.lineY,
      y2: priceLayout.lineY,
    });

    const lineRect = getTradingViewNativeLineHitRect(
      priceLayout.lineY,
      lineEndX,
    );
    lineRects.push(lineRect);
    // A line that takes no press, e.g. a pending order's, still takes a press
    // from a line next to it that it is nearer.
    lineHitRegions.push({
      id: component.id,
      action: 'drag',
      price: anchor.price,
      rect: lineRect,
      isLine: true,
      disabled: !canDrag,
    });
    const cancelButtonWidth = canCancel ? PRICE_LABEL_HEIGHT : 0;

    if (label) {
      const withoutPriceAxis = showYAxis ? undefined : label.withoutPriceAxis;
      appendTradingLineLabelCommands({
        compact,
        priceAxisFontSize,
        slotHeight,
        component,
        commands: textLabelCommands,
        customPaintStyles,
        hitRegions,
        labelTop: tradingLabelTops[component.id] ?? priceLayout.labelTop,
        lineRects,
        maxX:
          priceLabelLeft -
          REFERENCE_LINE_LABEL_SEPARATOR_WIDTH -
          (withoutPriceAxis?.endInset ?? 0),
        measureTextWidth,
        shorterTitlesPrefix: withoutPriceAxis?.prefix,
      });
    }

    if (!label && title.length > 0) {
      const labelSeparatorWidth = showYAxis
        ? REFERENCE_LINE_LABEL_SEPARATOR_WIDTH
        : 0;
      const availableTitleWidth = Math.max(
        priceLabelLeft -
          CHART_HORIZONTAL_PADDING -
          labelSeparatorWidth -
          cancelButtonWidth,
        0,
      );
      const titleWidth = Math.min(
        measureTextWidth(title, 'referenceLineLabel') +
          REFERENCE_LINE_LABEL_HORIZONTAL_PADDING * 2,
        availableTitleWidth,
      );
      if (titleWidth > 0) {
        const titleX =
          priceLabelLeft - labelSeparatorWidth - cancelButtonWidth - titleWidth;
        const titleRect = {
          height: PRICE_LABEL_HEIGHT,
          width: titleWidth,
          x: titleX,
          y: labelTop,
        };
        lineRects.push(titleRect);
        hitRegions.push({
          id: component.id,
          action: 'drag',
          price: anchor.price,
          rect: titleRect,
          disabled: !interactive || !draggable || Boolean(pending),
        });
        textLabelCommands.push(
          { kind: 'clip', rect: titleRect },
          {
            ...titleRect,
            customPaintId: labelPaintId,
            kind: 'rect',
            paint: 'background',
          },
          {
            customPaintId: textPaintId,
            font: 'referenceLineLabel',
            kind: 'text',
            paint: 'currentPriceLabelText',
            text: title,
            x: titleX + REFERENCE_LINE_LABEL_HORIZONTAL_PADDING,
            y:
              labelTop +
              PRICE_LABEL_HEIGHT / 2 +
              AXIS_FONT_SIZE / 2 +
              PRICE_AXIS_TEXT_BASELINE_OFFSET,
          },
          { kind: 'restore' },
        );
        if (showYAxis) {
          textLabelCommands.push({
            height: PRICE_LABEL_HEIGHT,
            kind: 'rect',
            paint: 'background',
            width: REFERENCE_LINE_LABEL_SEPARATOR_WIDTH,
            x: priceLabelLeft - REFERENCE_LINE_LABEL_SEPARATOR_WIDTH,
            y: labelTop,
          });
        }
      }
    }

    if (
      !label &&
      canCancel &&
      priceLabelLeft - cancelButtonWidth >= CHART_HORIZONTAL_PADDING
    ) {
      const rect = {
        x: priceLabelLeft - cancelButtonWidth,
        y: labelTop,
        width: cancelButtonWidth,
        height: PRICE_LABEL_HEIGHT,
      };
      lineRects.push(rect);
      const centerX = rect.x + rect.width / 2;
      const centerY = rect.y + rect.height / 2;
      textLabelCommands.push({
        ...rect,
        kind: 'rect',
        customPaintId: labelPaintId,
        paint: 'background',
      });
      if (pending !== 'cancel')
        textLabelCommands.push(
          {
            kind: 'line',
            customPaintId: textPaintId,
            paint: 'gridLine',
            x1: centerX - 3,
            y1: centerY - 3,
            x2: centerX + 3,
            y2: centerY + 3,
          },
          {
            kind: 'line',
            customPaintId: textPaintId,
            paint: 'gridLine',
            x1: centerX - 3,
            y1: centerY + 3,
            x2: centerX + 3,
            y2: centerY - 3,
          },
        );
      hitRegions.push({
        id: component.id,
        action: 'cancel',
        price: anchor.price,
        rect,
        loadingColor: pending === 'cancel' ? color : undefined,
        disabled: Boolean(pending),
      });
    }

    if (showYAxis) {
      const badgeHeight = compact
        ? MARKET_DETAIL_BADGE_HEIGHT
        : PRICE_LABEL_HEIGHT;
      const priceRect = {
        x: priceLabelLeft,
        y: labelTop + (PRICE_LABEL_HEIGHT - badgeHeight) / 2,
        width: priceLabelWidth,
        height: badgeHeight,
      };
      const shape = compact
        ? { kind: 'roundRect' as const, radius: 4 }
        : { kind: 'rect' as const };
      const badgeCenterY = priceRect.y + badgeHeight / 2;
      if (
        marketDetailLayout &&
        compact &&
        Math.abs(badgeCenterY - priceLayout.lineY) > 2
      ) {
        priceLabelCommands.push({
          kind: 'line',
          paint: 'gridLine',
          customPaintId: `${labelPaintId}.trading.border`,
          x1: Math.min(priceAxisX, priceRect.x - 6),
          y1: priceLayout.lineY,
          x2: priceRect.x,
          y2: badgeCenterY,
        });
      }
      priceLabelCommands.push({
        ...shape,
        ...priceRect,
        customPaintId: labelPaintId,
        paint: 'background',
      });
      if (compact) {
        priceLabelCommands.push({
          ...shape,
          x: priceRect.x + 0.5,
          y: priceRect.y + 0.5,
          width: priceRect.width - 1,
          height: priceRect.height - 1,
          customPaintId: `${labelPaintId}.trading.border`,
          paint: 'gridLine',
        });
      }
      priceLabelCommands.push({
        customPaintId: textPaintId,
        font: 'priceAxis',
        kind: 'text',
        paint: 'currentPriceLabelText',
        text: priceLabel,
        centerInk:
          priceLabelRight === undefined ? compact : compact && 'vertical',
        x:
          priceLabelLeft +
          (marketDetailLayout && compact
            ? priceLabelWidth / 2
            : priceLabelPadding),
        y:
          badgeCenterY +
          (compact
            ? 0
            : priceAxisFontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET),
      });
    }
  });
  return {
    currentPriceLabelTop,
    priceLabelTops: labelTops,
    reservedPriceLabelTops,
    priceLabelCommands,
    textLabelCommands,
    hitRegions: [...lineHitRegions, ...hitRegions],
    lineRects,
  };
}
