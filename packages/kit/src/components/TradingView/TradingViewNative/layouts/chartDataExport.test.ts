// cspell:ignore MACD
import {
  buildTradingViewNativeChartDataCsv,
  getTradingViewNativeChartDataFileName,
} from './chartDataExport';

import type { ITradingViewNativeChartData } from './chartDataExport';
import type { ITradingViewNativeIndicatorSeries } from '../utils/chartIndicators/types';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

const points: ITradingViewNativeChartData['points'] = [
  { t: 1_700_000_000, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
  { t: 1_700_003_600, o: 1.5, h: 3, l: 1, c: 2.5, v: 20 },
];

function mainSeries(
  patch: Partial<ITradingViewNativeIndicatorSeries>,
): ITradingViewNativeIndicatorSeries {
  return {
    indicator: 'MA',
    key: 'ma-7',
    kind: 'line',
    paint: 'indicatorOrangeStroke',
    values: [null, 1.25],
    ...patch,
  };
}

function pane(
  patch: Partial<ITradingViewNativeSubIndicatorRenderPane>,
): ITradingViewNativeSubIndicatorRenderPane {
  return {
    bands: [],
    fills: [],
    format: {
      precision: 2,
    } as ITradingViewNativeSubIndicatorRenderPane['format'],
    indicator: 'MACD',
    inputValues: {},
    instanceId: 'MACD',
    isVisible: true,
    key: 'MACD',
    scale: {} as ITradingViewNativeSubIndicatorRenderPane['scale'],
    series: [],
    shortTitle: 'MACD',
    title: 'MACD',
    ...patch,
  };
}

describe('buildTradingViewNativeChartDataCsv', () => {
  it('writes nothing without candles', () => {
    expect(
      buildTradingViewNativeChartDataCsv({
        points: [],
        indicatorSeries: [],
        subIndicatorPanes: [],
      }),
    ).toBe('');
  });

  it('writes a row per candle with every indicator plot on screen', () => {
    const series = (id: string, title: string, values: Array<number | null>) =>
      ({
        id,
        key: id,
        title,
        values,
        zOrder: 0,
      }) as unknown as ITradingViewNativeSubIndicatorRenderPane['series'][number];
    const csv = buildTradingViewNativeChartDataCsv({
      points,
      indicatorSeries: [
        mainSeries({ legendLabel: 'MA(7)' }),
        mainSeries({ key: 'hidden', visible: false }),
        mainSeries({ key: 'ema,"x"', values: [Number.NaN, 2] }),
      ],
      subIndicatorPanes: [
        pane({
          series: [
            series('dif', 'DIF', [0.1, 0.2]),
            series('macd', 'MACD', [null, 0.3]),
          ],
        }),
        pane({ isVisible: false, series: [series('x', 'X', [1, 1])] }),
      ],
    });
    expect(csv.split('\n')).toEqual([
      'time,open,high,low,close,volume,MA(7),"ema,""x""",MACD DIF,MACD',
      '2023-11-14T22:13:20.000Z,1,2,0.5,1.5,10,,,0.1,',
      '2023-11-14T23:13:20.000Z,1.5,3,1,2.5,20,1.25,2,0.2,0.3',
    ]);
  });

  it('names the columns of each pane of one indicator after that pane', () => {
    const series = (title: string, values: number[]) =>
      ({
        title,
        values,
      }) as unknown as ITradingViewNativeSubIndicatorRenderPane['series'][number];
    const csv = buildTradingViewNativeChartDataCsv({
      points,
      indicatorSeries: [],
      subIndicatorPanes: [
        pane({
          series: [series('DIF', [0.1, 0.2]), series('MACD', [0.3, 0.4])],
        }),
        pane({
          instanceId: 'MACD#2',
          series: [series('DIF', [1.1, 1.2]), series('MACD', [1.3, 1.4])],
        }),
      ],
      subIndicatorPaneLabels: { MACD: 'MACD', 'MACD#2': 'MACD 2' },
    });
    const [header, ...rows] = csv.split('\n').map((row) => row.split(','));

    expect(header.slice(6)).toEqual([
      'MACD DIF',
      'MACD',
      'MACD 2 DIF',
      'MACD 2',
    ]);
    // Read by column name, as a reader that keys each row by the header does:
    // a repeated name would leave only the last pane's values.
    expect(
      rows.map((row) =>
        Object.fromEntries(header.map((name, index) => [name, row[index]])),
      ),
    ).toEqual([
      expect.objectContaining({
        'MACD DIF': '0.1',
        MACD: '0.3',
        'MACD 2 DIF': '1.1',
        'MACD 2': '1.3',
      }),
      expect.objectContaining({
        'MACD DIF': '0.2',
        MACD: '0.4',
        'MACD 2 DIF': '1.2',
        'MACD 2': '1.4',
      }),
    ]);
  });
});

describe('getTradingViewNativeChartDataFileName', () => {
  it('keeps names safe for every file system', () => {
    expect(
      getTradingViewNativeChartDataFileName({
        exportedAt: '20261202-143000',
        interval: '1H',
        symbol: 'PURR/USDC',
      }),
    ).toBe('PURR_USDC_1H_20261202-143000.csv');
    expect(
      getTradingViewNativeChartDataFileName({
        exportedAt: '20261202-143000',
        interval: '4H',
        symbol: '//',
      }),
    ).toBe('chart_4H_20261202-143000.csv');
  });
});
