/** @jest-environment jsdom */

import type { PointerEvent } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import { getDefaultDrawingLevels } from '../../drawings/fibonacci';
import { getDrawingGeometry } from '../../drawings/geometry';
import { getDrawingLabelLayout } from '../../drawings/labelLayout';
import { getTradingViewNativeChartLayout } from '../../utils/chartLayout';
import { createTradingViewNativeChartRuntimeState } from '../../utils/chartRuntime';
import { buildTradingViewNativeChartScene } from '../../utils/chartScene';

import { DEFAULT_DRAWING_STYLE, drawingPointToScreen } from './model';
import { useChartDrawings } from './useChartDrawings';

import type {
  IDrawing,
  IDrawingColorRestorer,
  IDrawingProjection,
} from './model';

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
const getItem = jest.mocked(appStorage.getItem);
const setItem = jest.mocked(appStorage.setItem);
const stored = new Map<string, string>();

function setup(
  storageKey = 'ASTER',
  enabled = true,
  restoreColor?: IDrawingColorRestorer,
  ownerDocument: Document = document,
) {
  const points = Array.from({ length: 50 }, (_, index) => ({
    t: 1_700_000_000 + index * 60,
    o: 100,
    h: 120,
    l: 90,
    c: 110,
    v: 10,
  }));
  const layout = getTradingViewNativeChartLayout({
    candleIntervalSeconds: 60,
    height: 400,
    width: 800,
    hasVolume: false,
    minimumTimeTickIndexSpacing: 1,
    points,
    priceAxisWidth: 60,
    priceRangeScale: 1,
    priceScaleMode: 'linear',
    visiblePointRange: { startIndex: 0, endIndex: 50 },
  });
  if (!layout) throw new OneKeyLocalError('Missing chart layout');
  const projection: IDrawingProjection = {
    layout,
    points,
    interval: 60,
    viewport: createTradingViewNativeChartRuntimeState({}).viewport,
  };
  const canvas = ownerDocument.createElement('canvas');
  const root = ownerDocument.createElement('div');
  root.append(canvas);
  Object.defineProperties(canvas, {
    setPointerCapture: { value: jest.fn() },
    releasePointerCapture: { value: jest.fn() },
    hasPointerCapture: { value: () => false },
  });
  const options = {
    storageKey,
    enabled,
    projectionRef: { current: projection },
    redrawRef: { current: jest.fn() },
    rootRef: { current: root },
    toolsRef: undefined as { current: HTMLDivElement } | undefined,
    takesKeys: undefined as boolean | undefined,
    restoreColor,
    measureText: undefined as
      | ((text: string, size: number) => number)
      | undefined,
  };
  const hook = renderHook((props) => useChartDrawings(props), {
    initialProps: options,
  });
  const event = (
    type: string,
    x: number,
    y: number,
    extra: Partial<PointerEvent<HTMLCanvasElement>> = {},
  ) =>
    ({
      type,
      clientX: x,
      clientY: y,
      currentTarget: canvas,
      button: 0,
      pointerId: 1,
      preventDefault: jest.fn(),
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...extra,
    }) as unknown as PointerEvent<HTMLCanvasElement>;
  const line = (offsetY = 0) => {
    void act(() => hook.result.current.selectTool('trend'));
    void act(() => {
      hook.result.current.onPointerDown(
        event('pointerdown', 200, 200 + offsetY),
      );
      hook.result.current.onPointerUp(event('pointerup', 200, 200 + offsetY));
    });
    void act(() =>
      hook.result.current.onPointerMove(
        event('pointermove', 400, 120 + offsetY),
      ),
    );
    void act(() =>
      hook.result.current.onPointerDown(
        event('pointerdown', 400, 120 + offsetY),
      ),
    );
  };
  return { ...hook, event, line, projection, options };
}

beforeEach(() => {
  stored.clear();
  getItem
    .mockReset()
    .mockImplementation(async (key) => stored.get(key) ?? null);
  setItem.mockReset().mockImplementation(async (key, value) => {
    stored.set(key, value);
  });
});

it.each(['j', '∆'])(
  'places a horizontal ray at the pointer with Alt/Option+J (key: %s)',
  async (key) => {
    const hook = setup();
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    act(() => {
      hook.result.current.onPointerMove(hook.event('pointermove', 200, 180));
    });
    const event = new KeyboardEvent('keydown', {
      key,
      code: 'KeyJ',
      altKey: true,
      cancelable: true,
    });
    act(() => hook.result.current.onKeyDown(event));

    const drawings = hook.result.current.state.history.present;
    expect(drawings).toHaveLength(1);
    expect(drawings[0].tool).toBe('horizontalRay');
    const anchor = drawingPointToScreen(drawings[0].points[0], hook.projection);
    expect(anchor.x).toBeCloseTo(200);
    expect(anchor.y).toBeCloseTo(180);
    expect(event.defaultPrevented).toBe(true);
    act(() => hook.result.current.historyAction('undo'));
    expect(hook.result.current.state.history.present).toHaveLength(0);
  },
);

it('opens the data window with Alt+D and keeps it open on repeated presses', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  act(() => hook.result.current.togglePanel('objects'));

  for (let press = 0; press < 2; press += 1) {
    const event = new KeyboardEvent('keydown', {
      key: 'd',
      code: 'KeyD',
      altKey: true,
      cancelable: true,
    });
    act(() => hook.result.current.onKeyDown(event));
    expect(hook.result.current.state.panel).toBe('data');
    expect(event.defaultPrevented).toBe(true);
  }
  expect(hook.result.current.state.history.present).toHaveLength(0);
});

it.each([false, true])(
  'keeps the ruler temporary, including shift-drag: %s',
  async (shiftKey) => {
    const hook = setup();
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    if (!shiftKey) void act(() => hook.result.current.selectTool('measure'));
    act(() => {
      hook.result.current.onPointerDown(
        hook.event('pointerdown', 200, 120, { shiftKey }),
      );
      hook.result.current.onPointerMove(
        hook.event('pointermove', 400, 220, { shiftKey }),
      );
      hook.result.current.onPointerUp(
        hook.event('pointerup', 400, 220, { shiftKey }),
      );
    });
    expect(hook.result.current.getRenderState().drawings).toHaveLength(1);
    expect(hook.result.current.getRenderState().drawings[0].tool).toBe(
      'measure',
    );
    expect(hook.result.current.state.history.present).toEqual([]);
    expect(hook.result.current.state.tool).toBe('cursor');
    expect(setItem).not.toHaveBeenCalled();
    void act(() =>
      hook.result.current.onPointerDown(hook.event('pointerdown', 500, 200)),
    );
    expect(hook.result.current.getRenderState().drawings).toEqual([]);
  },
);

