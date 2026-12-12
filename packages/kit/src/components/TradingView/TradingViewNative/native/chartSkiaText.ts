// cspell:ignore Skia

import type { ITradingViewNativeSkiaResources } from './chartSkiaRenderer';
import type { ITradingViewNativeChartSceneFont } from '../utils/chartScene';
import type {
  SkCanvas,
  SkFont,
  SkPaint,
  SkPoint,
} from '@shopify/react-native-skia';

type ITradingViewNativeSkiaMeasurementFont = Pick<
  SkFont,
  'getGlyphIDs' | 'getGlyphWidths' | 'measureText'
>;

export interface ITradingViewNativeSkiaDigitMetrics {
  // Widest digit advance, reserved for every digit slot.
  advance: number;
  // Rightmost digit ink, which can only overflow from the last slot.
  inkRight: number;
}

// SkCanvas.drawText skips OpenType shaping. The bundled Inter-Regular font
// exposes its tnum digit alternates at U+E071 through U+E07A.
export function getInterTabularFigures(text: string): string {
  'worklet';

  return text.replace(/[0-9]/g, (digit) =>
    String.fromCharCode(0xe0_71 + digit.charCodeAt(0) - 48),
  );
}

// Native canvas text bypasses fontVariant. Use the real Inter alternates
// when available and equal digit advances in the selected system or locale font.
export function layoutChartTabularText(
  text: string,
  font: SkFont,
  enabled: boolean,
  inter = false,
) {
  'worklet';

  if (!enabled || !/[0-9]/.test(text)) return undefined;
  const characters = Array.from(text);
  const glyphs = font.getGlyphIDs(
    inter ? getInterTabularFigures(text) : text,
    characters.length,
  );
  const advances = font.getGlyphWidths(glyphs);
  const digitWidth = inter
    ? 0
    : Math.max(...font.getGlyphWidths(font.getGlyphIDs('0123456789')));
  const positions: SkPoint[] = [];
  let width = 0;
  for (let i = 0; i < characters.length; i += 1) {
    const advance = advances[i];
    const slot =
      !inter && characters[i] >= '0' && characters[i] <= '9'
        ? digitWidth
        : advance;
    positions.push({ x: width + (slot - advance) / 2, y: 0 });
    width += slot;
  }
  return { glyphs, positions, width };
}

export function drawChartText(
  canvas: SkCanvas,
  text: string,
  x: number,
  y: number,
  paint: SkPaint,
  font: SkFont,
  layout?: ReturnType<typeof layoutChartTabularText>,
) {
  'worklet';

  if (layout)
    canvas.drawGlyphs(layout.glyphs, layout.positions, x, y, font, paint);
  else canvas.drawText(text, x, y, paint, font);
}

export function getTradingViewNativeSkiaDigitMetrics(
  font: ITradingViewNativeSkiaMeasurementFont,
): ITradingViewNativeSkiaDigitMetrics {
  'worklet';

  const digits = '0123456789';
  const advances = font.getGlyphWidths(font.getGlyphIDs(digits));
  let advance = 0;
  let inkRight = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const bounds = font.measureText(digits[index]);
    advance = Math.max(advance, advances[index]);
    inkRight = Math.max(inkRight, bounds.x + bounds.width);
  }
  return { advance, inkRight };
}

export function getTradingViewNativeSkiaDigitWidth(
  font: ITradingViewNativeSkiaMeasurementFont,
): number {
  'worklet';

  const { advance, inkRight } = getTradingViewNativeSkiaDigitMetrics(font);
  return Math.max(advance, inkRight);
}

export function getTradingViewNativeSkiaPriceAxisLabelWidth(
  text: string,
  font: ITradingViewNativeSkiaMeasurementFont,
  // A single width reserves it for every digit slot, as LightweightChart does.
  digitWidthOrMetrics: number | ITradingViewNativeSkiaDigitMetrics,
): number {
  'worklet';

  const digitMetrics =
    typeof digitWidthOrMetrics === 'number'
      ? { advance: digitWidthOrMetrics, inkRight: digitWidthOrMetrics }
      : digitWidthOrMetrics;
  const bounds = font.measureText(text);
  const advances = font.getGlyphWidths(font.getGlyphIDs(text));
  let reservedAdvance = 0;
  let extraDigitWidth = 0;
  let lastDigitInkOverflow = 0;
  let glyphIndex = 0;
  for (const character of text) {
    const advance = advances[glyphIndex];
    const code = character.charCodeAt(0);
    const isDigit = code >= 48 && code <= 57;
    const extra = isDigit ? Math.max(digitMetrics.advance - advance, 0) : 0;
    reservedAdvance += advance + extra;
    extraDigitWidth += extra;
    // Earlier ink overlaps the next slot. Skia also rounds single-glyph bounds
    // out to whole points, so adding this per digit over-reserves the axis.
    lastDigitInkOverflow = isDigit
      ? Math.max(digitMetrics.inkRight - (advance + extra), 0)
      : 0;
    glyphIndex += 1;
  }
  // Candidate labels use "8", but proportional digits can have wider advances or ink.
  return Math.max(
    reservedAdvance + lastDigitInkOverflow,
    bounds.x + bounds.width + extraDigitWidth,
    0,
  );
}

export function getTradingViewNativeSkiaTextFont(
  text: string,
  font: SkFont,
  subscriptFont?: SkFont | null,
): SkFont {
  'worklet';

  // Keep localized labels on the legend font and use one font for compact values.
  if (subscriptFont && /[₀-₉]/.test(text) && /^[0-9₀-₉.+-]+$/.test(text)) {
    return subscriptFont;
  }
  return font;
}

// Compact prices (0.0₄12) in the legend and the summary panel take the price
// axis face, which has the subscript digits, at the size of their text.
function getChartSubscriptFont(
  role: ITradingViewNativeChartSceneFont,
  resources: ITradingViewNativeSkiaResources,
): SkFont | null {
  'worklet';

  if (role === 'legend') return resources.legendSubscriptFont;
  if (role === 'dataPanel') return resources.dataPanelSubscriptFont;
  return null;
}

export function getChartTextLayout(
  text: string,
  role: ITradingViewNativeChartSceneFont,
  resources: ITradingViewNativeSkiaResources,
) {
  'worklet';

  const subscriptFont = getChartSubscriptFont(role, resources);
  const font = getTradingViewNativeSkiaTextFont(
    text,
    resources.fonts[role],
    subscriptFont,
  );
  const useInterDigits =
    !!resources.legendSubscriptFont &&
    (role === 'priceAxis' || font === subscriptFont);
  const layout = layoutChartTabularText(
    text,
    font,
    resources.tabularFigures,
    useInterDigits,
  );
  return { font, layout };
}

export function measureChartTextWidth(
  text: string,
  role: ITradingViewNativeChartSceneFont,
  resources: ITradingViewNativeSkiaResources,
) {
  'worklet';

  const { font, layout } = getChartTextLayout(text, role, resources);
  return layout?.width ?? font.measureText(text).width;
}
