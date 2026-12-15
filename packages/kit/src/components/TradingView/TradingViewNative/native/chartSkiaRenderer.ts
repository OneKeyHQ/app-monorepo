// cspell:ignore Alphaf Skia
import {
  ClipOp,
  FontHinting,
  FontSlant,
  FontWeight,
  FontWidth,
  PaintStyle,
  type SkCanvas,
  type SkFont,
  type SkFontMgr,
  type SkPaint,
  type SkPath,
  type SkPicture,
  type SkSVG,
  type SkTypeface,
  Skia,
  StrokeCap,
  StrokeJoin,
  TileMode,
  createPicture,
} from '@shopify/react-native-skia';

import {
  TRADING_VIEW_NATIVE_DATA_PANEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_LEGEND_BADGE_FONT_SIZE,
  TRADING_VIEW_NATIVE_LIQUIDATION_MAP_LABEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_ORDER_LINE_LABEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_WATERMARK_SVG_HEIGHT as WATERMARK_HEIGHT,
  TRADING_VIEW_NATIVE_WATERMARK_SVG_WIDTH as WATERMARK_WIDTH,
} from '../chartConstants';
import {
  type IBuildTradingViewNativeChartSceneOptions,
  type ITradingViewNativeChartScene,
  type ITradingViewNativeChartSceneColors,
  type ITradingViewNativeChartSceneCommand,
  type ITradingViewNativeChartSceneFont,
  type ITradingViewNativeChartScenePaint,
  type ITradingViewNativeChartScenePaintStyle,
  buildTradingViewNativeChartScene,
  getTradingViewNativeChartScenePaintStyles,
} from '../utils/chartScene';

import { drawNativeChartDrawings } from './chartDrawingRenderer';
import {
  drawChartText,
  getChartTextLayout,
  measureChartTextWidth,
} from './chartSkiaText';
import {
  TRADE_MARK_LABEL_PATHS,
  TRADE_MARK_LABEL_PATH_FONT_SIZE,
} from './tradeMarkLabelPaths';

import type { IDrawingCanvasText } from '../drawings/drawingText';
import type { IDrawingRenderState } from '../drawings/useChartDrawings';

export type ITradingViewNativeSkiaCommand =
  | ITradingViewNativeChartSceneCommand
  | { kind: 'clipPolygon'; points: { x: number; y: number }[] };

export interface ITradingViewNativeSkiaResources {
  customPaintSignatures: Record<string, string>;
  customPaints: Record<string, SkPaint>;
  dataPanelSubscriptFont: SkFont | null;
  fonts: Record<ITradingViewNativeChartSceneFont, SkFont>;
  legendSubscriptFont: SkFont | null;
  tabularFigures: boolean;
  paints: Record<ITradingViewNativeChartScenePaint, SkPaint>;
  tradeMarkLabelPaths: Record<'B' | 'S', SkPath | null>;
  watermarkPaint: SkPaint;
  watermarkSvg: SkSVG | null;
}

const REGULAR_FONT_STYLE = {
  slant: FontSlant.Upright,
  weight: FontWeight.Normal,
  width: FontWidth.Normal,
} as const;

export function getTradingViewNativeSkiaLegendText({
  candleLabels,
  chartComponents = [],
}: Pick<
  IBuildTradingViewNativeChartSceneOptions,
  'candleLabels' | 'chartComponents'
>): string {
  const text = [
    candleLabels.open,
    candleLabels.high,
    candleLabels.low,
    candleLabels.close,
    ...Object.values(candleLabels.dataPanel ?? {}),
    ...chartComponents.flatMap((component) => {
      if (component.type === 'tradeMarks') {
        return component.props.marks.map(
          (mark) => `${mark.label}${mark.text}…`,
        );
      }
      if (component.type === 'referenceLine' && component.props.label) {
        return [
          component.props.title,
          component.props.label.quantity?.text ?? '',
        ];
      }
      return [];
    }),
  ].join('');
  // Keep font selection stable when trades reorder or repeat the same glyphs.
  return Array.from(new Set(text.replaceAll(/\s/g, '')))
    .toSorted()
    .join('');
}