it('persists range styles and keeps brush defaults separate from text and line defaults', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  act(() => hook.result.current.selectTool('highlighter'));
  expect(hook.result.current.state.style).toMatchObject({
    color: '#FFEB3B',
    width: 4,
    opacity: 0.5,
  });
  act(() =>
    hook.result.current.changeStyle({ color: '#112233', opacity: 0.3 }),
  );
  act(() => hook.result.current.selectTool('text'));
  expect(hook.result.current.state.style).toMatchObject({
    color: '#2962FF',
    fontSize: 20,
  });
  act(() => hook.result.current.selectTool('highlighter'));
  expect(hook.result.current.state.style).toMatchObject({
    color: '#112233',
    opacity: 0.3,
  });
  act(() => hook.result.current.selectTool('datePriceRange'));
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 120));
    hook.result.current.onPointerMove(hook.event('pointermove', 400, 220));
    hook.result.current.onPointerUp(hook.event('pointerup', 400, 220));
  });
  act(() =>
    hook.result.current.changeStyle({
      showVolume: false,
      fillOpacity: 0.4,
      textColor: '#112233',
    }),
  );
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')[0]).toMatchObject({
      tool: 'datePriceRange',
      showVolume: false,
      fillOpacity: 0.4,
      textColor: '#112233',
    }),
  );
  act(() => hook.result.current.historyAction('undo'));
  expect(
    hook.result.current.state.history.present[0].showVolume,
  ).toBeUndefined();
});

it.each(
  (['horizontal', 'horizontalRay', 'cross'] as const).flatMap((tool) => [
    { tool, modifier: 'ctrlKey' as const },
    { tool, modifier: 'metaKey' as const },
  ]),
)(
  'keeps both price labels visible while cloning $tool with $modifier',
  async ({ tool, modifier }) => {
    const hook = setup();
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    act(() => hook.result.current.selectTool(tool));
    act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', 200, 200));
      hook.result.current.onPointerUp(hook.event('pointerup', 200, 200));
    });
    const original = hook.result.current.state.history.present[0];
    act(() => {
      hook.result.current.onPointerDown(
        hook.event('pointerdown', 350, 200, { [modifier]: true }),
      );
      hook.result.current.onPointerMove(
        hook.event('pointermove', 350, 230, { [modifier]: true }),
      );
    });
    const { drawings } = hook.result.current.getRenderState();
    expect(drawings).toHaveLength(2);
    expect(drawings[0]).toEqual(original);
    expect(drawings[1].points[0].price).not.toBe(original.points[0].price);
    expect(hook.result.current.state.history.present).toEqual([original]);
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: hook.projection.interval,
      candleLabels: { open: 'O', high: 'H', low: 'L', close: 'C' },
      chartDrawings: drawings,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 400,
      width: 800,
      points: hook.projection.points,
      priceAxisWidth: 60,
      priceDecimalPlaces: 2,
      viewport: hook.projection.viewport,
      measureTextWidth: (text) => text.length * 6,
      watermarkOpacity: 0.16,
    });
    const labels = scene.commands.flatMap((command) =>
      command.kind === 'rect' &&
      command.customPaintId?.startsWith('chart.drawing.')
        ? [command]
        : [],
    );
    expect(labels).toHaveLength(2);
    expect(Math.abs(labels[0].y - labels[1].y)).toBeGreaterThanOrEqual(
      labels[0].height,
    );
    const prices = scene.commands.flatMap((command) =>
      command.kind === 'text' && command.font === 'priceAxis'
        ? [command.text]
        : [],
    );
    expect(prices).toEqual(
      expect.arrayContaining(
        drawings.map((drawing) => drawing.points[0].price.toFixed(2)),
      ),
    );
    act(() => {
      hook.result.current.onPointerUp(hook.event('pointerup', 350, 230));
    });
    const saved = hook.result.current.state.history.present;
    expect(saved).toHaveLength(2);
    expect(saved[0]).toEqual(original);
    expect(saved[1].id).not.toBe(original.id);
    expect(saved[1].points).toEqual(drawings[1].points);
  },
);

it('does not load drawings or intercept chart gestures while disabled', () => {
  const hook = setup('disabled', false);
  expect(getItem).not.toHaveBeenCalled();
  const preventDefault = jest.fn();
  const event = hook.event('pointerdown', 200, 200, { preventDefault });
  expect(hook.result.current.onPointerDown(event)).toBe(false);
  expect(hook.result.current.onPointerMove(event)).toBe(false);
  expect(hook.result.current.onPointerUp(event)).toBe(false);
  expect(preventDefault).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
});

it.each([false, true])(
  'moves only the current selection when dragging a line (group selected: %s)',
  async (groupSelected) => {
    const hook = setup('selection');
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    hook.line();
    hook.line(80);
    const [first, second] = hook.result.current.state.history.present;
    act(() => hook.result.current.selectDrawing(first.id));
    if (groupSelected) {
      act(() => hook.result.current.selectDrawing(second.id, true));
    }
    act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', 300, 240));
      hook.result.current.onPointerMove(hook.event('pointermove', 330, 260));
    });
    expect(hook.result.current.state.selectedIds).toEqual(
      groupSelected ? [first.id, second.id] : [second.id],
    );
    const preview = hook.result.current.getRenderState().drawings;
    expect(preview[1].points).not.toEqual(second.points);
    if (groupSelected) {
      expect(preview[0].points).not.toEqual(first.points);
    } else {
      expect(preview[0]).toEqual(first);
    }
    act(() => {
      hook.result.current.onPointerUp(hook.event('pointerup', 330, 260));
    });
    expect(hook.result.current.state.history.present).toEqual(preview);
    await waitFor(() =>
      expect(JSON.parse(stored.values().next().value ?? '[]')).toEqual(preview),
    );
    act(() => hook.result.current.historyAction('undo'));
    expect(hook.result.current.state.history.present).toEqual([first, second]);
  },
);

