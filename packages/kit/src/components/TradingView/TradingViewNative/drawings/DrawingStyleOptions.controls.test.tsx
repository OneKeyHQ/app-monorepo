/** @jest-environment jsdom */

import type { PointerEvent, ReactNode } from 'react';

import { cleanup, fireEvent, render, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { getTradingViewNativeChartLayout } from '../utils/chartLayout';
import { createTradingViewNativeChartRuntimeState } from '../utils/chartRuntime';
import { drawChartDrawings } from '../web/drawings/geometry';
import { useReferenceLineInteraction } from '../web/useReferenceLineInteraction';

import { DrawingStyleOptions } from './DrawingStyleOptions';
import { getDefaultDrawingLevels } from './fibonacci';
import { getDrawingGeometry, hitTestDrawings } from './geometry';
import { getDrawingLabelLayout } from './labelLayout';
import {
  DRAWING_TOOLS,
  getDrawingDefaultStyle,
  getDrawingLineStyleUse,
  getSelectionLineStyle,
  isFreehandTool,
  isTextDrawingTool,
  screenToDrawingPoint,
} from './model';
import { prepareDrawing } from './projectionGeometry';

import type {
  IDrawing,
  IDrawingProjection,
  IDrawingStyle,
  IDrawingTool,
} from './model';
import type { ITradingViewNativeReferenceLineAction } from '../types';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

// Every control renders as an element that can be used from a test: a press
// toggles a checkbox, picks another color, or presses a button.
jest.mock('@onekeyhq/components', () => {
  const View = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    SizableText: View,
    XStack: View,
    YStack: View,
    Button: ({
      testID,
      disabled,
      onPress,
      children,
    }: {
      testID: string;
      disabled?: boolean;
      onPress: () => void;
      children?: ReactNode;
    }) => (
      <button
        type="button"
        data-control={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Checkbox: ({
      testID,
      value,
      disabled,
      onChange,
    }: {
      testID: string;
      value: boolean;
      disabled?: boolean;
      onChange: (value: boolean) => void;
    }) => (
      <button
        type="button"
        data-control={testID}
        disabled={disabled}
        onClick={() => onChange(!value)}
      >
        Toggle
      </button>
    ),
    Input: ({
      testID,
      value,
      disabled,
      onChangeText,
      onBlur,
    }: {
      testID: string;
      value: string;
      disabled?: boolean;
      onChangeText: (text: string) => void;
      onBlur: () => void;
    }) => (
      <input
        data-control={testID}
        value={value}
        disabled={disabled}
        onChange={(event) => onChangeText(event.target.value)}
        onBlur={onBlur}
      />
    ),
    ColorPicker: ({
      testID,
      value,
      disabled,
      onChange,
    }: {
      testID: string;
      value: string;
      disabled?: boolean;
      onChange: (color: string) => void;
    }) => (
      <button
        type="button"
        data-control={testID}
        data-color={value}
        disabled={disabled}
        onClick={() => onChange(value === '#12AB34' ? '#AB1234' : '#12AB34')}
      >
        Color
      </button>
    ),
  };
});

const candles = Array.from({ length: 120 }, (_, index) => {
  const base = 100 + Math.sin(index / 6) * 12 + index * 0.1;
  return {
    t: 1_700_000_000 + index * 60,
    o: base,
    h: base + 3 + (index % 4),
    l: base - 3 - (index % 3),
    c: base + Math.cos(index / 3) * 2,
    v: 10 + (index % 7) * 3,
  };
});

function createProjection(): IDrawingProjection {
  const layout = getTradingViewNativeChartLayout({
    candleIntervalSeconds: 60,
    chartType: 'candlestick',
    hasVolume: false,
    height: 500,
    minimumTimeTickIndexSpacing: 1,
    points: candles,
    priceAxisWidth: 70,
    priceRangeScale: 1,
    priceScaleMode: 'linear',
    visiblePointRange: { startIndex: 0, endIndex: candles.length },
    width: 900,
  });
  if (!layout) throw new OneKeyLocalError('Missing chart layout');
  return {
    layout,
    interval: 60,
    points: candles,
    viewport: createTradingViewNativeChartRuntimeState({}).viewport,
  };
}

const projection = createProjection();

// A drawing of `tool` as it is once placed, with its anchors spread over the
// candles so that no part of it collapses.
function createDrawing(tool: IDrawingTool): IDrawing {
  const count = isFreehandTool(tool) ? 6 : DRAWING_TOOLS[tool].points;
  const points = Array.from({ length: count }, (_, index) =>
    screenToDrawingPoint(
      {
        x: 180 + (index * 420) / Math.max(1, count - 1),
        y: (index % 2 ? 150 : 300) + index * 9,
      },
      projection,
    ),
  );
  return prepareDrawing(
    {
      ...getDrawingDefaultStyle(tool),
      id: tool,
      tool,
      locked: false,
      points,
      ...(isTextDrawingTool(tool) ? { text: 'Text' } : {}),
    },
    projection,
  );
}

// What the canvas is asked to paint: every fill, stroke and text with the
// style in force, as the web chart draws it.
function paint(drawing: IDrawing) {
  const painted: string[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1 };
  let path: string[] = [];
  let dash: number[] = [];
  const methods: Record<string, (...args: never[]) => unknown> = {
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: (next: number[]) => {
      dash = next;
    },
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => path.push(`M${x},${y}`),
    lineTo: (x: number, y: number) => path.push(`L${x},${y}`),
    arc: (...args: number[]) => path.push(`A${args.join(',')}`),
    rect: (...args: number[]) => path.push(`R${args.join(',')}`),
    closePath: () => path.push('Z'),
    fill: () => {
      if (state.globalAlpha)
        painted.push(
          `fill ${String(state.fillStyle)} ${String(state.globalAlpha)} ${path.join(' ')}`,
        );
    },
    stroke: () => {
      if (state.globalAlpha)
        painted.push(
          `stroke ${String(state.strokeStyle)} ${String(state.lineWidth)} ${dash.join(',')} ${String(state.globalAlpha)} ${path.join(' ')}`,
        );
    },
    fillText: (text: string, x: number, y: number) => {
      if (state.globalAlpha)
        painted.push(
          `text ${String(state.fillStyle)} ${String(state.font)} ${String(state.textAlign)} ${text} ${x},${y}`,
        );
    },
  };
  const context = new Proxy(
    {},
    {
      get: (_target, key: string) =>
        key in methods ? methods[key] : (state[key] ?? (() => undefined)),
      set: (_target, key: string, value) => {
        state[key] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  drawChartDrawings(context, [drawing], projection, null, '#FFFFFF');
  return painted.join('\n');
}

function renderOptions(
  tool: IDrawingTool,
  style: IDrawingStyle,
  onChange: (patch: Partial<IDrawingStyle>) => void = () => undefined,
) {
  const view = render(
    <DrawingStyleOptions
      tool={tool}
      style={style}
      disabled={false}
      onChange={onChange}
    />,
  );
  return [
    ...view.container.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      '[data-control]',
    ),
  ];
}

// The test IDs of the controls the tool's settings show.
function getControlIds(tool: IDrawingTool) {
  const ids = renderOptions(tool, createDrawing(tool)).map(
    (element) => element.dataset.control ?? '',
  );
  cleanup();
  return ids;
}

// Every style change each usable control of the tool's settings can ask for,
// by control. The options of one choice (font sizes, label positions, stamps)
// count as one control.
function getControlPatches(tool: IDrawingTool, style: IDrawingStyle) {
  let asked: Partial<IDrawingStyle>[] = [];
  const controls = new Map<string, Partial<IDrawingStyle>[]>();
  for (const element of renderOptions(tool, style, (patch) =>
    asked.push(patch),
  )) {
    if (!element.disabled) {
      asked = [];
      if (element instanceof HTMLInputElement) {
        const current = Number(element.value);
        for (const next of [current + 1, current / 2, current * 2, 35, 3]) {
          fireEvent.change(element, { target: { value: String(next) } });
          fireEvent.blur(element);
        }
      } else fireEvent.click(element);
      const id = (element.dataset.control ?? '').replace(
        /^(drawing-style-font|drawing-style-label|drawing-stamp)-.*$/,
        '$1',
      );
      controls.set(id, [...(controls.get(id) ?? []), ...asked]);
    }
  }
  cleanup();
  return controls;
}

// Parts a tool paints only once they are switched on.
const OPTIONAL_PARTS: Partial<IDrawingStyle> = {
  showBackground: true,
  showBorder: true,
  showLabels: true,
  showPrices: true,
  showVolume: true,
};

const tools = (Object.keys(DRAWING_TOOLS) as IDrawingTool[]).filter(
  (tool) => tool !== 'measure',
);

describe('DrawingStyleOptions controls', () => {
  // A control is of use when some value it can set changes what the tool
  // paints, either as the drawing is placed or with its optional parts shown.
  it('offers no control that changes nothing the tool paints', () => {
    const idle: string[] = [];
    for (const tool of tools) {
      const placed = createDrawing(tool);
      const seen = new Set<string>();
      const effective = new Set<string>();
      for (const drawing of [placed, { ...placed, ...OPTIONAL_PARTS }]) {
        const before = paint(drawing);
        for (const [id, patches] of getControlPatches(tool, drawing)) {
          seen.add(id);
          if (
            patches.some((patch) => paint({ ...drawing, ...patch }) !== before)
          )
            effective.add(id);
        }
      }
      idle.push(
        ...[...seen]
          .filter((id) => !effective.has(id))
          .map((id) => `${tool}: ${id}`),
      );
    }
    expect(idle).toEqual([]);
  });

  it('applies a picked text color to every label of the tool', () => {
    const kept: string[] = [];
    for (const tool of tools) {
      const drawing = { ...createDrawing(tool), ...OPTIONAL_PARTS };
      if (getControlIds(tool).includes('drawing-style-Text color')) {
        const isText = (line: string) => line.startsWith('text ');
        const after = new Set(
          paint({ ...drawing, textColor: '#12AB34' }).split('\n'),
        );
        kept.push(
          ...paint(drawing)
            .split('\n')
            .filter((line) => isText(line) && after.has(line))
            .map((line) => `${tool}: ${line}`),
        );
      }
    }
    expect(kept).toEqual([]);
  });

  it.each([
    'longPosition',
    'shortPosition',
    'forecast',
    'volumeProfile',
  ] as const)(
    'shows the color the labels of %s have before one is picked',
    (tool) => {
      const drawing = createDrawing(tool);
      const picker = renderOptions(tool, drawing).find(
        (element) => element.dataset.control === 'drawing-style-Text color',
      );
      const colors = new Set(
        paint(drawing)
          .split('\n')
          .filter((line) => line.startsWith('text '))
          .map((line) => line.split(' ')[1]),
      );

      expect([...colors]).toEqual([picker?.dataset.color]);
    },
  );

  it('offers background controls for the patterns that have a filled area only', () => {
    const background = [
      'drawing-style-showBackground',
      'drawing-style-Background opacity',
      'drawing-style-Background color',
    ];
    for (const tool of [
      'xabcd',
      'cypher',
      'headShoulders',
      'trianglePattern',
    ] as const)
      expect(getControlIds(tool)).toEqual(expect.arrayContaining(background));
    for (const tool of ['abcd', 'threeDrives'] as const)
      expect(
        getControlIds(tool).filter((id) => background.includes(id)),
      ).toEqual([]);
  });

  it('offers label controls for the Gann tools that have labels only', () => {
    const labels = ['drawing-style-showLabels', 'drawing-style-Text color'];
    for (const tool of ['gannBox', 'gannSquare', 'gannFan'] as const)
      expect(getControlIds(tool)).toEqual(expect.arrayContaining(labels));
    expect(
      getControlIds('gannSquareFixed').filter(
        (id) => labels.includes(id) || id.startsWith('drawing-style-font-'),
      ),
    ).toEqual([]);
  });

  it.each(['icon', 'emoji', 'sticker'] as const)(
    'offers a size and no text color for %s',
    (tool) => {
      const ids = getControlIds(tool);

      expect(ids).toContain('drawing-style-font-32');
      expect(ids).not.toContain('drawing-style-Text color');
    },
  );

  it.each(['fibCircles', 'fibArcs', 'fibWedge'] as const)(
    'offers %s the value of a level it does not draw, and no more',
    (tool) => {
      const usable = (index: number) => {
        const ids = new Set([
          `drawing-level-visible-${index}`,
          `drawing-style-Level ${index + 1}`,
          `drawing-style-Level ${index + 1} color`,
        ]);
        const result: Record<string, boolean> = {};
        for (const element of renderOptions(tool, createDrawing(tool))) {
          const id = element.dataset.control ?? '';
          if (ids.has(id)) result[id] = !element.disabled;
        }
        cleanup();
        return result;
      };

      // The first default level is zero, which has no radius.
      expect(usable(0)).toEqual({
        'drawing-level-visible-0': false,
        'drawing-style-Level 1': true,
        'drawing-style-Level 1 color': false,
      });
      expect(usable(1)).toEqual({
        'drawing-level-visible-1': true,
        'drawing-style-Level 2': true,
        'drawing-style-Level 2 color': true,
      });
    },
  );

  // A level edit is saved to every selected drawing, so the list a radius
  // tool saves has to keep the zero level, which other Fibonacci tools draw.
  it.each(['fibCircles', 'fibArcs', 'fibWedge'] as const)(
    'saves the zero level with a level edit of %s',
    (tool) => {
      expect(getDefaultDrawingLevels(tool)).toEqual(
        getDefaultDrawingLevels('fib'),
      );
      const patches = getControlPatches(tool, createDrawing(tool)).get(
        'drawing-level-visible-1',
      );

      expect(patches).toHaveLength(1);
      expect(patches?.[0].levels?.map((level) => level.value)).toEqual(
        getDefaultDrawingLevels('fib').map((level) => level.value),
      );
      expect(patches?.[0].levels?.[1].visible).toBe(false);
    },
  );

  it('keeps the zero level of a Fibonacci retracement, which is a line', () => {
    expect(getDefaultDrawingLevels('fib')[0].value).toBe(0);
    expect(
      renderOptions('fib', createDrawing('fib')).filter(
        (element) => element.disabled,
      ),
    ).toEqual([]);
  });

  // The labels follow the font size; a large one near the top or the right
  // of the pane would otherwise leave it.
  it.each(['forecast', 'volumeProfile'] as const)(
    'keeps the label of %s inside the pane at any font size',
    (tool) => {
      const { priceAxisX, mainChartBottom } = projection.layout;
      const points = [
        { x: 200, y: 260 },
        { x: priceAxisX - 20, y: 6 },
      ].map((point) => screenToDrawingPoint(point, projection));
      for (const fontSize of [12, 40]) {
        const drawing = { ...createDrawing(tool), points, fontSize };
        const { labels } = getDrawingGeometry(drawing, projection);

        expect(labels.length).toBeGreaterThan(0);
        for (const label of labels) {
          const layout = getDrawingLabelLayout(label, projection);
          expect(layout.x).toBeGreaterThanOrEqual(0);
          expect(layout.y).toBeGreaterThanOrEqual(0);
          expect(layout.x + layout.width).toBeLessThanOrEqual(priceAxisX);
          expect(layout.y + layout.height).toBeLessThanOrEqual(mainChartBottom);
        }
      }
    },
  );
});

// A limit order that the chart shows with a cancel button.
const cancelableOrder = {
  id: 'order-1',
  type: 'referenceLine' as const,
  props: {
    anchor: { type: 'price' as const, price: 100 },
    color: '#30A46C',
    interactive: true,
    cancelable: true,
    draggable: true,
    style: 'dotted' as const,
    title: 'Limit',
  },
};

describe('labels kept in the pane', () => {
  // The chart scrolled on past the drawing, which is now left of the pane,
  // and its label goes with it.
  it.each(['forecast', 'volumeProfile'] as const)(
    'lets the label of %s leave the pane with its drawing',
    (tool) => {
      const scrolled = {
        ...projection,
        viewport: {
          ...projection.viewport,
          offset: projection.viewport.offset - 600,
        },
      };
      const drawing = {
        ...createDrawing(tool),
        points: [
          { time: candles[10].t, price: 100 },
          { time: candles[40].t, price: 108 },
        ],
      };
      const { handles, labels } = getDrawingGeometry(drawing, scrolled);

      expect(Math.max(...handles.map((handle) => handle.x))).toBeLessThan(0);
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        const layout = getDrawingLabelLayout(label, scrolled);
        expect(layout.x + layout.width).toBeLessThan(0);
        // Where the label would sit if it were kept in the pane, a press
        // reaches the chart, e.g. to scroll it, and not the drawing.
        const kept = getDrawingLabelLayout(
          { ...label, keepInPane: true },
          scrolled,
        );
        expect(
          hitTestDrawings(
            [drawing],
            { x: kept.x + kept.width / 2, y: kept.y + kept.height / 2 },
            scrolled,
            null,
          ),
        ).toBeNull();
      }
    },
  );

  // A rising forecast scrolled past the pane's lower right corner: the box of
  // its ends still overlaps the pane, but its line and arrow pass outside.
  const outOfViewForecast = () => {
    const { priceAxisX, mainChartBottom } = projection.layout;
    const drawing = {
      ...createDrawing('forecast'),
      points: [
        { x: priceAxisX - 30, y: mainChartBottom + 100 },
        { x: priceAxisX + 100, y: mainChartBottom - 30 },
      ].map((point) => screenToDrawingPoint(point, projection)),
    };
    const geometry = getDrawingGeometry(drawing, projection);
    const [label] = geometry.labels;
    // Where the label would sit if it were kept in the pane.
    const kept = getDrawingLabelLayout(
      { ...label, keepInPane: true },
      projection,
    );
    return { drawing, geometry, label, kept };
  };

  it('lets the Forecast label go once its line and arrow are out of view', () => {
    const { priceAxisX, mainChartBottom } = projection.layout;
    const {
      drawing,
      geometry: {
        handles: [start, end],
        paths: [line, arrow],
      },
      label,
      kept,
    } = outOfViewForecast();

    expect(Math.min(start.x, end.x)).toBeLessThan(priceAxisX);
    expect(Math.min(start.y, end.y)).toBeLessThan(mainChartBottom);
    expect(line.points).toEqual([]);
    for (const point of arrow.points)
      expect(point.x).toBeGreaterThan(priceAxisX);
    expect(getDrawingLabelLayout(label, projection).x).toBeGreaterThanOrEqual(
      priceAxisX,
    );
    expect(
      hitTestDrawings(
        [drawing],
        { x: kept.x + kept.width / 2, y: kept.y + kept.height / 2 },
        projection,
        null,
      ),
    ).toBeNull();
  });

  it("leaves an order's cancel button there to the order", () => {
    const { drawing, kept } = outOfViewForecast();
    const canvas = document.createElement('canvas');
    canvas.setPointerCapture = jest.fn();
    canvas.hasPointerCapture = jest.fn(() => false);
    const onAction = jest.fn(
      async (_action: ITradingViewNativeReferenceLineAction) => undefined,
    );
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [cancelableOrder],
        enabled: true,
        // As the chart asks the drawings (`hasDrawingAt`).
        hasCoverAt: (point) =>
          hitTestDrawings([drawing], point, projection, null) !== null,
        hitRegionsRef: {
          current: [
            {
              id: cancelableOrder.id,
              action: 'cancel',
              price: cancelableOrder.props.anchor.price,
              rect: kept,
            },
          ],
        },
        projectionRef: { current: projection },
        redrawRef: { current: jest.fn() },
        onAction,
      }),
    );
    const eventAt = (type: string) =>
      ({
        button: 0,
        clientX: kept.x + kept.width / 2,
        clientY: kept.y + kept.height / 2,
        currentTarget: canvas,
        isPrimary: true,
        pointerId: 1,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        type,
      }) as unknown as PointerEvent<HTMLCanvasElement>;

    expect(result.current.onPointerDown(eventAt('pointerdown'))).toBe(true);
    result.current.onPointerUp(eventAt('pointerup'));
    expect(onAction).toHaveBeenCalledWith({
      type: 'cancel',
      id: cancelableOrder.id,
      originalPrice: cancelableOrder.props.anchor.price,
    });
  });

  it('keeps the Forecast label in while its line crosses a corner of the pane', () => {
    const { priceAxisX, mainChartBottom } = projection.layout;
    const drawing = {
      ...createDrawing('forecast'),
      points: [
        { x: priceAxisX - 60, y: mainChartBottom + 20 },
        { x: priceAxisX + 20, y: mainChartBottom - 60 },
      ].map((point) => screenToDrawingPoint(point, projection)),
    };
    const {
      paths: [line],
      labels: [label],
    } = getDrawingGeometry(drawing, projection);
    const layout = getDrawingLabelLayout(label, projection);

    expect(line.points.length).toBeGreaterThan(0);
    expect(layout.x + layout.width).toBeLessThanOrEqual(priceAxisX);
    expect(layout.y + layout.height).toBeLessThanOrEqual(mainChartBottom);
  });
});

