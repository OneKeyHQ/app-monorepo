// cspell:ignore Alphaf Skia XYWH

import {
  formatTradingViewNativePriceTick,
  getTradingViewNativeCurrentPriceAxisLabel,
} from '../utils/chartLayout';

import {
  createTradingViewNativeSkiaFontForText,
  createTradingViewNativeSkiaPicture,
  createTradingViewNativeSkiaResources,
  getTradingViewNativeSkiaLegendText,
  getTradingViewNativeSkiaPaintStyleSignature,
} from './chartSkiaRenderer';
import {
  getTradingViewNativeSkiaDigitMetrics,
  getTradingViewNativeSkiaDigitWidth,
  getTradingViewNativeSkiaPriceAxisLabelWidth,
  getTradingViewNativeSkiaTextFont,
} from './chartSkiaText';

import type {
  IBuildTradingViewNativeChartSceneOptions,
  ITradingViewNativeChartScene,
  ITradingViewNativeChartScenePaintStyle,
} from '../utils/chartScene';
import type { SkFont, SkTypeface } from '@shopify/react-native-skia';

const mockBuildTradingViewNativeChartScene = jest.fn<
  ITradingViewNativeChartScene,
  [unknown]
>();
const mockCreatePaint = jest.fn(() => ({
  dispose: jest.fn(),
  getAlphaf: jest.fn(() => 1),
  setAlphaf: jest.fn(),
  setAntiAlias: jest.fn(),
  setColor: jest.fn(),
  setPathEffect: jest.fn(),
  setShader: jest.fn(),
  setStrokeCap: jest.fn(),
  setStrokeJoin: jest.fn(),
  setStrokeWidth: jest.fn(),
  setStyle: jest.fn(),
}));
const mockPath = {
  dispose: jest.fn(),
};
const mockPathBuilder = {
  build: jest.fn(() => mockPath),
  close: jest.fn(),
  dispose: jest.fn(),
  lineTo: jest.fn(),
  moveTo: jest.fn(),
};
const mockMakeFromSVGString = jest.fn((svg: string) => ({
  svg,
  computeTightBounds: jest.fn(() => ({ x: 2, y: 3, width: 6, height: 10 })),
  dispose: jest.fn(),
}));
const mockMakeBuilderFromPath = jest.fn((source: { svg: string }) => {
  const builtPath = { svg: source.svg };
  return {
    builtPath,
    build: jest.fn(() => builtPath),
    dispose: jest.fn(),
    offset: jest.fn(),
    transform: jest.fn(),
  };
});
const mockScaleMatrix = jest.fn((x: number, y: number) => ({ x, y }));
const mockGradientShader = { dispose: jest.fn() };
const mockSetFontHinting = jest.fn<void, [string, number]>();
let mockFontGlyphsByFamily: Record<string, string> = {};
let mockFontDisposeByFamily: Record<string, jest.Mock> = {};
let mockFallbackFontFamilyByRequest: Record<string, string> = {};
let mockFallbackTypefaceDisposeByFamily: Record<string, jest.Mock> = {};
let mockHasMatchFamilyStyleCharacter = true;
let mockSystemFontFamilies: string[] = [];
const mockCountFontFamilies = jest.fn(() => mockSystemFontFamilies.length);
const mockGetFontFamilyName = jest.fn(
  (index: number) => mockSystemFontFamilies[index],
);
const mockMatchFamilyStyleCharacter = jest.fn(
  (
    _fontFamily: string,
    _fontStyle: unknown,
    bcp47: string[],
    character: number,
  ) => {
    const fallbackFontFamily =
      mockFallbackFontFamilyByRequest[
        `${bcp47.at(-1) ?? ''}:${String.fromCodePoint(character)}`
      ];
    if (!fallbackFontFamily) {
      return null;
    }
    const dispose = jest.fn();
    mockFallbackTypefaceDisposeByFamily[fallbackFontFamily] = dispose;
    return { dispose, fontFamily: fallbackFontFamily };
  },
);
const mockSkiaFont = jest.fn<SkFont, [{ fontFamily: string }, number]>(
  (typeface: { fontFamily: string }, fontSize: number) => {
    const dispose = jest.fn();
    mockFontDisposeByFamily[typeface.fontFamily] = dispose;
    return {
      dispose,
      fontFamily: typeface.fontFamily,
      fontSize,
      setEmbolden: jest.fn(),
      setHinting: (hinting: number) =>
        mockSetFontHinting(typeface.fontFamily, hinting),
      getSize: () => fontSize,
      getMetrics: () => ({ ascent: -8, descent: 8 }),
      getTypeface: () => typeface,
      getGlyphIDs: (text: string) =>
        Array.from(text).map((character) =>
          character.charCodeAt(0) <= 127 ||
          mockFontGlyphsByFamily[typeface.fontFamily]?.includes(character)
            ? 1
            : 0,
        ),
      getGlyphWidths: (glyphs: number[]) => glyphs.map(() => 7),
      measureText: (text: string) => ({
        width: text.length * (typeface.fontFamily === 'Inter' ? 2 : 1),
      }),
    } as unknown as SkFont;
  },
);
const mockCanvas = {
  drawGlyphs: jest.fn(),
  clipRect: jest.fn(),
  drawCircle: jest.fn(),
  drawLine: jest.fn(),
  drawPath: jest.fn(),
  drawRect: jest.fn(),
  drawSvg: jest.fn(),
  drawText: jest.fn(),
  restore: jest.fn(),
  save: jest.fn(),
  saveLayer: jest.fn(),
  translate: jest.fn(),
};