function doesTradingViewNativeSkiaFontSupportText(
  font: SkFont,
  text: string,
): boolean {
  return !text || font.getGlyphIDs(text).every((glyphId) => glyphId !== 0);
}

function createTradingViewNativeSkiaFont({
  fontFamily,
  fontManager,
  fontSize,
  fontWeight,
}: {
  fontFamily: string;
  fontManager: SkFontMgr;
  fontSize: number;
  fontWeight?: FontWeight;
}): SkFont {
  'worklet';

  const typeface = fontManager.matchFamilyStyle(fontFamily, {
    ...REGULAR_FONT_STYLE,
    weight: fontWeight ?? REGULAR_FONT_STYLE.weight,
  });
  return Skia.Font(typeface, fontSize);
}

function createTradingViewNativeSkiaFontFromSystemFamilies({
  fontFamily,
  fontManager,
  fontSize,
  fontWeight,
  primaryFont,
  requiredText,
}: {
  fontFamily: string;
  fontManager: SkFontMgr;
  fontSize: number;
  fontWeight: FontWeight;
  primaryFont: SkFont;
  requiredText: string;
}): SkFont {
  const systemFontFamilyCount = fontManager.countFamilies();
  for (let index = 0; index < systemFontFamilyCount; index += 1) {
    const fallbackFontFamily = fontManager.getFamilyName(index);
    if (fallbackFontFamily && fallbackFontFamily !== fontFamily) {
      const fallbackFont = createTradingViewNativeSkiaFont({
        fontFamily: fallbackFontFamily,
        fontManager,
        fontSize,
        fontWeight,
      });
      if (
        doesTradingViewNativeSkiaFontSupportText(fallbackFont, requiredText)
      ) {
        primaryFont.dispose();
        return fallbackFont;
      }
      fallbackFont.dispose();
    }
  }

  return primaryFont;
}

interface ITradingViewNativeSkiaTextFontOptions {
  fontFamily: string;
  fontSize: number;
  fontWeight?: FontWeight;
  locale: string;
  requiredText: string;
}

function resolveTradingViewNativeSkiaFontForText({
  fontFamily,
  fontSize,
  fontWeight = FontWeight.Normal,
  locale,
  requiredText,
}: ITradingViewNativeSkiaTextFontOptions): SkFont {
  const fontManager = Skia.FontMgr.System();
  const primaryFont = createTradingViewNativeSkiaFont({
    fontFamily,
    fontManager,
    fontSize,
    fontWeight,
  });
  const requiredCharacters = Array.from(requiredText);
  const primaryGlyphIds = primaryFont.getGlyphIDs(requiredText);
  const missingCharacters = requiredCharacters.filter(
    (_character, index) => primaryGlyphIds[index] === 0,
  );
  if (missingCharacters.length === 0) {
    return primaryFont;
  }

  // Older native binaries do not include OneKey's locale-aware Skia JSI API.
  if (typeof fontManager.matchFamilyStyleCharacter !== 'function') {
    return createTradingViewNativeSkiaFontFromSystemFamilies({
      fontFamily,
      fontManager,
      fontSize,
      fontWeight,
      primaryFont,
      requiredText,
    });
  }

  const checkedCodePoints = new Set<number>();
  const bcp47 = locale ? [locale.replaceAll('_', '-')] : [];
  for (const missingCharacter of missingCharacters) {
    const codePoint = missingCharacter.codePointAt(0);
    if (codePoint !== undefined && !checkedCodePoints.has(codePoint)) {
      checkedCodePoints.add(codePoint);
      const fallbackTypeface = fontManager.matchFamilyStyleCharacter(
        fontFamily,
        { ...REGULAR_FONT_STYLE, weight: fontWeight },
        bcp47,
        codePoint,
      );
      if (fallbackTypeface) {
        const fallbackFont = Skia.Font(fallbackTypeface, fontSize);
        fallbackTypeface.dispose();
        const fallbackFontSupportsText =
          doesTradingViewNativeSkiaFontSupportText(fallbackFont, requiredText);
        if (fallbackFontSupportsText) {
          primaryFont.dispose();
          return fallbackFont;
        }
        fallbackFont.dispose();
      }
    }
  }

  return createTradingViewNativeSkiaFontFromSystemFamilies({
    fontFamily,
    fontManager,
    fontSize,
    fontWeight,
    primaryFont,
    requiredText,
  });
}