it('keeps the zero line of a retracement when a level of the circles selected with it is edited', async () => {
  const points = [
    { time: 1_700_000_600, price: 110 },
    { time: 1_700_001_200, price: 100 },
  ];
  const fib: IDrawing = {
    ...DEFAULT_DRAWING_STYLE,
    id: 'retracement',
    tool: 'fib',
    points,
    locked: false,
  };
  const circles: IDrawing = {
    ...fib,
    id: 'circles',
    tool: 'fibCircles',
  };
  stored.set(
    'trading-view-web-drawings:v1:mixed-levels',
    JSON.stringify([fib, circles]),
  );
  const hook = setup('mixed-levels');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  act(() => hook.result.current.selectDrawing(fib.id));
  act(() => hook.result.current.selectDrawing(circles.id, true));

  // The settings of the drawing selected last save its whole level list, to
  // every selected drawing: here with the second level hidden.
  act(() =>
    hook.result.current.changeStyle({
      levels: getDefaultDrawingLevels('fibCircles').map((level, index) =>
        index === 1 ? { ...level, visible: false } : level,
      ),
    }),
  );
  await waitFor(() => expect(setItem).toHaveBeenCalled());
  hook.unmount();

  const reopened = setup('mixed-levels');
  await waitFor(() => expect(reopened.result.current.state.ready).toBe(true));
  const [saved] = reopened.result.current.state.history.present;
  expect(saved.id).toBe(fib.id);
  expect(saved.levels?.[0]).toMatchObject({ value: 0, visible: true });
  expect(saved.levels?.[1]).toMatchObject({ value: 0.236, visible: false });
});

it('keeps edited text out of defaults, new drawings and selected non-text tools', async () => {
  const hook = setup('text-style');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  hook.line();
  act(() => hook.result.current.selectTool('text'));
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 250, 220));
    hook.result.current.onPointerUp(hook.event('pointerup', 250, 220));
  });
  const [line, text] = hook.result.current.state.history.present;
  act(() => hook.result.current.selectDrawing(line.id));
  act(() => hook.result.current.selectDrawing(text.id, true));
  act(() =>
    hook.result.current.changeStyle({ text: 'Buy here', color: '#112233' }),
  );
  expect(hook.result.current.state.style).not.toHaveProperty('text');
  expect(hook.result.current.state.history.present[0]).not.toHaveProperty(
    'text',
  );
  expect(hook.result.current.state.history.present[1]).toMatchObject({
    text: 'Buy here',
    color: '#112233',
  });
  act(() => hook.result.current.selectTool('text'));
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 500, 220));
    hook.result.current.onPointerUp(hook.event('pointerup', 500, 220));
  });
  hook.line(80);
  const drawings = hook.result.current.state.history.present;
  expect(drawings).toHaveLength(4);
  expect(drawings[2]).not.toHaveProperty('text');
  expect(drawings[3]).not.toHaveProperty('text');
  expect(
    drawings.slice(0, 3).every((drawing) => drawing.color === '#112233'),
  ).toBe(true);
  expect(drawings[3].color).toBe(DEFAULT_DRAWING_STYLE.color);
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')).toEqual(drawings),
  );
  act(() => hook.result.current.selectDrawing(text.id));
  act(() => hook.result.current.changeStyle({ text: '' }));
  expect(hook.result.current.state.history.present[1].text).toBe('');
});

it('restores locally saved drawings on remount and permits editing restored anchors', async () => {
  const first = setup();
  await waitFor(() => expect(first.result.current.state.ready).toBe(true));
  first.line();
  await waitFor(() => expect(stored.size).toBe(1));
  const original = first.result.current.state.history.present[0];
  first.unmount();
  const second = setup();
  await waitFor(() =>
    expect(second.result.current.state.history.present).toHaveLength(1),
  );
  expect(second.result.current.state.history.present[0]).toEqual(original);
  const middle = drawingPointToScreen(
    {
      time: (original.points[0].time + original.points[1].time) / 2,
      price: (original.points[0].price + original.points[1].price) / 2,
    },
    second.projection,
  );
  void act(() => {
    second.result.current.onPointerDown(
      second.event('pointerdown', middle.x, middle.y),
    );
    second.result.current.onPointerUp(
      second.event('pointerup', middle.x, middle.y),
    );
  });
  void act(() => second.result.current.editPoint(0, { price: 115 }));
  await waitFor(() =>
    expect(
      JSON.parse(stored.values().next().value ?? '[]')[0].points[0].price,
    ).toBe(115),
  );
});

it('persists text size and content and allows undo and editing after reload', async () => {
  const first = setup();
  await waitFor(() => expect(first.result.current.state.ready).toBe(true));
  void act(() => first.result.current.selectTool('text'));
  void act(() => first.result.current.changeStyle({ fontSize: 32 }));
  void act(() => {
    first.result.current.onPointerDown(first.event('pointerdown', 250, 220));
    first.result.current.onPointerUp(first.event('pointerup', 250, 220));
  });
  const original = first.result.current.state.history.present[0];
  expect(original.fontSize).toBe(32);
  void act(() =>
    first.result.current.changeStyle({ fontSize: 40, text: 'ASTER\nsupport' }),
  );
  void act(() => first.result.current.historyAction('undo'));
  expect(first.result.current.state.history.present[0].fontSize).toBe(32);
  void act(() => first.result.current.historyAction('redo'));
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')[0]).toMatchObject({
      fontSize: 40,
      text: 'ASTER\nsupport',
    }),
  );
  first.unmount();
  const second = setup();
  await waitFor(() =>
    expect(second.result.current.state.history.present[0]).toMatchObject({
      fontSize: 40,
      text: 'ASTER\nsupport',
    }),
  );
  void act(() => {
    second.result.current.onPointerDown(second.event('pointerdown', 315, 245));
    second.result.current.onPointerUp(second.event('pointerup', 315, 245));
  });
  expect(second.result.current.state.selectedId).toBe(original.id);
  void act(() => second.result.current.changeStyle({ fontSize: 8 }));
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')[0].fontSize).toBe(
      8,
    ),
  );
});

it('redraws live brush previews without rerendering the chart React tree per touch sample', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  void act(() => hook.result.current.selectTool('brush'));
  void act(() =>
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 180)),
  );
  const controller = hook.result.current;
  hook.options.redrawRef.current.mockClear();
  void act(() => {
    for (let x = 210; x < 400; x += 10)
      hook.result.current.onPointerMove(hook.event('pointermove', x, 180));
  });
  expect(hook.result.current).toBe(controller);
  expect(hook.options.redrawRef.current).toHaveBeenCalled();
  expect(controller.getRenderState().drawings[0].points.length).toBeGreaterThan(
    10,
  );
  void act(() =>
    hook.result.current.onPointerUp(hook.event('pointerup', 390, 180)),
  );
  expect(hook.result.current.state.history.present).toHaveLength(1);
});

