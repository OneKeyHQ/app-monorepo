/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { cleanup, fireEvent, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { getTradingViewNativeChartLayout } from '../utils/chartLayout';
import { createTradingViewNativeChartRuntimeState } from '../utils/chartRuntime';
import { drawChartDrawings } from '../web/drawings/geometry';

import { DrawingStyleOptions } from './DrawingStyleOptions';
import { getDefaultDrawingLevels } from './fibonacci';
import {
  DRAWING_TOOLS,
  getDrawingDefaultStyle,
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
    'offers %s no level it does not draw',
    (tool) => {
      const defaults = getDefaultDrawingLevels(tool);
      expect(defaults.map((level) => level.value)).toEqual(
        getDefaultDrawingLevels('fib')
          .map((level) => level.value)
          .filter((value) => value > 0),
      );
      // The remaining levels keep the colors they had.
      expect(defaults.map((level) => level.color)).toEqual(
        getDefaultDrawingLevels('fib')
          .slice(1)
          .map((level) => level.color),
      );

      // A level saved or set at zero keeps its value field only.
      const levels = [
        { value: 0, color: '#787B86', visible: true },
        ...defaults,
      ];
      const usable = (index: number) => {
        const ids = new Set([
          `drawing-level-visible-${index}`,
          `drawing-style-Level ${index + 1}`,
          `drawing-style-Level ${index + 1} color`,
        ]);
        const result: Record<string, boolean> = {};
        for (const element of renderOptions(tool, {
          ...createDrawing(tool),
          levels,
        })) {
          const id = element.dataset.control ?? '';
          if (ids.has(id)) result[id] = !element.disabled;
        }
        return result;
      };
      expect(usable(0)).toEqual({
        'drawing-level-visible-0': false,
        'drawing-style-Level 1': true,
        'drawing-style-Level 1 color': false,
      });
      cleanup();
      expect(usable(1)).toEqual({
        'drawing-level-visible-1': true,
        'drawing-style-Level 2': true,
        'drawing-style-Level 2 color': true,
      });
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
});