export function createTradingViewNativeSkiaFontForText(
  options: ITradingViewNativeSkiaTextFontOptions,
): SkFont {
  const font = resolveTradingViewNativeSkiaFontForText(options);
  // Skia hints by default, which squeezes the letters of Android's system
  // font onto the pixel grid while their advances stay as designed: words
  // come out with loose, uneven spacing.
  font.setHinting(FontHinting.None);
  return font;
}

export function getTradingViewNativeSkiaPaintStyleSignature(
  style: ITradingViewNativeChartScenePaintStyle,
): string {
  'worklet';

  const dash = style.dash
    ? `${style.dash[0].toString()}:${style.dash[1].toString()}`
    : '';
  return [
    `${style.color.length.toString()}:${style.color}`,
    dash,
    style.drawStyle ?? 'fill',
    style.opacity.toString(),
    style.strokeCap ?? 'butt',
    style.strokeJoin ?? 'miter',
    (style.strokeWidth ?? 1).toString(),
  ].join('|');
}

function createTradingViewNativeSkiaPaint(
  style: ITradingViewNativeChartScenePaintStyle,
): SkPaint {
  'worklet';

  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(style.color));
  paint.setAlphaf(paint.getAlphaf() * style.opacity);
  paint.setStrokeWidth(style.strokeWidth ?? 1);
  if (style.drawStyle === 'stroke') {
    paint.setStyle(PaintStyle.Stroke);
  }
  if (style.strokeCap === 'round') {
    paint.setStrokeCap(StrokeCap.Round);
  } else if (style.strokeCap === 'square') {
    paint.setStrokeCap(StrokeCap.Square);
  }
  if (style.strokeJoin === 'round') {
    paint.setStrokeJoin(StrokeJoin.Round);
  } else if (style.strokeJoin === 'bevel') {
    paint.setStrokeJoin(StrokeJoin.Bevel);
  }
  if (style.dash) {
    paint.setPathEffect(Skia.PathEffect.MakeDash(style.dash, 0));
  }
  return paint;
}

function createTradingViewNativeTradeMarkLabelPath(
  label: 'B' | 'S',
  fontSize: number,
) {
  'worklet';

  const svgPath = Skia.Path.MakeFromSVGString(TRADE_MARK_LABEL_PATHS[label]);
  if (!svgPath) {
    return null;
  }
  const bounds = svgPath.computeTightBounds();
  const builder = Skia.PathBuilder.MakeFromPath(svgPath);
  builder.offset(-bounds.x - bounds.width / 2, -bounds.y - bounds.height / 2);
  const scale = fontSize / TRADE_MARK_LABEL_PATH_FONT_SIZE;
  if (scale !== 1) {
    builder.transform(Skia.Matrix().scale(scale, scale));
  }
  const path = builder.build();
  builder.dispose();
  svgPath.dispose();
  return path;
}