it('isolates token identities and never saves an unfinished or cancelled drawing', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  void act(() => hook.result.current.selectTool('trend'));
  void act(() =>
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 200)),
  );
  void act(() =>
    hook.result.current.onPointerMove(hook.event('pointermove', 400, 120)),
  );
  void act(() =>
    hook.result.current.onPointerUp(hook.event('pointercancel', 400, 120)),
  );
  expect(hook.result.current.state.history.present).toEqual([]);
  expect(setItem).not.toHaveBeenCalled();
  hook.line();
  await waitFor(() => expect(stored.size).toBe(1));
  hook.rerender({ ...hook.options, storageKey: 'BNB' });
  await waitFor(() =>
    expect(hook.result.current.state.history.present).toEqual([]),
  );
  expect(stored.size).toBe(1);
});

it('serializes local saves so a slow old write cannot overwrite a newer edit', async () => {
  let finishWrite: (() => void) | undefined;
  setItem.mockImplementationOnce(
    (key, value) =>
      new Promise<void>((resolve) => {
        finishWrite = () => {
          stored.set(key, value);
          resolve();
        };
      }),
  );
  const hook = setup('write-order');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  hook.line();
  await waitFor(() => expect(setItem).toHaveBeenCalledTimes(1));
  void act(() => hook.result.current.changeStyle({ color: '#ff0000' }));
  expect(setItem).toHaveBeenCalledTimes(1);
  await act(async () => {
    finishWrite?.();
  });
  await waitFor(() => expect(setItem).toHaveBeenCalledTimes(2));
  expect(JSON.parse(stored.values().next().value ?? '[]')[0].color).toBe(
    '#ff0000',
  );
});

it('keeps drawing available after a storage failure and reports the failed save', async () => {
  setItem.mockRejectedValueOnce(new OneKeyLocalError('Storage unavailable'));
  const hook = setup('failed-write');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  hook.line();
  await waitFor(() => expect(hook.result.current.state.saveFailed).toBe(true));
  expect(hook.result.current.state.history.present).toHaveLength(1);
  void act(() => hook.result.current.changeStyle({ color: '#ff0000' }));
  await waitFor(() => expect(hook.result.current.state.saveFailed).toBe(false));
});

it('shares drawings and their undo history between charts of the same token', async () => {
  const first = setup('shared');
  const second = setup('shared');
  await waitFor(() => expect(first.result.current.state.ready).toBe(true));
  await waitFor(() => expect(second.result.current.state.ready).toBe(true));
  first.line();
  const [drawing] = first.result.current.state.history.present;
  expect(drawing.tool).toBe('trend');
  expect(second.result.current.getRenderState().drawings).toEqual([drawing]);
  // Selection stays with the chart that was drawn on.
  expect(first.result.current.state.selectedId).toBe(drawing.id);
  expect(second.result.current.state.selectedId).toBeNull();

  // A chart opened later joins the live drawings instead of reading storage.
  const third = setup('shared');
  await waitFor(() => expect(third.result.current.state.ready).toBe(true));
  expect(third.result.current.state.history.present).toEqual([drawing]);
  expect(getItem).toHaveBeenCalledTimes(1);

  // Another token stays apart.
  const other = setup('other');
  await waitFor(() => expect(other.result.current.state.ready).toBe(true));
  expect(other.result.current.state.history.present).toEqual([]);

  act(() => second.result.current.selectDrawing(drawing.id));
  act(() => third.result.current.historyAction('undo'));
  for (const chart of [first, second, third]) {
    expect(chart.result.current.state.history.present).toEqual([]);
    expect(chart.result.current.state.selectedId).toBeNull();
    expect(chart.result.current.state.selectedIds).toEqual([]);
  }
  act(() => first.result.current.historyAction('redo'));
  expect(second.result.current.state.history.present).toEqual([drawing]);
  await waitFor(() =>
    expect(
      JSON.parse(stored.get('trading-view-web-drawings:v1:shared') ?? '[]'),
    ).toEqual([drawing]),
  );

  // The remaining charts keep the drawings after one of them closes.
  first.unmount();
  act(() => second.result.current.removeDrawing(drawing.id));
  expect(third.result.current.state.history.present).toEqual([]);
  expect(first.result.current.state.history.present).toEqual([drawing]);
});

it('ends a drag when another chart changes the dragged drawing', async () => {
  const first = setup('shared-drag');
  const second = setup('shared-drag');
  await waitFor(() => expect(first.result.current.state.ready).toBe(true));
  await waitFor(() => expect(second.result.current.state.ready).toBe(true));
  first.line();
  const [drawing] = first.result.current.state.history.present;
  const drag = (fromY: number, toY: number) =>
    act(() => {
      first.result.current.onPointerDown(
        first.event('pointerdown', 300, fromY),
      );
      first.result.current.onPointerMove(first.event('pointermove', 300, toY));
    });
  const release = (y: number) =>
    act(() => {
      first.result.current.onPointerUp(first.event('pointerup', 300, y));
    });

  // A change to another drawing leaves the drag alone.
  drag(160, 200);
  second.line(-60);
  release(200);
  const [moved, other] = second.result.current.state.history.present;
  expect(moved.id).toBe(drawing.id);
  expect(moved.points).not.toEqual(drawing.points);
  expect(other.id).not.toBe(drawing.id);

  // Locking the dragged drawing in the other chart ends the drag, so the
  // release does not put the unlocked drawing back.
  drag(200, 240);
  expect(first.result.current.getRenderState().drawings[0]).not.toEqual(moved);
  act(() => second.result.current.selectDrawing(drawing.id));
  act(() => second.result.current.toggleSelectedLock());
  const locked = { ...moved, locked: true };
  expect(first.result.current.getRenderState().drawings).toEqual([
    locked,
    other,
  ]);
  release(240);
  for (const chart of [first, second])
    expect(chart.result.current.state.history.present).toEqual([locked, other]);
});

it('reports a failed save in every chart of the same token', async () => {
  setItem.mockRejectedValueOnce(new OneKeyLocalError('Storage unavailable'));
  const first = setup('shared-failed-write');
  const second = setup('shared-failed-write');
  await waitFor(() => expect(second.result.current.state.ready).toBe(true));
  first.line();
  await waitFor(() =>
    expect(second.result.current.state.saveFailed).toBe(true),
  );
  expect(first.result.current.state.saveFailed).toBe(true);
  act(() => second.result.current.historyAction('undo'));
  await waitFor(() =>
    expect(first.result.current.state.saveFailed).toBe(false),
  );
  expect(second.result.current.state.saveFailed).toBe(false);
});

