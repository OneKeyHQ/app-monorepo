/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { usePerpsChartLines } from './usePerpsChartLines';

let mockGtMd = true;
let mockSettings: { showChartLines?: boolean; showLiquidationLine?: boolean } =
  {};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: mockGtMd }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [mockSettings],
  useSpotActiveOpenOrdersAtom: () => [{ openOrders: [] }],
}));
jest.mock('./usePerpsAccountScopedActivePositions', () => ({
  usePerpsAccountScopedActivePositions: () => [
    {
      position: {
        coin: 'BTC',
        szi: '1',
        entryPx: '80000',
        liquidationPx: '60000',
        unrealizedPnl: '10',
        leverage: { type: 'cross', value: 10 },
      },
    },
  ],
}));
jest.mock('./usePerpsAccountScopedOpenOrdersByCoin', () => ({
  usePerpsAccountScopedOpenOrdersByCoin: () => [
    {
      coin: 'BTC',
      oid: 1,
      orderType: 'Limit',
      side: 'B',
      sz: '1',
      limitPx: '70000',
    },
  ],
}));
jest.mock('./usePerpsChartInstrument', () => ({
  useActivePerpsChartInstrument: () => ({ mode: 'perp', coin: 'BTC' }),
}));

function getLineKinds(userAddress: string | undefined = '0xabc') {
  return renderHook(() =>
    usePerpsChartLines({ symbol: 'BTC', szDecimals: 5, userAddress }),
  ).result.current.map((line) => line.kind);
}

const ALL = ['liquidation', 'position', 'order'];

describe('usePerpsChartLines', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockGtMd = true;
    mockSettings = {};
  });

  it.each([
    [{}, ALL],
    [{ showChartLines: false }, []],
    [{ showChartLines: true, showLiquidationLine: false }, ALL.slice(1)],
    [{ showChartLines: false, showLiquidationLine: true }, ['liquidation']],
  ])('shows each line by its own switch on desktop: %j', (settings, kinds) => {
    mockSettings = settings;
    expect(getLineKinds()).toEqual(kinds);
  });

  it.each([
    { gtMd: false, isNative: false },
    { gtMd: false, isNative: true },
    { gtMd: true, isNative: true },
  ])('shows all lines by the one switch on %j', ({ gtMd, isNative }) => {
    mockGtMd = gtMd;
    jest.replaceProperty(platformEnv, 'isNative', isNative);

    mockSettings = { showChartLines: true, showLiquidationLine: false };
    expect(getLineKinds()).toEqual(ALL);

    mockSettings = { showChartLines: false, showLiquidationLine: true };
    expect(getLineKinds()).toEqual([]);
  });

  it('shows nothing without an account', () => {
    expect(getLineKinds('')).toEqual([]);
  });
});