export function createTradingViewNativeSkiaResources({
  colors,
  fontFamily,
  legendFont,
  priceAxisTypeface,
  tabularFigures = false,
  priceAxisFontSize,
  timeAxisFontSize,
  timeAxisFont,
  timeAxisBorderWidth,
  tradingLineLabelFont,
  watermarkSvg,
}: {
  colors: ITradingViewNativeChartSceneColors;
  fontFamily: string;
  legendFont: SkFont;
  priceAxisTypeface: SkTypeface | null;
  tabularFigures?: boolean;
  priceAxisFontSize: number;
  timeAxisFontSize: number;
  timeAxisFont?: SkFont;
  timeAxisBorderWidth?: number;
  tradingLineLabelFont: SkFont;
  watermarkSvg: SkSVG | null;
}): ITradingViewNativeSkiaResources {
  'worklet';

  const paintStyles = getTradingViewNativeChartScenePaintStyles(colors, {
    timeAxisBorderWidth,
  });
  const paints = {} as Record<ITradingViewNativeChartScenePaint, SkPaint>;
  const fontManager = Skia.FontMgr.System();
  const axisFont =
    timeAxisFont ??
    createTradingViewNativeSkiaFont({
      fontFamily,
      fontManager,
      fontSize: timeAxisFontSize,
    });
  const priceAxisFont = priceAxisTypeface
    ? Skia.Font(priceAxisTypeface, priceAxisFontSize)
    : createTradingViewNativeSkiaFont({
        fontFamily,
        fontManager,
        fontSize: priceAxisFontSize,
      });
  const legendSubscriptFont = priceAxisTypeface
    ? Skia.Font(priceAxisTypeface, legendFont.getSize())
    : null;
  const dataPanelSubscriptFont = priceAxisTypeface
    ? Skia.Font(priceAxisTypeface, TRADING_VIEW_NATIVE_DATA_PANEL_FONT_SIZE)
    : null;
  for (const paintName of Object.keys(
    paintStyles,
  ) as ITradingViewNativeChartScenePaint[]) {
    const style = paintStyles[paintName];
    paints[paintName] = createTradingViewNativeSkiaPaint(style);
  }

  return {
    customPaintSignatures: {},
    customPaints: {},
    dataPanelSubscriptFont,
    fonts: {
      axis: axisFont,
      // The legend's face, which has every glyph of the panel's labels.
      dataPanel: Skia.Font(
        legendFont.getTypeface() ?? undefined,
        TRADING_VIEW_NATIVE_DATA_PANEL_FONT_SIZE,
      ),
      legend: legendFont,
      legendBadge: Skia.Font(
        legendFont.getTypeface() ?? undefined,
        TRADING_VIEW_NATIVE_LEGEND_BADGE_FONT_SIZE,
      ),
      liquidationMapLabel: Skia.Font(
        legendFont.getTypeface() ?? undefined,
        TRADING_VIEW_NATIVE_LIQUIDATION_MAP_LABEL_FONT_SIZE,
      ),
      priceAxis: priceAxisFont,
      referenceLineLabel: Skia.Font(
        legendFont.getTypeface() ?? undefined,
        priceAxisFontSize,
      ),
      tradingLineLabel: tradingLineLabelFont,
      orderLineLabel: Skia.Font(
        legendFont.getTypeface() ?? undefined,
        TRADING_VIEW_NATIVE_ORDER_LINE_LABEL_FONT_SIZE,
      ),
    },
    legendSubscriptFont,
    tabularFigures,
    paints,
    tradeMarkLabelPaths: {
      B: createTradingViewNativeTradeMarkLabelPath('B', legendFont.getSize()),
      S: createTradingViewNativeTradeMarkLabelPath('S', legendFont.getSize()),
    },
    watermarkPaint: Skia.Paint(),
    watermarkSvg,
  };
}

function synchronizeTradingViewNativeSkiaCustomPaints({
  customPaintStyles,
  resources,
}: {
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  resources: ITradingViewNativeSkiaResources;
}) {
  'worklet';

  const nextCustomPaints: Record<string, SkPaint> = {};
  const nextCustomPaintSignatures: Record<string, string> = {};
  for (const customPaintId of Object.keys(customPaintStyles)) {
    const style = customPaintStyles[customPaintId];
    const signature = getTradingViewNativeSkiaPaintStyleSignature(style);
    if (
      resources.customPaints[customPaintId] &&
      resources.customPaintSignatures[customPaintId] === signature
    ) {
      nextCustomPaints[customPaintId] = resources.customPaints[customPaintId];
    } else {
      resources.customPaints[customPaintId]?.dispose();
      nextCustomPaints[customPaintId] = createTradingViewNativeSkiaPaint(style);
    }
    nextCustomPaintSignatures[customPaintId] = signature;
  }
  for (const customPaintId of Object.keys(resources.customPaints)) {
    if (!nextCustomPaints[customPaintId]) {
      resources.customPaints[customPaintId].dispose();
    }
  }
  resources.customPaints = nextCustomPaints;
  resources.customPaintSignatures = nextCustomPaintSignatures;
}

function getTradingViewNativeSkiaCommandPaint({
  customPaintId,
  fallbackPaint,
  resources,
}: {
  customPaintId?: string;
  fallbackPaint: ITradingViewNativeChartScenePaint;
  resources: ITradingViewNativeSkiaResources;
}): SkPaint {
  'worklet';

  return (
    (customPaintId ? resources.customPaints[customPaintId] : undefined) ??
    resources.paints[fallbackPaint]
  );
}