it('gives a key press to the chart under the pointer, otherwise the focused one', async () => {
  const focused = setup('focused');
  const hovered = setup('hovered');
  await waitFor(() => expect(focused.result.current.state.ready).toBe(true));
  await waitFor(() => expect(hovered.result.current.state.ready).toBe(true));
  const focusedRoot = focused.options.rootRef.current;
  const hoveredRoot = hovered.options.rootRef.current;
  document.body.append(focusedRoot, hoveredRoot);
  const canvas = focusedRoot.querySelector('canvas');
  if (!canvas) throw new OneKeyLocalError('Missing chart canvas');
  canvas.tabIndex = 0;
  canvas.focus();
  expect(focusedRoot.contains(document.activeElement)).toBe(true);
  const isHovered = jest.spyOn(hoveredRoot, 'matches').mockReturnValue(true);
  for (const chart of [focused, hovered]) {
    act(() => {
      chart.result.current.onPointerMove(chart.event('pointermove', 200, 180));
    });
  }
  const press = () =>
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'j',
          code: 'KeyJ',
          altKey: true,
          cancelable: true,
        }),
      );
    });

  press();
  expect(hovered.result.current.state.history.present).toHaveLength(1);
  expect(focused.result.current.state.history.present).toHaveLength(0);

  isHovered.mockReturnValue(false);
  press();
  expect(hovered.result.current.state.history.present).toHaveLength(1);
  expect(focused.result.current.state.history.present).toHaveLength(1);

  focusedRoot.remove();
  hoveredRoot.remove();
});

it('takes the keys of the window that shows the chart, but not what is typed there', async () => {
  // Another window of the page, e.g. the floating chart's, with DOM classes of
  // its own, as an iframe has them.
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const frameWindow = frame.contentWindow as
    | (Window & typeof globalThis)
    | null;
  if (!frameWindow) throw new OneKeyLocalError('Missing frame window');
  const frameDocument = frameWindow.document;
  const chart = setup('floating', true, undefined, frameDocument);
  await waitFor(() => expect(chart.result.current.state.ready).toBe(true));
  const root = chart.options.rootRef.current;
  frameDocument.body.append(root);
  jest.spyOn(root, 'matches').mockReturnValue(true);
  act(() => {
    chart.result.current.onPointerMove(chart.event('pointermove', 200, 180));
  });
  const press = (target: EventTarget, EventClass: typeof KeyboardEvent) =>
    act(() => {
      target.dispatchEvent(
        new EventClass('keydown', {
          key: 'j',
          code: 'KeyJ',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

  // A key pressed in the app's own page is for the charts there.
  press(document, KeyboardEvent);
  expect(chart.result.current.state.history.present).toHaveLength(0);
  press(frameDocument, frameWindow.KeyboardEvent);
  expect(chart.result.current.state.history.present).toHaveLength(1);

  // A field of that window, e.g. a drawing's name, keeps the keys typed into
  // it, though it is no instance of the page's own classes.
  const field = frameDocument.createElement('input');
  root.append(field);
  expect(field instanceof HTMLElement).toBe(false);
  press(field, frameWindow.KeyboardEvent);
  expect(chart.result.current.state.history.present).toHaveLength(1);

  chart.unmount();
  frame.remove();
});

it('leaves a key to the focused chart when the pointer is over a chart of another window', async () => {
  // The page's chart and one in another window of the page, e.g. the floating
  // chart's: a key reaches only the window that has the keyboard.
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const frameWindow = frame.contentWindow as
    | (Window & typeof globalThis)
    | null;
  if (!frameWindow) throw new OneKeyLocalError('Missing frame window');
  const frameDocument = frameWindow.document;
  const page = setup('page');
  const floating = setup('floating', true, undefined, frameDocument);
  await waitFor(() => expect(page.result.current.state.ready).toBe(true));
  await waitFor(() => expect(floating.result.current.state.ready).toBe(true));
  const pageRoot = page.options.rootRef.current;
  const floatingRoot = floating.options.rootRef.current;
  document.body.append(pageRoot);
  frameDocument.body.append(floatingRoot);
  const focus = (root: HTMLElement) => {
    const canvas = root.querySelector('canvas');
    if (!canvas) throw new OneKeyLocalError('Missing chart canvas');
    canvas.tabIndex = 0;
    canvas.focus();
  };
  for (const chart of [page, floating]) {
    act(() => {
      chart.result.current.onPointerMove(chart.event('pointermove', 200, 180));
    });
  }
  const press = (target: Document, EventClass: typeof KeyboardEvent) =>
    act(() => {
      target.dispatchEvent(
        new EventClass('keydown', {
          key: 'j',
          code: 'KeyJ',
          altKey: true,
          cancelable: true,
        }),
      );
    });

  // The floating window has the keyboard, the pointer is over the page.
  focus(floatingRoot);
  const isPageHovered = jest.spyOn(pageRoot, 'matches').mockReturnValue(true);
  press(frameDocument, frameWindow.KeyboardEvent);
  expect(floating.result.current.state.history.present).toHaveLength(1);
  expect(page.result.current.state.history.present).toHaveLength(0);

  // And the other way round.
  isPageHovered.mockReturnValue(false);
  focus(pageRoot);
  jest.spyOn(floatingRoot, 'matches').mockReturnValue(true);
  press(document, KeyboardEvent);
  expect(page.result.current.state.history.present).toHaveLength(1);
  expect(floating.result.current.state.history.present).toHaveLength(1);

  page.unmount();
  floating.unmount();
  pageRoot.remove();
  frame.remove();
});

it('counts drawing tools placed outside the chart as part of it for key presses', async () => {
  const chart = setup('outside');
  const other = setup('other');
  await waitFor(() => expect(chart.result.current.state.ready).toBe(true));
  await waitFor(() => expect(other.result.current.state.ready).toBe(true));
  // As in a split view, whose grid shows the tools at the left of all charts.
  const tools = document.createElement('div');
  const toolButton = document.createElement('button');
  tools.append(toolButton);
  chart.rerender({ ...chart.options, toolsRef: { current: tools } });
  const chartRoot = chart.options.rootRef.current;
  const otherRoot = other.options.rootRef.current;
  document.body.append(chartRoot, otherRoot, tools);
  for (const hook of [chart, other]) {
    act(() => {
      hook.result.current.onPointerMove(hook.event('pointermove', 200, 180));
    });
  }
  const press = () =>
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'j',
          code: 'KeyJ',
          altKey: true,
          cancelable: true,
        }),
      );
    });

  // Focus in the tools, after picking one: the key is their chart's.
  act(() => toolButton.focus());
  press();
  expect(chart.result.current.state.history.present).toHaveLength(1);
  expect(other.result.current.state.history.present).toHaveLength(0);

  // So it is with the pointer over the tools.
  act(() => toolButton.blur());
  const isHovered = jest.spyOn(tools, 'matches').mockReturnValue(true);
  press();
  expect(chart.result.current.state.history.present).toHaveLength(2);
  expect(other.result.current.state.history.present).toHaveLength(0);

  isHovered.mockRestore();
  chartRoot.remove();
  otherRoot.remove();
  tools.remove();
});

