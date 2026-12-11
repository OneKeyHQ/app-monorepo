import { drawFloatingChart } from './floatingChartRenderer';

import type { IFloatingChartCandle } from './floatingChartModel';
import type {
  IFloatingChartContent,
  IFloatingChartContext,
} from './floatingChartRenderer';
import type { IFloatingChartAppearance } from '../types';

interface IDrawnText {
  text: string;
  font: string;
  color: string;
}

/** Records what is drawn; text is 0.6 of its size wide per character. */
function createContext() {
  const texts: IDrawnText[] = [];
  const fills: string[] = [];
  const state = { font: '10px sans-serif', fillStyle: '', strokeStyle: '' };
  const fontSize = () =>
    Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10);
  const noop = () => undefined;
  const ctx = {
    get font() {
      return state.font;
    },
    set font(value: string) {
      state.font = value;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(value: string) {
      state.fillStyle = value;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(value: string) {
      state.strokeStyle = value;
    },
    lineWidth: 1,
    measureText: (text: string) => ({ width: text.length * fontSize() * 0.6 }),
    fillText: (text: string) => {
      texts.push({ text, font: state.font, color: state.fillStyle });
    },
    fillRect: () => {
      fills.push(state.fillStyle);
    },
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
  };
  return { ctx: ctx as unknown as IFloatingChartContext, texts, fills };
}

const appearance: IFloatingChartAppearance = {
  colors: {
    background: '#ffffff',
    text: '#000000',
    textSubdued: '#666666',
    badgeBackground: '#eeeeee',
    border: '#dddddd',
    positive: '#00aa00',
    negative: '#aa0000',
    candleUp: '#30a46c',
    candleDown: '#e5484d',
    wickUp: '#30a46c',
    wickDown: '#e5484d',
    priceLineUp: '#30a46c',
    priceLineDown: '#e5484d',
  },
  fonts: {
    regular: 'OneKeySans',
    medium: 'OneKeySans',
    semibold: 'OneKeySans',
  },
  labels: { price: 'Last price', close: 'Close', open: 'Open' },
  locale: 'en-US',
};

function candles(count: number): IFloatingChartCandle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 60_000 + index * 10;
    return {
      time: 1_796_000_000_000 + index * 3_600_000,
      closeTime: 1_796_000_000_000 + (index + 1) * 3_600_000 - 1,
      open: close - 5,
      high: close + 20,
      low: close - 20,
      close,
      closeText: `${close}.0`,
      trades: 1,
    };
  });
}

function draw(content: Partial<IFloatingChartContent>) {
  const recorded = createContext();
  drawFloatingChart(
    recorded.ctx,
    {
      instrument: {
        coin: 'BTC',
        title: 'BTCUSDC',
        badge: 'Perp',
        interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
      },
      appearance,
      candles: candles(80),
      changePercent: 2.784,
      isStale: false,
      ...content,
    },
    () => 0,
  );
  return recorded;
}

describe('floating chart renderer (web)', () => {
  it('draws the pair, the latest price and its change', () => {
    const { texts } = draw({});
    const drawn = texts.map(({ text }) => text);
    expect(drawn.slice(0, 5)).toEqual([
      'OneKey',
      'BTCUSDC',
      'Perp',
      '· 1H',
      '60,790.0',
    ]);
    expect(drawn).toEqual(
      expect.arrayContaining(['+2.78% ', '· Last price', '60810', '60410']),
    );
    expect(texts.find(({ text }) => text === '60,790.0')?.font).toBe(
      '600 22px "OneKeySans", sans-serif',
    );
    expect(texts.find(({ text }) => text === '+2.78% ')?.color).toBe('#00aa00');
    // Time labels under the chart.
    expect(drawn.some((text) => /^\d\d:\d\d$|^\d\d\/\d\d$/.test(text))).toBe(
      true,
    );
  });

  it('waits for prices without drawing a chart', () => {
    const { texts } = draw({ candles: [], changePercent: undefined });
    expect(texts.map(({ text }) => text)).toEqual([
      'OneKey',
      'BTCUSDC',
      'Perp',
      '· 1H',
      '--',
      'Last price',
    ]);
  });

  it('shows the latest trade where no candle has it', () => {
    const { texts } = draw({
      candles: [],
      lastTradePrice: '0.012340',
      changePercent: undefined,
    });
    expect(texts.map(({ text }) => text)).toContain('0.012340');
    expect(texts.map(({ text }) => text)).not.toContain('--');
  });

  it('dims prices that stopped being live', () => {
    const { texts, fills } = draw({ isStale: true });
    expect(texts.find(({ text }) => text === '60,790.0')?.color).toBe(
      '#666666',
    );
    expect(texts.find(({ text }) => text === '+2.78% ')?.color).toBe('#666666');
    // Candles half way to the background, as solid colors.
    expect(fills).toContain('rgba(152, 210, 182, 1)');
    expect(fills).not.toContain('#30a46c');
  });

  it('fits a long pair into the row', () => {
    const { texts } = draw({
      instrument: {
        coin: 'xyz:NVDA',
        title: 'A-VERY-LONG-PAIR-NAME/USDC',
        badge: 'Perp',
        interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
      },
    });
    const title = texts[1];
    expect(title.text.endsWith('…')).toBe(true);
    expect(title.font).toBe('600 9px "OneKeySans", sans-serif');
  });
});