function drawTradingViewNativeSkiaCommands({
  canvas,
  commands,
  customPaintStyles,
  resources,
}: {
  canvas: SkCanvas;
  commands: ITradingViewNativeSkiaCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  resources: ITradingViewNativeSkiaResources;
}) {
  'worklet';

  synchronizeTradingViewNativeSkiaCustomPaints({
    customPaintStyles,
    resources,
  });

  for (const command of commands) {
    switch (command.kind) {
      case 'circle':
        canvas.drawCircle(
          command.cx,
          command.cy,
          command.radius,
          getTradingViewNativeSkiaCommandPaint({
            customPaintId: command.customPaintId,
            fallbackPaint: command.paint,
            resources,
          }),
        );
        break;
      case 'clipPolygon': {
        const builder = Skia.PathBuilder.Make();
        command.points.forEach((point, index) => {
          if (index === 0) builder.moveTo(point.x, point.y);
          else builder.lineTo(point.x, point.y);
        });
        builder.close();
        const path = builder.build();
        builder.dispose();
        canvas.save();
        canvas.clipPath(path, ClipOp.Intersect, true);
        path.dispose();
        break;
      }
      case 'clip':
        canvas.save();
        canvas.clipRect(
          Skia.XYWHRect(
            command.rect.x,
            command.rect.y,
            command.rect.width,
            command.rect.height,
          ),
          ClipOp.Intersect,
          true,
        );
        break;
      case 'line':
        canvas.drawLine(
          command.x1,
          command.y1,
          command.x2,
          command.y2,
          getTradingViewNativeSkiaCommandPaint({
            customPaintId: command.customPaintId,
            fallbackPaint: command.paint,
            resources,
          }),
        );
        break;
      case 'linearGradientRect': {
        const paint = Skia.Paint();
        const shader = Skia.Shader.MakeLinearGradient(
          { x: command.rect.x, y: command.rect.y },
          {
            x: command.rect.x,
            y: command.rect.y + command.rect.height,
          },
          command.colors.map((color) => Skia.Color(color)),
          null,
          TileMode.Clamp,
        );
        paint.setShader(shader);
        canvas.drawRect(
          Skia.XYWHRect(
            command.rect.x,
            command.rect.y,
            command.rect.width,
            command.rect.height,
          ),
          paint,
        );
        shader.dispose();
        paint.dispose();
        break;
      }
      case 'polygon':
      case 'polyline': {
        const firstPoint = command.points[0];
        if (!firstPoint) {
          break;
        }
        const builder = Skia.PathBuilder.Make();
        builder.moveTo(firstPoint.x, firstPoint.y);
        for (let index = 1; index < command.points.length; index += 1) {
          const point = command.points[index];
          builder.lineTo(point.x, point.y);
        }
        if (command.kind === 'polygon') {
          builder.close();
        }
        const path = builder.build();
        builder.dispose();
        canvas.drawPath(
          path,
          getTradingViewNativeSkiaCommandPaint({
            customPaintId: command.customPaintId,
            fallbackPaint: command.paint,
            resources,
          }),
        );
        path.dispose();
        break;
      }
      case 'rect':
      case 'roundRect': {
        const rect = Skia.XYWHRect(
          command.x,
          command.y,
          command.width,
          command.height,
        );
        const paint = getTradingViewNativeSkiaCommandPaint({
          customPaintId: command.customPaintId,
          fallbackPaint: command.paint,
          resources,
        });
        if (command.kind === 'roundRect')
          canvas.drawRRect(
            Skia.RRectXY(rect, command.radius, command.radius),
            paint,
          );
        else canvas.drawRect(rect, paint);
        break;
      }
      case 'restore':
        canvas.restore();
        break;
      case 'text': {
        const { text } = command;
        const { font, layout } = getChartTextLayout(
          text,
          command.font,
          resources,
        );
        const bounds = command.centerInk ? font.measureText(text) : undefined;
        let verticalOffset = bounds ? bounds.y + bounds.height / 2 : 0;
        if (command.font === 'legendBadge') {
          const { ascent, descent } = font.getMetrics();
          verticalOffset = (ascent + descent) / 2;
        }
        let x = command.x;
        if (bounds && command.centerInk === true) {
          x -= layout ? layout.width / 2 : bounds.x + bounds.width / 2;
        }
        drawChartText(
          canvas,
          text,
          x,
          command.y - verticalOffset,
          getTradingViewNativeSkiaCommandPaint({
            customPaintId: command.customPaintId,
            fallbackPaint: command.paint,
            resources,
          }),
          font,
          layout,
        );
        break;
      }
      case 'tradeMarkLabel': {
        const path = resources.tradeMarkLabelPaths[command.label];
        if (path) {
          canvas.save();
          canvas.translate(command.cx, command.cy);
          if (command.scale) canvas.scale(command.scale, command.scale);
          canvas.drawPath(
            path,
            getTradingViewNativeSkiaCommandPaint({
              customPaintId: command.customPaintId,
              fallbackPaint: command.paint,
              resources,
            }),
          );
          canvas.restore();
        }
        break;
      }
      case 'watermark':
        if (resources.watermarkSvg) {
          canvas.save();
          // Skia keeps LogoIllus.svg at its absolute size regardless of the container.
          canvas.translate(
            command.rect.x + (command.rect.width - WATERMARK_WIDTH) / 2,
            command.rect.y + (command.rect.height - WATERMARK_HEIGHT) / 2,
          );
          resources.watermarkPaint.setAlphaf(command.opacity);
          canvas.saveLayer(resources.watermarkPaint);
          canvas.drawSvg(
            resources.watermarkSvg,
            WATERMARK_WIDTH,
            WATERMARK_HEIGHT,
          );
          canvas.restore();
          canvas.restore();
        }
        break;
      default:
        command satisfies never;
    }
  }
}