it('leaves keys to the chart whose drawing tools are on screen', async () => {
  const shown = setup('shown');
  const hidden = setup('hidden');
  await waitFor(() => expect(shown.result.current.state.ready).toBe(true));
  await waitFor(() => expect(hidden.result.current.state.ready).toBe(true));
  // A chart of a split view that is not selected, under the pointer, while
  // the selected one has focus.
  hidden.rerender({ ...hidden.options, takesKeys: false });
  const shownRoot = shown.options.rootRef.current;
  const hiddenRoot = hidden.options.rootRef.current;
  document.body.append(shownRoot, hiddenRoot);
  const canvas = shownRoot.querySelector('canvas');
  if (!canvas) throw new OneKeyLocalError('Missing chart canvas');
  canvas.tabIndex = 0;
  canvas.focus();
  const isHovered = jest.spyOn(hiddenRoot, 'matches').mockReturnValue(true);
  for (const chart of [shown, hidden]) {
    act(() => {
      chart.result.current.onPointerMove(chart.event('pointermove', 200, 180));
    });
  }

  act(() => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'j',
        code: 'KeyJ',
        altKey: true,
        cancelable: true,
      }),
    );
  });

  // No tool is armed out of sight: the key is the selected chart's.
  expect(hidden.result.current.state.history.present).toHaveLength(0);
  expect(shown.result.current.state.history.present).toHaveLength(1);

  isHovered.mockRestore();
  shownRoot.remove();
  hiddenRoot.remove();
});

it('locks restored drawings against edit and delete while allowing unlock', async () => {
  const locked: IDrawing = {
    ...DEFAULT_DRAWING_STYLE,
    id: 'locked',
    tool: 'horizontal',
    points: [{ time: 1_700_001_200, price: 105 }],
    locked: true,
  };
  stored.set(
    'trading-view-web-drawings:v1:locked-token',
    JSON.stringify([locked]),
  );
  const hook = setup('locked-token');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  const point = drawingPointToScreen(locked.points[0], hook.projection);
  void act(() =>
    hook.result.current.onPointerDown(
      hook.event('pointerdown', point.x, point.y),
    ),
  );
  void act(() => {
    hook.result.current.removeSelected();
    hook.result.current.editPoint(0, { price: 115 });
  });
  expect(hook.result.current.state.history.present).toEqual([locked]);
  void act(() => hook.result.current.toggleSelectedLock());
  void act(() => hook.result.current.removeSelected());
  expect(hook.result.current.state.history.present).toEqual([]);
});

it('keeps the move cursor over a cross line before selection, on its selected handle and while dragging', async () => {
  const cross: IDrawing = {
    ...DEFAULT_DRAWING_STYLE,
    id: 'cross',
    tool: 'cross',
    points: [{ time: 1_700_001_200, price: 105 }],
    locked: false,
  };
  stored.set(
    'trading-view-web-drawings:v1:cross-cursor',
    JSON.stringify([cross]),
  );
  const hook = setup('cross-cursor');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  const point = drawingPointToScreen(cross.points[0], hook.projection);
  const hover = hook.event('pointermove', point.x, point.y);
  act(() => {
    hook.result.current.onPointerMove(hover);
  });
  expect(hover.currentTarget.style.cursor).toBe('move');
  act(() => {
    hook.result.current.onPointerDown(
      hook.event('pointerdown', point.x, point.y),
    );
    hook.result.current.onPointerUp(hook.event('pointerup', point.x, point.y));
    hook.result.current.onPointerMove(hover);
  });
  expect(hook.result.current.state.selectedId).toBe(cross.id);
  expect(hover.currentTarget.style.cursor).toBe('move');
  act(() => {
    hook.result.current.onPointerDown(
      hook.event('pointerdown', point.x, point.y),
    );
    hook.result.current.onPointerMove(
      hook.event('pointermove', point.x + 30, point.y + 20),
    );
    hook.result.current.onPointerUp(
      hook.event('pointerup', point.x + 30, point.y + 20),
    );
  });
  expect(hover.currentTarget.style.cursor).toBe('move');
  const moved = drawingPointToScreen(
    hook.result.current.state.history.present[0].points[0],
    hook.projection,
  );
  expect(moved.x).toBeCloseTo(point.x + 30);
  expect(moved.y).toBeCloseTo(point.y + 20);
});

it.each([0, 40])(
  'sets the move cursor when a selected cross starts dragging without hover at x offset %s',
  async (offsetX) => {
    const cross: IDrawing = {
      ...DEFAULT_DRAWING_STYLE,
      id: 'cross',
      tool: 'cross',
      points: [{ time: 1_700_001_200, price: 105 }],
      locked: false,
    };
    stored.set(
      'trading-view-web-drawings:v1:cross-no-hover',
      JSON.stringify([cross]),
    );
    const hook = setup('cross-no-hover');
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    act(() => hook.result.current.selectDrawing(cross.id));
    const point = drawingPointToScreen(cross.points[0], hook.projection);
    const down = hook.event('pointerdown', point.x + offsetX, point.y);
    down.currentTarget.style.cursor = 'crosshair';
    act(() => {
      hook.result.current.onPointerDown(down);
    });
    expect(down.currentTarget.style.cursor).toBe('move');
    act(() => {
      hook.result.current.onPointerMove(
        hook.event('pointermove', point.x + offsetX + 30, point.y + 20),
      );
    });
    expect(down.currentTarget.style.cursor).toBe('move');
    act(() => {
      hook.result.current.onPointerUp(
        hook.event('pointerup', point.x + offsetX + 30, point.y + 20),
      );
    });
    const moved = drawingPointToScreen(
      hook.result.current.state.history.present[0].points[0],
      hook.projection,
    );
    expect(moved.x).toBeCloseTo(point.x + 30);
    expect(moved.y).toBeCloseTo(point.y + 20);
  },
);