describe('getDrawingLineStyleUse', () => {
  const stamps = [
    undefined,
    'smile',
    'heart',
    'star',
    'check',
    'cross',
    'arrowUp',
    'arrowDown',
  ] as const;
  const fields = [
    ['color', ['#12AB34']],
    ['width', [1, 4]],
    ['dash', ['dashed', 'dotted']],
  ] as const;

  // The toolbars offer the line color, width and dash by this rule, so it has
  // to tell exactly what each tool paints with, for an icon by its stamp.
  it('tells which of the line color, width and dash a tool paints with', () => {
    const wrong: string[] = [];
    // Measure has no settings, yet its tool shows the properties bar.
    for (const tool of Object.keys(DRAWING_TOOLS) as IDrawingTool[]) {
      const isIcon = DRAWING_TOOLS[tool].group === 'Icons';
      for (const stamp of isIcon ? stamps : [undefined]) {
        const placed = { ...createDrawing(tool), stamp };
        const use = getDrawingLineStyleUse(tool, stamp);
        for (const [field, values] of fields) {
          const painted = [placed, { ...placed, ...OPTIONAL_PARTS }].some(
            (drawing) =>
              values.some(
                (value) =>
                  paint({ ...drawing, [field]: value }) !== paint(drawing),
              ),
          );
          // The border of a text and of a price label follows the width, yet
          // these two have never had line controls.
          const withoutLineControls =
            field === 'width' && (tool === 'text' || tool === 'priceLabel');
          if (use[field] !== painted && !withoutLineControls)
            wrong.push(
              `${tool}${stamp ? ` (${stamp})` : ''}: ${field} is ${
                painted ? 'painted' : 'not painted'
              }`,
            );
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('follows the stamp of an icon and the default stamp of each icon tool', () => {
    expect(getDrawingLineStyleUse('emoji')).toEqual(
      getDrawingLineStyleUse('emoji', 'smile'),
    );
    expect(getDrawingLineStyleUse('icon')).toEqual(
      getDrawingLineStyleUse('icon', 'star'),
    );
    expect(getDrawingLineStyleUse('emoji', 'smile').color).toBe(false);
    expect(getDrawingLineStyleUse('icon', 'star')).toEqual({
      color: true,
      width: false,
      dash: false,
    });
    expect(getDrawingLineStyleUse('icon', 'check')).toEqual({
      color: true,
      width: true,
      dash: true,
    });
    // A stamp saved on another tool says nothing about it.
    expect(getDrawingLineStyleUse('trend', 'smile')).toEqual({
      color: true,
      width: true,
      dash: true,
    });
  });

  // A style change reaches every unlocked drawing of a selection: a control
  // is offered when one of them paints with its field, and shows the value of
  // the one selected last among those.
  it('offers a selection what its unlocked drawings paint with, with their values', () => {
    const drawing = (
      id: string,
      tool: IDrawingTool,
      style: Partial<IDrawing> = {},
    ): IDrawing => ({
      ...createDrawing(tool),
      id,
      color: '#2962FF',
      width: 2,
      dash: 'solid',
      ...style,
    });
    const highlighter = drawing('highlighter', 'highlighter', {
      color: '#FFEB3B',
      width: 4,
    });
    const arrow = drawing('arrow', 'arrowUp', { color: '#F23645' });
    const trend = drawing('trend', 'trend', { width: 3, dash: 'dashed' });
    const text = drawing('text', 'text');
    const profile = drawing('profile', 'volumeProfile');
    const all = [highlighter, arrow, trend, text, profile];
    const select = (...ids: string[]) =>
      getSelectionLineStyle(all, ids, 'cursor', text);

    // The arrow, selected last, paints with the color only.
    expect(select('highlighter', 'arrow')).toEqual({
      use: { color: true, width: true, dash: true },
      value: { color: '#F23645', width: 4, dash: 'solid' },
    });
    expect(select('trend', 'text')).toEqual({
      use: { color: true, width: true, dash: true },
      value: { color: '#2962FF', width: 3, dash: 'dashed' },
    });
    // A volume profile has colors of its own.
    expect(select('highlighter', 'profile').value.color).toBe('#FFEB3B');
    expect(select('arrow').use).toEqual({
      color: true,
      width: false,
      dash: false,
    });
    // A locked drawing takes no change, so it gives no control and no value.
    expect(
      getSelectionLineStyle(
        [{ ...trend, locked: true }, arrow],
        ['trend', 'arrow'],
        'cursor',
        arrow,
      ).use,
    ).toEqual({ color: true, width: false, dash: false });
    // A locked drawing on its own keeps its controls, which are disabled.
    expect(
      getSelectionLineStyle(
        [{ ...trend, locked: true }],
        ['trend'],
        'cursor',
        trend,
      ),
    ).toEqual({
      use: { color: true, width: true, dash: true },
      value: { color: '#2962FF', width: 3, dash: 'dashed' },
    });
    // Nothing selected: the armed tool and its style.
    const armed = { ...text, stamp: 'heart' as const };
    expect(getSelectionLineStyle(all, [], 'emoji', armed)).toEqual({
      use: getDrawingLineStyleUse('emoji', 'heart'),
      value: { color: '#2962FF', width: 2, dash: 'solid' },
    });
  });
});