jest.mock('../utils/chartScene', () => ({
  buildTradingViewNativeChartScene: (options: unknown) =>
    mockBuildTradingViewNativeChartScene(options),
  getTradingViewNativeChartScenePaintStyles: () => ({
    background: {
      color: '#000000',
      opacity: 1,
    },
  }),
}));

jest.mock('@shopify/react-native-skia', () => ({
  ClipOp: { Intersect: 0 },
  FontHinting: { None: 0 },
  FontSlant: { Upright: 0 },
  FontWeight: { Normal: 0 },
  FontWidth: { Normal: 0 },
  PaintStyle: { Stroke: 1 },
  Skia: {
    Color: (color: string) => color,
    Matrix: () => ({ scale: mockScaleMatrix }),
    Font: (typeface: { fontFamily: string }, fontSize: number) =>
      mockSkiaFont(typeface, fontSize),
    FontMgr: {
      System: () => {
        const fontManager = {
          countFamilies: () => mockCountFontFamilies(),
          getFamilyName: (index: number) => mockGetFontFamilyName(index),
          matchFamilyStyle: (fontFamily: string) => ({ fontFamily }),
        };
        return mockHasMatchFamilyStyleCharacter
          ? {
              ...fontManager,
              matchFamilyStyleCharacter: (
                fontFamily: string,
                fontStyle: unknown,
                bcp47: string[],
                character: number,
              ) =>
                mockMatchFamilyStyleCharacter(
                  fontFamily,
                  fontStyle,
                  bcp47,
                  character,
                ),
            }
          : fontManager;
      },
    },
    Paint: () => mockCreatePaint(),
    Path: {
      MakeFromSVGString: (svg: string) => mockMakeFromSVGString(svg),
    },
    PathBuilder: {
      Make: () => mockPathBuilder,
      MakeFromPath: (source: { svg: string }) =>
        mockMakeBuilderFromPath(source),
    },
    PathEffect: { MakeDash: jest.fn() },
    Shader: { MakeLinearGradient: jest.fn(() => mockGradientShader) },
    XYWHRect: (x: number, y: number, width: number, height: number) => ({
      height,
      width,
      x,
      y,
    }),
  },
  StrokeCap: { Round: 1, Square: 2 },
  StrokeJoin: { Bevel: 1, Round: 2 },
  TileMode: { Clamp: 0 },
  createPicture: (
    draw: (canvas: typeof mockCanvas) => void,
    pictureSize?: { height: number; width: number },
  ) => {
    draw(mockCanvas);
    return { pictureSize };
  },
}));

const viewport = {
  offset: 0,
  zoomScale: 1,
};

function createScene(
  overrides: Partial<ITradingViewNativeChartScene> = {},
): ITradingViewNativeChartScene {
  return {
    autoPriceRange: null,
    commands: [],
    crosshairPointIndex: null,
    crosshairPosition: null,
    customPaintStyles: {},
    priceAxisWidth: 40,
    subIndicatorLegendHitRegions: [],
    viewport,
    visiblePointRange: { endIndex: 0, startIndex: 0 },
    ...overrides,
  };
}

function createResources({
  legendFont = mockSkiaFont({ fontFamily: 'System' }, 11),
  priceAxisTypeface = null,
  tabularFigures,
}: {
  legendFont?: ReturnType<typeof mockSkiaFont>;
  priceAxisTypeface?: SkTypeface | null;
  tabularFigures?: boolean;
} = {}) {
  return createTradingViewNativeSkiaResources({
    colors: {
      axisText: '#999999',
      background: '#000000',
      grid: '#222222',
      line: '#ffffff',
    },
    fontFamily: 'System',
    legendFont,
    priceAxisTypeface,
    tabularFigures,
    priceAxisFontSize: 12,
    timeAxisFontSize: 12,
    tradingLineLabelFont: mockSkiaFont({ fontFamily: 'System' }, 12),
    watermarkSvg: null,
  });
}

function createPicture(
  resources: ReturnType<typeof createTradingViewNativeSkiaResources>,
  compactPriceLabels = false,
) {
  return createTradingViewNativeSkiaPicture({
    compactPriceLabels,
    candleIntervalSeconds: 60,
    candleLabels: {
      close: 'C',
      high: 'H',
      low: 'L',
      open: 'O',
    },
    chartType: 'candlestick',
    crosshair: { visible: false, x: 0, y: 0 },
    hasVolume: false,
    height: 100,
    indicatorSeries: [],
    points: [],
    priceAxisWidth: 40,
    resources,
    subIndicatorPanes: [],
    viewport,
    watermarkOpacity: 0,
    width: 200,
  });
}