it('renders a brush continuously before release and saves strokes ending at their starting point', async () => {
  const hook = setup('brush');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  void act(() => hook.result.current.selectTool('brush'));
  void act(() =>
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 200)),
  );
  void act(() =>
    hook.result.current.onPointerMove(hook.event('pointermove', 300, 100)),
  );
  void act(() =>
    hook.result.current.onPointerMove(hook.event('pointermove', 400, 200)),
  );
  expect(hook.result.current.state.draft?.drawing.points).toHaveLength(3);
  expect(hook.result.current.state.history.present).toHaveLength(0);
  expect(setItem).not.toHaveBeenCalled();
  void act(() =>
    hook.result.current.onPointerMove(hook.event('pointermove', 200, 200)),
  );
  void act(() =>
    hook.result.current.onPointerUp(hook.event('pointerup', 200, 200)),
  );
  expect(hook.result.current.state.history.present[0].points).toHaveLength(4);
  await waitFor(() => expect(stored.size).toBe(1));
});

it('persists object visibility, name, lock and stacking order with undo support', async () => {
  const hook = setup('objects');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  hook.line();
  hook.line();
  const [first, second] = hook.result.current.state.history.present;
  void act(() =>
    hook.result.current.updateDrawing(first.id, {
      name: 'Support',
      hidden: true,
    }),
  );
  void act(() => hook.result.current.reorderDrawing(first.id, 1));
  expect(
    hook.result.current.state.history.present.map((drawing) => drawing.id),
  ).toEqual([second.id, first.id]);
  void act(() => hook.result.current.updateDrawing(first.id, { locked: true }));
  void act(() => hook.result.current.removeDrawing(first.id));
  expect(hook.result.current.state.history.present).toHaveLength(2);
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')[1]).toMatchObject({
      id: first.id,
      name: 'Support',
      locked: true,
      hidden: true,
    }),
  );
  void act(() => hook.result.current.historyAction('undo'));
  expect(hook.result.current.state.history.present[1].locked).toBe(false);
  void act(() => hook.result.current.historyAction('undo'));
  expect(
    hook.result.current.state.history.present.map((drawing) => drawing.id),
  ).toEqual([first.id, second.id]);
});

it('finishes variable-length paths as one undoable drawing and restores every anchor', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  void act(() => hook.result.current.selectTool('polyline'));
  for (const [x, y] of [
    [200, 220],
    [280, 120],
    [360, 240],
    [440, 100],
  ]) {
    void act(() => {
      hook.result.current.onPointerMove(hook.event('pointermove', x, y));
      hook.result.current.onPointerDown(hook.event('pointerdown', x, y));
      hook.result.current.onPointerUp(hook.event('pointerup', x, y));
    });
  }
  expect(hook.result.current.state.history.present).toHaveLength(0);
  expect(setItem).not.toHaveBeenCalled();
  void act(() => hook.result.current.finishPath());
  const [path] = hook.result.current.state.history.present;
  expect(path.points).toHaveLength(4);
  await waitFor(() => expect(setItem).toHaveBeenCalled());
  void act(() => hook.result.current.historyAction('undo'));
  expect(hook.result.current.state.history.present).toHaveLength(0);
  void act(() => hook.result.current.historyAction('redo'));
  await waitFor(() =>
    expect(JSON.parse(stored.values().next().value ?? '[]')).toEqual([path]),
  );
  hook.unmount();
  const restored = setup();
  await waitFor(() => expect(restored.result.current.state.ready).toBe(true));
  expect(restored.result.current.state.history.present).toEqual([path]);
});

it('tells a double click on a drawing or an unfinished path from one on the plot', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  const doubleClick = (x: number, y: number) => {
    let isTaken: boolean | undefined;
    act(() => {
      isTaken = hook.result.current.onDoubleClick(hook.event('dblclick', x, y));
    });
    return isTaken;
  };
  // Nothing drawn there: the chart has it, e.g. to maximize its panel.
  expect(doubleClick(300, 160)).toBe(false);
  hook.line();
  expect(doubleClick(600, 320)).toBe(false);
  expect(hook.result.current.state.editingCoordinates).toBe(false);
  // On the line it opens the line's coordinates.
  expect(doubleClick(300, 160)).toBe(true);
  expect(hook.result.current.state.editingCoordinates).toBe(true);
  // It finishes a path being drawn.
  void act(() => hook.result.current.selectTool('polyline'));
  for (const [x, y] of [
    [200, 260],
    [280, 300],
  ]) {
    void act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', x, y));
      hook.result.current.onPointerUp(hook.event('pointerup', x, y));
    });
  }
  expect(doubleClick(280, 300)).toBe(true);
  expect(hook.result.current.state.history.present).toHaveLength(2);
});

it('edits anchored text in viewport percentages without changing its price coordinates', async () => {
  const hook = setup();
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  void act(() => hook.result.current.selectTool('anchoredText'));
  void act(() =>
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 120)),
  );
  const first = hook.result.current.state.history.present[0];
  expect(first.anchor).toBeDefined();
  void act(() => hook.result.current.editAnchor({ x: 0.75, y: 0.25 }));
  expect(hook.result.current.state.history.present[0]).toMatchObject({
    points: first.points,
    anchor: { x: 0.75, y: 0.25 },
  });
  void act(() => hook.result.current.historyAction('undo'));
  expect(hook.result.current.state.history.present[0]).toEqual(first);
  void act(() => hook.result.current.editAnchor({ x: 2 }));
  expect(hook.result.current.state.history.present[0]).toEqual(first);
});

it('shows a drawing whose color was saved as a theme token and saves it as a hex color', async () => {
  const saved: IDrawing = {
    ...DEFAULT_DRAWING_STYLE,
    id: 'token',
    tool: 'rectangle',
    points: [
      { time: 1_700_000_600, price: 110 },
      { time: 1_700_001_200, price: 100 },
    ],
    locked: false,
    fillColor: '$red9',
  };
  const key = 'trading-view-web-drawings:v1:token-color';
  stored.set(key, JSON.stringify([saved]));

  const unrestored = setup('token-color');
  await waitFor(() => expect(unrestored.result.current.state.ready).toBe(true));
  expect(unrestored.result.current.state.history.present).toEqual([]);
  unrestored.unmount();

  const hook = setup('token-color', true, (color) =>
    color === '$red9' ? '#E5484D' : undefined,
  );
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  const restored = { ...saved, fillColor: '#E5484D' };
  expect(hook.result.current.state.history.present).toEqual([restored]);
  // Loading saves nothing: the token stays until the drawings are edited.
  expect(setItem).not.toHaveBeenCalled();

  // Another theme's restorer does not read the saved drawings again.
  const reads = getItem.mock.calls.length;
  hook.rerender({ ...hook.options, restoreColor: () => '#000000' });
  expect(getItem).toHaveBeenCalledTimes(reads);
  expect(hook.result.current.state.history.present).toEqual([restored]);

  hook.line();
  await waitFor(() => expect(setItem).toHaveBeenCalled());
  const [first, second] = JSON.parse(stored.get(key) ?? '[]') as IDrawing[];
  expect(first).toEqual(restored);
  expect(second.tool).toBe('trend');
});

