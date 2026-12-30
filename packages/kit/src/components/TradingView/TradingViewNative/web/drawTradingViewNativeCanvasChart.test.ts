import { drawTradingViewNativeCanvasScene } from './chartCanvasRenderer';
import { drawTradingViewNativeCanvasChart } from './drawTradingViewNativeCanvasChart';

let mockBar = { width: 20 };
jest.mock('./chartCanvasRenderer');
jest.mock('../utils/chartScene', () => ({
  buildTradingViewNativeChartScene: () => ({ stripCommands: [{ ...mockBar }] }),
}));

it('redraws the strip before the plot only when something in it changes', () => {
  const drawScene = jest.mocked(drawTradingViewNativeCanvasScene);
  const createCanvas = () => ({
    getBoundingClientRect: () => ({ height: 300, width: 64 }),
    getContext: () => ({ clearRect: jest.fn(), setTransform: jest.fn() }),
  });
  const canvases = { canvas: createCanvas(), stripCanvas: createCanvas() };
  const countDraws = (line: string) => {
    drawScene.mockClear();
    const options = { ...canvases, colors: { line }, runtimeState: {} };
    drawTradingViewNativeCanvasChart(options as never);
    return drawScene.mock.calls.length;
  };
  // The plot each time, and the strip with it when it is new.
  expect([countDraws('black'), countDraws('black')]).toEqual([2, 1]);
  mockBar = { width: 30 };
  expect([countDraws('black'), countDraws('black')]).toEqual([2, 1]);
  expect([countDraws('white'), countDraws('white')]).toEqual([2, 1]);
  // Another screen shows more pixels.
  globalThis.devicePixelRatio = 2;
  expect([countDraws('white'), countDraws('white')]).toEqual([2, 1]);
});