describe('TradingViewNative Skia scene renderer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFontGlyphsByFamily = {};
    mockFontDisposeByFamily = {};
    mockFallbackFontFamilyByRequest = {};
    mockFallbackTypefaceDisposeByFamily = {};
    mockHasMatchFamilyStyleCharacter = true;
    mockSystemFontFamilies = [];
  });

  it('reserves rounded-out digit ink once instead of per digit', () => {
    // Skia returns single-glyph ink bounds rounded out to whole points.
    const font = {
      getGlyphIDs: (text: string) =>
        Array.from(text, (character) => character.charCodeAt(0)),
      getGlyphWidths: (glyphs: number[]) =>
        glyphs.map((glyph) => {
          if (glyph === 52) return 8;
          if (glyph === 46) return 3;
          return 7;
        }),
      measureText: (text: string) =>
        text === '888.888'
          ? { x: -1, y: -10, height: 12, width: 46 }
          : { x: -1, y: -10, height: 12, width: 10 },
    };
    const digitMetrics = getTradingViewNativeSkiaDigitMetrics(font);

    expect(digitMetrics).toEqual({ advance: 8, inkRight: 9 });
    // Six 8pt digit slots and the dot, plus 1pt of ink past the last slot.
    expect(
      getTradingViewNativeSkiaPriceAxisLabelWidth(
        '888.888',
        font,
        digitMetrics,
      ),
    ).toBe(52);
    // A single digit width keeps reserving it for every digit slot.
    expect(
      getTradingViewNativeSkiaPriceAxisLabelWidth(
        '888.888',
        font,
        getTradingViewNativeSkiaDigitWidth(font),
      ),
    ).toBe(57);
  });

  it.each([
    { fourAdvance: 8, fourRight: 8, eightAdvance: 8, expectedWidth: 59 },
    { fourAdvance: 8, fourRight: 8, eightAdvance: 7, expectedWidth: 59 },
    { fourAdvance: 8, fourRight: 9, eightAdvance: 8, expectedWidth: 60 },
  ])(
    'reserves numeric label width for proportional advances and ink: %j',
    ({ fourAdvance, fourRight, eightAdvance, expectedWidth }) => {
      const font = {
        getGlyphIDs: (text: string) =>
          Array.from(text, (character) => character.charCodeAt(0)),
        getGlyphWidths: (glyphs: number[]) =>
          glyphs.map((glyph) => {
            if (glyph === 52) return fourAdvance;
            if (glyph === 46) return 3;
            return eightAdvance;
          }),
        measureText: (text: string) => {
          let width = eightAdvance - 1;
          if (text === '88888.88') width = eightAdvance * 7 + 2;
          if (text === '4') width = fourRight;
          return { x: 0, y: -8, height: 8, width };
        },
      };
      const digitMetrics = getTradingViewNativeSkiaDigitMetrics(font);
      const reservedWidth = getTradingViewNativeSkiaPriceAxisLabelWidth(
        '88888.88',
        font,
        digitMetrics,
      );

      for (const [price, decimals] of [
        [80_311, 1],
        [3012.5, 2],
      ]) {
        const widthFor = (value: number) =>
          getTradingViewNativeSkiaPriceAxisLabelWidth(
            getTradingViewNativeCurrentPriceAxisLabel(
              formatTradingViewNativePriceTick(value, 4, decimals),
              decimals,
            ),
            font,
            digitMetrics,
          );
        expect(widthFor(price)).toBe(widthFor(price + 10 ** -decimals));
      }
      expect(reservedWidth).toBe(expectedWidth);
      expect(reservedWidth).toBeGreaterThanOrEqual(
        fourAdvance * 6 + 3 + fourRight,
      );
    },
  );

  it('preserves signs, subscript digits, suffix overhangs, and empty labels when reserving digit width', () => {
    const font = {
      getGlyphIDs: (text: string) =>
        Array.from(text, (character) => character.charCodeAt(0)),
      getGlyphWidths: (glyphs: number[]) => glyphs.map(() => 3),
      measureText: (text: string) => ({
        x: 0,
        y: 0,
        height: 8,
        width: text ? 16 : 0,
      }),
    };

    expect(getTradingViewNativeSkiaPriceAxisLabelWidth('-8.₆K', font, 8)).toBe(
      21,
    );
    expect(getTradingViewNativeSkiaPriceAxisLabelWidth('', font, 8)).toBe(0);
  });

  it.each([65.6, 93])(
    'centers the fixed-size logo within a %s point watermark rect',
    (width) => {
      const height = (width * 25) / 82;
      const resources = createResources();
      resources.watermarkSvg = {
        __typename__: 'SVG',
        width: () => 82,
        height: () => 25,
        dispose: jest.fn(),
        [Symbol.dispose]: jest.fn(),
      };
      mockBuildTradingViewNativeChartScene.mockReturnValueOnce(
        createScene({
          commands: [
            {
              kind: 'watermark',
              opacity: 0.12,
              rect: { x: 100 - width / 2, y: 50 - height / 2, width, height },
            },
          ],
        }),
      );

      createPicture(resources);

      expect(mockCanvas.translate).toHaveBeenCalledWith(59, 37.5);
      expect(mockCanvas.drawSvg).toHaveBeenCalledWith(
        resources.watermarkSvg,
        82,
        25,
      );
    },
  );

  it.each(['B', 'S'] as const)(
    'draws %s as a centered vector without font metrics or reparsing on redraw',
    (label) => {
      const resources = createResources();
      mockBuildTradingViewNativeChartScene.mockReturnValue(
        createScene({
          commands: [
            {
              kind: 'tradeMarkLabel',
              label,
              cx: 50,
              cy: 30,
              customPaintId: 'chart.tradeMarks.text',
              paint: 'currentPriceLabelText',
            },
          ],
          customPaintStyles: {
            'chart.tradeMarks.text': { color: '#FFFFFF', opacity: 1 },
          },
        }),
      );
      const builders = mockMakeBuilderFromPath.mock.results.map(
        (result) => result.value as ReturnType<typeof mockMakeBuilderFromPath>,
      );
      for (const builder of builders) {
        expect(builder.offset).toHaveBeenCalledWith(-5, -8);
        expect(builder.transform).not.toHaveBeenCalled();
        expect(builder.dispose).toHaveBeenCalledTimes(1);
      }
      for (const result of mockMakeFromSVGString.mock.results) {
        const source = result.value as ReturnType<typeof mockMakeFromSVGString>;
        expect(source.dispose).toHaveBeenCalledTimes(1);
      }
      mockMakeFromSVGString.mockClear();

      createPicture(resources);
      createPicture(resources);

      expect(mockCanvas.translate).toHaveBeenCalledWith(50, 30);
      expect(mockCanvas.drawPath).toHaveBeenCalledWith(
        resources.tradeMarkLabelPaths[label],
        resources.customPaints['chart.tradeMarks.text'],
      );
      expect(mockCanvas.drawText).not.toHaveBeenCalled();
      expect(mockMakeFromSVGString).not.toHaveBeenCalled();
      expect(mockCanvas.save).toHaveBeenCalledTimes(2);
      expect(mockCanvas.restore).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    { fontSize: 5.5, scale: 0.5 },
    { fontSize: 22, scale: 2 },
  ])(
    'scales both labels to the $fontSize px legend font around their visible centers',
    ({ fontSize, scale }) => {
      createResources({
        legendFont: mockSkiaFont({ fontFamily: 'System' }, fontSize),
      });

      expect(mockMakeFromSVGString).toHaveBeenCalledTimes(2);
      expect(mockScaleMatrix).toHaveBeenCalledTimes(2);
      expect(mockScaleMatrix).toHaveBeenCalledWith(scale, scale);
      for (const result of mockMakeBuilderFromPath.mock.results) {
        const builder = result.value as ReturnType<
          typeof mockMakeBuilderFromPath
        >;
        expect(builder.offset).toHaveBeenCalledWith(-5, -8);
        expect(builder.transform).toHaveBeenCalledWith({ x: scale, y: scale });
        expect(builder.offset.mock.invocationCallOrder[0]).toBeLessThan(
          builder.transform.mock.invocationCallOrder[0],
        );
      }
    },
  );

  it('keeps the primary font without requesting a fallback when it has every glyph', () => {
    const legendText = '开高低收';
    mockFontGlyphsByFamily.System = legendText;

    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh-CN',
      requiredText: legendText,
    });

    expect(font).toEqual(expect.objectContaining({ fontFamily: 'System' }));
    expect(mockMatchFamilyStyleCharacter).not.toHaveBeenCalled();
    expect(mockFontDisposeByFamily.System).not.toHaveBeenCalled();
  });

  it('keeps the primary font when the system has no fallback', () => {
    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh-CN',
      requiredText: '开高低收',
    });

    expect(font).toEqual(expect.objectContaining({ fontFamily: 'System' }));
    expect(mockMatchFamilyStyleCharacter).toHaveBeenCalledTimes(4);
    expect(mockCountFontFamilies).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.System).not.toHaveBeenCalled();
  });

  it.each([
    { locale: 'hi-IN', text: 'खरीद 100 TOKEN', family: 'Noto Sans Devanagari' },
    { locale: 'bn-BD', text: 'কেনা 100 TOKEN', family: 'Noto Sans Bengali' },
    { locale: 'th-TH', text: 'ซื้อ 100 TOKEN', family: 'Noto Sans Thai' },
  ])(
    'includes $locale trade text in font fallback with Latin candle labels',
    ({ locale, text, family }) => {
      const requiredText = getTradingViewNativeSkiaLegendText({
        candleLabels: { open: 'O', high: 'H', low: 'L', close: 'C' },
        chartComponents: [
          {
            id: 'trades',
            type: 'tradeMarks',
            props: {
              marks: [{ id: 'buy', label: 'B', text: `${text}\n`, time: 1 }],
            },
          },
        ],
      });
      mockFontGlyphsByFamily.System = '…';
      mockFontGlyphsByFamily[family] = `${text}…`;
      for (const character of text) {
        mockFallbackFontFamilyByRequest[`${locale}:${character}`] = family;
      }
      const font = createTradingViewNativeSkiaFontForText({
        fontFamily: 'System',
        fontSize: 11,
        locale,
        requiredText,
      });
      expect(requiredText).not.toContain('\n');
      expect(requiredText).toContain('…');
      expect(font).toEqual(expect.objectContaining({ fontFamily: family }));
    },
  );

  it('keeps required legend glyphs stable across reordered trades', () => {
    const candleLabels = { open: 'O', high: 'H', low: 'L', close: 'C' };
    const marks = [
      { id: 'buy', label: 'B' as const, text: 'Buy 100 TOKEN', time: 1 },
      { id: 'sell', label: 'S' as const, text: 'Sell 10 TOKEN', time: 2 },
    ];
    expect(
      getTradingViewNativeSkiaLegendText({
        candleLabels,
        chartComponents: [
          { id: 'trades', type: 'tradeMarks', props: { marks } },
        ],
      }),
    ).toBe(
      getTradingViewNativeSkiaLegendText({
        candleLabels,
        chartComponents: [
          {
            id: 'trades',
            type: 'tradeMarks',
            props: { marks: marks.toReversed() },
          },
        ],
      }),
    );
  });

  it('covers the crosshair data panel labels with the legend font', () => {
    const requiredText = getTradingViewNativeSkiaLegendText({
      candleLabels: {
        open: 'O',
        high: 'H',
        low: 'L',
        close: 'C',
        dataPanel: {
          amplitude: '振幅',
          change: '涨跌',
          changePercent: '涨跌幅 %',
          close: '收盘价',
          high: '最高价',
          low: '最低价',
          open: '开盘价',
          price: '价格',
          time: '时间',
          volume: '成交量',
        },
      },
    });

    for (const character of '振幅涨跌收盘价最高低开格时间成交量%') {
      expect(requiredText).toContain(character);
    }
    expect(requiredText).not.toContain(' ');
  });

  it.each([
    ['the requested family', 'System', 'OHLC'],
    ['a fallback family', 'PingFang SC', '开高低收'],
  ])('draws words unhinted with %s', (_name, expectedFamily, requiredText) => {
    mockFontGlyphsByFamily['PingFang SC'] = '开高低收';
    for (const character of '开高低收') {
      mockFallbackFontFamilyByRequest[`zh-CN:${character}`] = 'PingFang SC';
    }

    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh-CN',
      requiredText,
    });

    expect(font).toEqual(
      expect.objectContaining({ fontFamily: expectedFamily }),
    );
    expect(mockSetFontHinting).toHaveBeenLastCalledWith(expectedFamily, 0);
  });

  it('scans system fonts when the native fallback API is unavailable', () => {
    const legendText = '开高低收';
    mockHasMatchFamilyStyleCharacter = false;
    mockSystemFontFamilies = ['Partial', 'PingFang SC', 'Later'];
    mockFontGlyphsByFamily.Partial = '开高';
    mockFontGlyphsByFamily['PingFang SC'] = legendText;
    mockFontGlyphsByFamily.Later = legendText;

    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh-CN',
      requiredText: legendText,
    });

    expect(font).toEqual(
      expect.objectContaining({ fontFamily: 'PingFang SC' }),
    );
    expect(mockMatchFamilyStyleCharacter).not.toHaveBeenCalled();
    expect(mockCountFontFamilies).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.System).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.Partial).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily['PingFang SC']).not.toHaveBeenCalled();
    expect(mockFontDisposeByFamily.Later).toBeUndefined();
  });

  it.each([
    {
      expectedFontFamily: 'PingFang SC',
      legendText: '开高低收',
      locale: 'zh-CN',
    },
    {
      expectedFontFamily: 'PingFang TC',
      legendText: '開高低收',
      locale: 'zh-TW',
    },
    {
      expectedFontFamily: 'Noto Sans CJK JP',
      legendText: '始高安終',
      locale: 'ja-JP',
    },
    {
      expectedFontFamily: 'Noto Sans CJK KR',
      legendText: '시고저종',
      locale: 'ko-KR',
    },
  ])(
    'passes $locale to select the locale-specific $expectedFontFamily fallback',
    ({ expectedFontFamily, legendText, locale }) => {
      const firstCharacter = Array.from(legendText)[0] ?? '';
      mockFallbackFontFamilyByRequest[`${locale}:${firstCharacter}`] =
        expectedFontFamily;
      mockFontGlyphsByFamily[expectedFontFamily] = legendText;

      const font = createTradingViewNativeSkiaFontForText({
        fontFamily: 'System',
        fontSize: 11,
        locale,
        requiredText: legendText,
      });

      expect(font).toEqual(
        expect.objectContaining({ fontFamily: expectedFontFamily }),
      );
      expect(mockMatchFamilyStyleCharacter).toHaveBeenCalledWith(
        'System',
        expect.any(Object),
        [locale],
        firstCharacter.codePointAt(0),
      );
      expect(mockFontDisposeByFamily.System).toHaveBeenCalledTimes(1);
      expect(
        mockFontDisposeByFamily[expectedFontFamily],
      ).not.toHaveBeenCalled();
      expect(
        mockFallbackTypefaceDisposeByFamily[expectedFontFamily],
      ).toHaveBeenCalledTimes(1);
      expect(mockCountFontFamilies).not.toHaveBeenCalled();
    },
  );

  it('disposes an incomplete fallback before selecting a complete fallback', () => {
    const legendText = '开高低收';
    mockFallbackFontFamilyByRequest['zh-CN:开'] = 'Partial';
    mockFallbackFontFamilyByRequest['zh-CN:高'] = 'Complete';
    mockFontGlyphsByFamily.Partial = '开高';
    mockFontGlyphsByFamily.Complete = legendText;

    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh_CN',
      requiredText: legendText,
    });

    expect(font).toEqual(expect.objectContaining({ fontFamily: 'Complete' }));
    expect(mockFontDisposeByFamily.Partial).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.Complete).not.toHaveBeenCalled();
    expect(mockFallbackTypefaceDisposeByFamily.Partial).toHaveBeenCalledTimes(
      1,
    );
    expect(mockFallbackTypefaceDisposeByFamily.Complete).toHaveBeenCalledTimes(
      1,
    );
  });

  it('scans system fonts when native character matches cannot cover mixed text', () => {
    const requiredText = 'O开क';
    mockFallbackFontFamilyByRequest['zh-CN:开'] = 'NativeCJK';
    mockFallbackFontFamilyByRequest['zh-CN:क'] = 'NativeDevanagari';
    mockFontGlyphsByFamily.NativeCJK = '开';
    mockFontGlyphsByFamily.NativeDevanagari = 'क';
    mockSystemFontFamilies = [
      'System',
      'PartialSystem',
      'CompleteSystem',
      'Later',
    ];
    mockFontGlyphsByFamily.PartialSystem = '开';
    mockFontGlyphsByFamily.CompleteSystem = '开क';
    mockFontGlyphsByFamily.Later = '开क';

    const font = createTradingViewNativeSkiaFontForText({
      fontFamily: 'System',
      fontSize: 11,
      locale: 'zh-CN',
      requiredText,
    });

    expect(font).toEqual(
      expect.objectContaining({ fontFamily: 'CompleteSystem' }),
    );
    expect(font.getGlyphIDs(requiredText)).not.toContain(0);
    expect(mockCountFontFamilies).toHaveBeenCalledTimes(1);
    expect(mockGetFontFamilyName).not.toHaveBeenCalledWith(3);
    expect(mockFontDisposeByFamily.System).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.NativeCJK).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.NativeDevanagari).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.PartialSystem).toHaveBeenCalledTimes(1);
    expect(mockFontDisposeByFamily.CompleteSystem).not.toHaveBeenCalled();
    expect(mockFontDisposeByFamily.Later).toBeUndefined();
    expect(mockFallbackTypefaceDisposeByFamily.NativeCJK).toHaveBeenCalledTimes(
      1,
    );
    expect(
      mockFallbackTypefaceDisposeByFamily.NativeDevanagari,
    ).toHaveBeenCalledTimes(1);
  });

  it('builds resources with the resolved legend font without another lookup', () => {
    const legendFont = mockSkiaFont(
      { fontFamily: 'Anonymous Android fallback' },
      11,
    );
    const resources = createResources({ legendFont });

    expect(resources.fonts.legend).toBe(legendFont);
    expect(mockMatchFamilyStyleCharacter).not.toHaveBeenCalled();
    expect(mockCountFontFamilies).not.toHaveBeenCalled();
    expect(mockGetFontFamilyName).not.toHaveBeenCalled();
  });

  it.each([
    { family: 'System', text: 'Prev close' },
    { family: 'PingFang SC', text: '昨收' },
    { family: 'Noto Sans CJK SC', text: '昨收' },
  ])(
    'measures and draws reference labels with the existing $family system font at the price-axis size',
    ({ family, text }) => {
      mockFontGlyphsByFamily[family] = text;
      const resources = createResources({
        legendFont: mockSkiaFont({ fontFamily: family }, 11),
        priceAxisTypeface: {
          fontFamily: 'Inter',
        } as unknown as SkTypeface,
      });
      mockBuildTradingViewNativeChartScene.mockImplementation((options) => {
        const { measureTextWidth } =
          options as IBuildTradingViewNativeChartSceneOptions;
        expect(measureTextWidth(text, 'referenceLineLabel')).toBe(text.length);
        expect(measureTextWidth('104.00', 'priceAxis')).toBe(12);
        return createScene({
          commands: [
            {
              font: 'referenceLineLabel',
              kind: 'text',
              paint: 'background',
              text,
              x: 10,
              y: 20,
            },
            {
              font: 'priceAxis',
              kind: 'text',
              paint: 'background',
              text: '104.00',
              x: 30,
              y: 20,
            },
          ],
        });
      });

      createPicture(resources);

      expect(resources.fonts.referenceLineLabel).toEqual(
        expect.objectContaining({ fontFamily: family, fontSize: 12 }),
      );
      expect(mockCanvas.drawText).toHaveBeenCalledWith(
        text,
        10,
        20,
        resources.paints.background,
        resources.fonts.referenceLineLabel,
      );
      expect(mockCanvas.drawText).toHaveBeenCalledWith(
        '104.00',
        30,
        20,
        resources.paints.background,
        resources.fonts.priceAxis,
      );
      expect(mockMatchFamilyStyleCharacter).not.toHaveBeenCalled();
    },
  );

  it('measures and draws compact prices with the regular Inter tabular digits', () => {
    const resources = createResources({
      priceAxisTypeface: { fontFamily: 'Inter' } as unknown as SkTypeface,
      tabularFigures: true,
    });
    const font = resources.fonts.priceAxis;
    jest
      .spyOn(font, 'getGlyphIDs')
      .mockImplementation((text) =>
        Array.from(text, (character) => character.charCodeAt(0)),
      );
    jest
      .spyOn(font, 'getGlyphWidths')
      .mockImplementation((glyphs) =>
        glyphs.map((glyph) => (glyph >= 0xe0_71 && glyph <= 0xe0_7a ? 7 : 3)),
      );
    mockBuildTradingViewNativeChartScene.mockImplementation((options) => {
      const { measureTextWidth } =
        options as IBuildTradingViewNativeChartSceneOptions;
      for (const label of ['11111', '48888']) {
        expect(measureTextWidth(label, 'priceAxis')).toBe(35);
      }
      expect(measureTextWidth('50.51', 'priceAxis')).toBe(31);
      return createScene({
        commands: [
          {
            kind: 'text',
            text: '50.51',
            font: 'priceAxis',
            paint: 'axisText',
            x: 20,
            y: 40,
          },
        ],
      });
    });
    createPicture(resources, true);
    expect(mockCanvas.drawGlyphs).toHaveBeenCalledWith(
      [0xe0_76, 0xe0_71, 46, 0xe0_76, 0xe0_72],
      [0, 7, 14, 17, 24].map((x) => ({ x, y: 0 })),
      20,
      40,
      font,
      resources.paints.axisText,
    );
  });

  it('keeps numeric slots equal across chart labels with localized text', () => {
    const resources = createResources({ tabularFigures: true });
    const roles = [
      'axis',
      'legend',
      'legendBadge',
      'tradingLineLabel',
      'referenceLineLabel',
      'orderLineLabel',
    ] as const;
    for (const role of roles) {
      const font = resources.fonts[role];
      jest
        .spyOn(font, 'getGlyphIDs')
        .mockImplementation((text) => Array.from(text, (c) => c.charCodeAt(0)));
      jest
        .spyOn(font, 'getGlyphWidths')
        .mockImplementation((ids) => ids.map((id) => (id === 56 ? 8 : 4)));
    }
    mockBuildTradingViewNativeChartScene.mockImplementation((options) => {
      const { measureTextWidth } =
        options as IBuildTradingViewNativeChartSceneOptions;
      for (const role of roles) {
        expect(measureTextWidth('价1.1', role)).toBe(24);
        expect(measureTextWidth('价8.8', role)).toBe(24);
      }
      return createScene({
        commands: roles.map((font) => ({
          kind: 'text',
          text: '价1.8',
          font,
          paint: 'axisText',
          x: 20,
          y: 40,
        })),
      });
    });
    createPicture(resources);
    for (const role of roles) {
      expect(mockCanvas.drawGlyphs).toHaveBeenCalledWith(
        ['价'.charCodeAt(0), 49, 46, 56],
        [0, 6, 12, 16].map((x) => ({ x, y: 0 })),
        20,
        40,
        resources.fonts[role],
        resources.paints.axisText,
      );
    }
  });

  it.each([false, true])(
    'measures and draws compact indicator values with Inter when system coverage is %s',
    (supported) => {
      mockFontGlyphsByFamily.System = supported ? '₀₁₂₃₄₅₆₇₈₉' : '';
      mockFontGlyphsByFamily.Inter = '₀₁₂₃₄₅₆₇₈₉';
      const priceAxisTypeface = {
        fontFamily: 'Inter',
      } as unknown as SkTypeface;
      const resources = createResources({
        priceAxisTypeface,
      });
      const text = '-0.0₁₀1234';
      mockBuildTradingViewNativeChartScene.mockImplementation((options) => {
        const { measureTextWidth } =
          options as IBuildTradingViewNativeChartSceneOptions;
        expect(measureTextWidth(text, 'legend')).toBe(text.length * 2);
        expect(measureTextWidth('MACD', 'legend')).toBe(4);
        return createScene({
          commands: [
            {
              font: 'legend',
              kind: 'text',
              paint: 'background',
              text,
              x: 10,
              y: 20,
            },
          ],
        });
      });

      createPicture(resources);

      expect(resources.legendSubscriptFont).toEqual(
        expect.objectContaining({ fontFamily: 'Inter', fontSize: 11 }),
      );
      expect(resources.fonts.priceAxis).toEqual(
        expect.objectContaining({ fontFamily: 'Inter', fontSize: 12 }),
      );
      expect(mockCanvas.drawText).toHaveBeenCalledWith(
        text,
        10,
        20,
        resources.paints.background,
        resources.legendSubscriptFont,
      );
    },
  );

  it('measures and draws the summary window a size smaller than the legend, compact prices with Inter', () => {
    mockFontGlyphsByFamily.System = '开高低收';
    mockFontGlyphsByFamily.Inter = '₀₁₂₃₄₅₆₇₈₉';
    const resources = createResources({
      priceAxisTypeface: {
        fontFamily: 'Inter',
      } as unknown as SkTypeface,
    });
    const price = '0.0₆1234';
    mockBuildTradingViewNativeChartScene.mockImplementation((options) => {
      const { measureTextWidth } =
        options as IBuildTradingViewNativeChartSceneOptions;
      expect(measureTextWidth(price, 'dataPanel')).toBe(price.length * 2);
      return createScene({
        commands: [
          {
            font: 'dataPanel',
            kind: 'text',
            paint: 'dataPanelText',
            text: '开',
            x: 10,
            y: 20,
          },
          {
            font: 'dataPanel',
            kind: 'text',
            paint: 'dataPanelText',
            text: price,
            x: 40,
            y: 20,
          },
        ],
      });
    });

    createPicture(resources);

    // The legend's face, which has every glyph of the labels.
    expect(resources.fonts.dataPanel).toEqual(
      expect.objectContaining({ fontFamily: 'System', fontSize: 10 }),
    );
    expect(resources.dataPanelSubscriptFont).toEqual(
      expect.objectContaining({ fontFamily: 'Inter', fontSize: 10 }),
    );
    expect(mockCanvas.drawText).toHaveBeenCalledWith(
      '开',
      10,
      20,
      resources.paints.dataPanelText,
      resources.fonts.dataPanel,
    );
    expect(mockCanvas.drawText).toHaveBeenCalledWith(
      price,
      40,
      20,
      resources.paints.dataPanelText,
      resources.dataPanelSubscriptFont,
    );
  });

  it('keeps the existing legend font while the bundled typeface loads', () => {
    const resources = createResources();
    expect(resources.legendSubscriptFont).toBeNull();
    expect(
      getTradingViewNativeSkiaTextFont(
        '0.0₆1234',
        resources.fonts.legend,
        resources.legendSubscriptFont,
      ),
    ).toBe(resources.fonts.legend);
  });

  it('uses Inter for compact values and preserves plain values and localized labels', () => {
    mockFontGlyphsByFamily.System = '指标₆';
    mockFontGlyphsByFamily.Inter = '₀₁₂₃₄₅₆₇₈₉';
    const resources = createResources({
      priceAxisTypeface: {
        fontFamily: 'Inter',
      } as unknown as SkTypeface,
    });

    for (const text of ['12.3456', 'MACD', '指标', '指标 0.0₁₀1234']) {
      expect(
        getTradingViewNativeSkiaTextFont(
          text,
          resources.fonts.legend,
          resources.legendSubscriptFont,
        ),
      ).toBe(resources.fonts.legend);
    }
    for (const text of ['0.0₆1234', '-0.0₇1234', '0.0₁₀1234']) {
      expect(
        getTradingViewNativeSkiaTextFont(
          text,
          resources.fonts.legend,
          resources.legendSubscriptFont,
        ),
      ).toBe(resources.legendSubscriptFont);
    }
  });

  it('creates one cached SkPaint per stable custom style', () => {
    const resources = createResources();
    const staticPaintCount = mockCreatePaint.mock.calls.length;
    const customStyle: ITradingViewNativeChartScenePaintStyle = {
      color: '#123456',
      drawStyle: 'stroke',
      opacity: 0.4,
      strokeWidth: 2,
    };
    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        commands: [
          {
            customPaintId: 'pane.line',
            height: 10,
            kind: 'rect',
            paint: 'background',
            width: 2,
            x: 1,
            y: 1,
          },
          {
            customPaintId: 'pane.line',
            height: 20,
            kind: 'rect',
            paint: 'background',
            width: 2,
            x: 4,
            y: 1,
          },
        ],
        customPaintStyles: { 'pane.line': customStyle },
      }),
    );

    createPicture(resources);
    const cachedPaint = resources.customPaints['pane.line'];
    const cachedPaintMock = cachedPaint as unknown as ReturnType<
      typeof mockCreatePaint
    >;
    createPicture(resources);

    expect(mockCreatePaint).toHaveBeenCalledTimes(staticPaintCount + 1);
    expect(resources.customPaints['pane.line']).toBe(cachedPaint);
    expect(mockCanvas.drawRect).toHaveBeenCalledTimes(4);

    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        customPaintStyles: {
          'pane.line': { ...customStyle, opacity: 0.8 },
        },
      }),
    );
    createPicture(resources);

    expect(mockCreatePaint).toHaveBeenCalledTimes(staticPaintCount + 2);
    expect(resources.customPaints['pane.line']).not.toBe(cachedPaint);
    expect(cachedPaintMock.dispose).toHaveBeenCalledTimes(1);
    const replacementPaintMock = resources.customPaints[
      'pane.line'
    ] as unknown as ReturnType<typeof mockCreatePaint>;
    expect(replacementPaintMock.dispose).not.toHaveBeenCalled();
  });

  it('disposes cached custom paints when their styles are removed', () => {
    const resources = createResources();
    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        customPaintStyles: {
          'pane.hidden': { color: '#123456', opacity: 1 },
        },
      }),
    );
    createPicture(resources);
    const hiddenPaint = resources.customPaints['pane.hidden'];
    const hiddenPaintMock = hiddenPaint as unknown as ReturnType<
      typeof mockCreatePaint
    >;

    mockBuildTradingViewNativeChartScene.mockReturnValue(createScene());
    createPicture(resources);

    expect(hiddenPaintMock.dispose).toHaveBeenCalledTimes(1);
    expect(resources.customPaints).toEqual({});
    expect(resources.customPaintSignatures).toEqual({});
  });

  it('closes polygon paths and draws them with the custom paint', () => {
    const resources = createResources();
    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        commands: [
          {
            customPaintId: 'pane.fill',
            kind: 'polygon',
            paint: 'background',
            points: [
              { x: 1, y: 2 },
              { x: 3, y: 4 },
              { x: 5, y: 2 },
            ],
          },
        ],
        customPaintStyles: {
          'pane.fill': { color: '#abcdef', opacity: 0.25 },
        },
      }),
    );

    createPicture(resources);

    expect(mockPathBuilder.moveTo).toHaveBeenCalledWith(1, 2);
    expect(mockPathBuilder.lineTo).toHaveBeenNthCalledWith(1, 3, 4);
    expect(mockPathBuilder.lineTo).toHaveBeenNthCalledWith(2, 5, 2);
    expect(mockPathBuilder.close).toHaveBeenCalledTimes(1);
    expect(mockPathBuilder.dispose).toHaveBeenCalledTimes(1);
    expect(mockCanvas.drawPath).toHaveBeenCalledWith(
      mockPath,
      resources.customPaints['pane.fill'],
    );
    expect(mockPath.dispose).toHaveBeenCalledTimes(1);
  });

  it('uses the semantic fallback when a custom paint is unavailable', () => {
    const resources = createResources();
    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        commands: [
          {
            customPaintId: 'missing.paint',
            height: 4,
            kind: 'rect',
            paint: 'background',
            width: 3,
            x: 1,
            y: 2,
          },
        ],
      }),
    );

    createPicture(resources);

    expect(mockCanvas.drawRect).toHaveBeenCalledWith(
      { height: 4, width: 3, x: 1, y: 2 },
      resources.paints.background,
    );
  });

  it('normalizes default paint fields in the style signature', () => {
    const implicitDefaults = getTradingViewNativeSkiaPaintStyleSignature({
      color: '#123456',
      opacity: 1,
    });
    const explicitDefaults = getTradingViewNativeSkiaPaintStyleSignature({
      color: '#123456',
      drawStyle: 'fill',
      opacity: 1,
      strokeCap: 'butt',
      strokeJoin: 'miter',
      strokeWidth: 1,
    });

    expect(implicitDefaults).toBe(explicitDefaults);
    expect(
      getTradingViewNativeSkiaPaintStyleSignature({
        color: '#123456',
        opacity: 0.5,
      }),
    ).not.toBe(implicitDefaults);
  });

  it('draws and disposes a vertical gradient background', () => {
    const resources = createResources();
    mockBuildTradingViewNativeChartScene.mockReturnValue(
      createScene({
        commands: [
          {
            colors: ['#010203', '#040506'],
            kind: 'linearGradientRect',
            rect: { height: 100, width: 200, x: 0, y: 0 },
          },
        ],
      }),
    );

    createPicture(resources);

    expect(
      jest.requireMock('@shopify/react-native-skia').Skia.Shader
        .MakeLinearGradient,
    ).toHaveBeenCalledWith(
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      ['#010203', '#040506'],
      null,
      0,
    );
    expect(mockCanvas.drawRect).toHaveBeenCalledWith(
      { height: 100, width: 200, x: 0, y: 0 },
      expect.any(Object),
    );
    expect(mockGradientShader.dispose).toHaveBeenCalledTimes(1);
  });
});