it('tells where a drawing in view is, for the layers it is drawn over', async () => {
  const hook = setup('drawing-at');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  // A trend line from (200, 200) to (400, 120).
  hook.line();
  const hasDrawingAt = (x: number, y: number) =>
    hook.result.current.hasDrawingAt({ x, y });

  expect(hook.result.current.state.history.present).toHaveLength(1);
  expect(hasDrawingAt(300, 160)).toBe(true);
  expect(hasDrawingAt(300, 175)).toBe(false);
  // Past the price axis, where no drawing takes a press.
  expect(hasDrawingAt(hook.projection.layout.priceAxisX + 1, 160)).toBe(false);
  act(() => hook.result.current.toggle('hidden'));
  expect(hasDrawingAt(300, 160)).toBe(false);
  act(() => hook.result.current.toggle('hidden'));
  expect(hasDrawingAt(300, 160)).toBe(true);
});

it('finds a drawing where its label and each selected handle are painted', async () => {
  const hook = setup('drawing-painted');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  hook.line();
  act(() => hook.result.current.selectTool('note'));
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 300, 300));
    hook.result.current.onPointerUp(hook.event('pointerup', 300, 300));
  });
  const [line, placed] = hook.result.current.state.history.present;
  expect(placed?.tool).toBe('note');
  act(() => hook.result.current.selectDrawing(placed.id));
  act(() => hook.result.current.changeStyle({ text: 'TAKE PROFIT' }));
  const note = hook.result.current.state.history.present[1];
  const hasDrawingAt = (point: { x: number; y: number }) =>
    hook.result.current.hasDrawingAt(point);
  const pressAt = ({ x, y }: { x: number; y: number }) =>
    act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', x, y));
      hook.result.current.onPointerUp(hook.event('pointerup', x, y));
    });

  // Upper-case text is wider on the canvas than the estimate.
  const measure = (text: string, size: number) => text.length * size * 0.8;
  const [label] = getDrawingGeometry(note, hook.projection).labels;
  const estimated = getDrawingLabelLayout(label, hook.projection);
  const painted = getDrawingLabelLayout(label, hook.projection, measure);
  expect(painted.width).toBeGreaterThan(estimated.width + 20);
  const edge = {
    x: estimated.x + estimated.width + 10,
    y: painted.y + painted.height / 2,
  };
  pressAt({ x: 600, y: 60 });
  expect(hasDrawingAt(edge)).toBe(false);
  hook.rerender({ ...hook.options, measureText: measure });
  expect(hasDrawingAt(edge)).toBe(true);
  // A press there selects the note too.
  pressAt(edge);
  expect(hook.result.current.state.selectedIds).toEqual([note.id]);

  // The note's handle is apart from its label.
  const [handle] = getDrawingGeometry(note, hook.projection).handles;
  act(() => hook.result.current.selectDrawing(line.id));
  expect(hasDrawingAt(handle)).toBe(false);
  // Selected with the line, which is the one the handles drag for.
  act(() => hook.result.current.selectDrawing(note.id));
  act(() => hook.result.current.selectDrawing(line.id, true));
  expect(hook.result.current.state.selectedIds).toEqual([note.id, line.id]);
  expect(hasDrawingAt(handle)).toBe(true);
});

it('takes no press on a line drawn at 0%, also for its selection', async () => {
  const hook = setup('drawing-hidden-line');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  // A trend line from (200, 200) to (400, 120).
  hook.line();
  const [line] = hook.result.current.state.history.present;
  const pressAt = (x: number, y: number) =>
    act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', x, y));
      hook.result.current.onPointerUp(hook.event('pointerup', x, y));
    });
  act(() => hook.result.current.selectDrawing(line.id));
  act(() => hook.result.current.changeStyle({ opacity: 0 }));
  pressAt(600, 60);

  expect(hook.result.current.hasDrawingAt({ x: 300, y: 160 })).toBe(false);
  pressAt(300, 160);
  expect(hook.result.current.state.selectedIds).toEqual([]);
  act(() => hook.result.current.selectDrawing(line.id));
  act(() => hook.result.current.changeStyle({ opacity: 1 }));
  pressAt(600, 60);
  expect(hook.result.current.hasDrawingAt({ x: 300, y: 160 })).toBe(true);
});

it('takes a press on the fill of a drawing where it is painted, also for its selection', async () => {
  const hook = setup('drawing-fill');
  await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
  act(() => hook.result.current.selectTool('rectangle'));
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 200, 150));
    hook.result.current.onPointerUp(hook.event('pointerup', 200, 150));
  });
  act(() => {
    hook.result.current.onPointerMove(hook.event('pointermove', 400, 300));
  });
  act(() => {
    hook.result.current.onPointerDown(hook.event('pointerdown', 400, 300));
  });
  const [rectangle] = hook.result.current.state.history.present;
  expect(rectangle?.tool).toBe('rectangle');
  const press = (x: number, y: number) =>
    act(() => {
      hook.result.current.onPointerDown(hook.event('pointerdown', x, y));
      hook.result.current.onPointerUp(hook.event('pointerup', x, y));
    });
  // Nothing selected, so no handle is drawn.
  const deselect = () => press(600, 60);
  const inside = { x: 300, y: 225 };

  for (const fillOpacity of [undefined, 1, 0]) {
    if (fillOpacity !== undefined) {
      act(() => hook.result.current.selectDrawing(rectangle.id));
      act(() => hook.result.current.changeStyle({ fillOpacity }));
    }
    deselect();
    expect(hook.result.current.state.selectedIds).toEqual([]);
    // The default 20%, a full and an unpainted background.
    const painted = fillOpacity !== 0;
    expect(hook.result.current.hasDrawingAt(inside)).toBe(painted);
    press(inside.x, inside.y);
    expect(hook.result.current.state.selectedIds).toEqual(
      painted ? [rectangle.id] : [],
    );
    deselect();
    expect(hook.result.current.hasDrawingAt({ x: 300, y: 150 })).toBe(true);
  }
});