// Let Skia failures reach the caller's render guard so it can replace the canvas.
export function createTradingViewNativeSkiaCommandPicture({
  commands,
  customPaintStyles,
  resources,
  width,
  height,
}: {
  commands: ITradingViewNativeSkiaCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  resources: ITradingViewNativeSkiaResources;
  width: number;
  height: number;
}): SkPicture {
  'worklet';
  return createPicture(
    (canvas) => {
      'worklet';
      drawTradingViewNativeSkiaCommands({
        canvas,
        commands,
        customPaintStyles,
        resources,
      });
    },
    { width, height },
  );
}

export function createTradingViewNativeSkiaPicture({
  resources,
  drawings,
  drawingText,
  onScene,
  ...sceneOptions
}: Omit<IBuildTradingViewNativeChartSceneOptions, 'measureTextWidth'> & {
  resources: ITradingViewNativeSkiaResources;
  drawings?: IDrawingRenderState;
  drawingText?: IDrawingCanvasText;
  onScene?: (scene: ITradingViewNativeChartScene) => void;
}): SkPicture {
  'worklet';

  const scene = buildTradingViewNativeChartScene({
    ...sceneOptions,
    chartDrawings: drawings?.drawings,
    measureTextWidth: (text, font) =>
      measureChartTextWidth(text, font, resources),
  });

  onScene?.(scene);

  const pictureSize =
    sceneOptions.height > 0 && sceneOptions.width > 0
      ? {
          height: sceneOptions.height,
          width: sceneOptions.width,
        }
      : undefined;

  return createPicture((canvas) => {
    'worklet';

    drawTradingViewNativeSkiaCommands({
      canvas,
      commands: scene.commands,
      customPaintStyles: scene.customPaintStyles,
      resources,
    });
    if (drawings && scene.layout && sceneOptions.points.length)
      drawNativeChartDrawings(
        canvas,
        drawings,
        {
          layout: scene.layout,
          viewport: scene.viewport,
          points: sceneOptions.points,
          interval: sceneOptions.candleIntervalSeconds,
          priceDecimalPlaces: sceneOptions.priceDecimalPlaces,
          size: { width: sceneOptions.width, height: sceneOptions.height },
          showPriceAxis: sceneOptions.chartSettings?.options.yAxis,
          text: drawingText,
        },
        resources.fonts.legend,
        sceneOptions.chartSettings?.background.colors[0] ?? '#ffffff',
        resources.tabularFigures,
      );
  }, pictureSize);
}
