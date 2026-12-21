/** @jest-environment jsdom */

import { createRef } from 'react';
import type { CSSProperties, ComponentProps } from 'react';

import { act, render, screen } from '@testing-library/react';

import type { ITradingViewNativeLiquidationMapHover } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';

import { PerpLiquidationMapCard } from './PerpLiquidationMapCard';

import type { IPerpLiquidationMapCardHandle } from './PerpLiquidationMapCard';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatRelativeTime: (value: number, unit: string) => `in ${value} ${unit}`,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  type IViewProps = ComponentProps<'div'> & CSSProperties & { testID?: string };
  const View = ({ children, ref, testID, ...style }: IViewProps) => {
    const { display, left, maxHeight, top, width } = style;
    return display === 'none' ? null : (
      <div
        ref={ref}
        data-testid={testID}
        style={{ left, maxHeight, top, width }}
      >
        {children}
      </div>
    );
  };
  return {
    Icon: () => null,
    SizableText: View,
    XStack: View,
    YStack: View,
    useTheme: () => ({ bgAccent: {}, bgCriticalStrong: {} }),
  };
});
jest.mock('./OrderBook/AnimatedDepthBlock', () => ({
  SideRatioSegments: () => null,
}));

const MINUTE = 60_000;
const BUCKET = {
  priceLow: 99,
  priceHigh: 100,
  side: 'long' as const,
  notionalUsd: 1000,
};

function renderCard(hover: Partial<ITradingViewNativeLiquidationMapHover>) {
  const ref = createRef<IPerpLiquidationMapCardHandle>();
  const getElement = (asOf: number) => (
    <PerpLiquidationMapCard
      ref={ref}
      groups={[{ groupSize: 1, sizeLabel: '', buckets: [BUCKET] }]}
      longColor="red"
      shortColor="green"
      snapshot={{
        asOf,
        nextAtEstimate: asOf + 12 * MINUTE,
        snapshotId: String(asOf),
      }}
    />
  );
  const { rerender } = render(getElement(Date.now()));
  const setHover = (next: Partial<ITradingViewNativeLiquidationMapHover>) =>
    act(() =>
      ref.current?.setHover({
        anchor: { x: 276, y: 90 },
        bucket: BUCKET,
        componentId: 'map',
        groupIndex: 0,
        priceLow: BUCKET.priceLow,
        priceHigh: BUCKET.priceHigh,
        referencePrice: 110,
        side: 'right',
        ...next,
      }),
    );
  setHover(hover);
  return {
    setHover,
    setSnapshot: (asOf: number) => rerender(getElement(asOf)),
  };
}

describe('PerpLiquidationMapCard', () => {
  let labelledHeight: number;
  beforeEach(() => {
    labelledHeight = 224;
    jest.useFakeTimers();
    // With its labels, which wrap in some languages, and without them.
    jest
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function getHeight(this: HTMLElement) {
        const hasLabels = this.textContent?.includes(
          ETranslations.limit_price_trigger,
        );
        return hasLabels ? labelledHeight : 84;
      });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('counts down to the next snapshot from the moment a new one arrives', () => {
    const { setSnapshot } = renderCard({});
    expect(screen.getByText(/in 12 minute/)).toBeTruthy();

    // Between two ticks of its clock.
    act(() => jest.advanceTimersByTime(25_000));
    setSnapshot(Date.now());
    expect(screen.getByText(/in 12 minute/)).toBeTruthy();
  });

  it('has its labels again over a bar that needs less height', () => {
    const chart = { left: 0, right: 340, top: 0, bottom: 139 };
    const hover = { chart, pane: { ...chart, top: 24, bottom: 78 } };
    const { setHover } = renderCard(hover);
    expect(screen.queryByText(ETranslations.limit_price_trigger)).toBeNull();

    labelledHeight = 116;
    setHover(hover);
    expect(screen.getByText(ETranslations.limit_price_trigger)).toBeTruthy();
  });

  // As in the smallest floating window, with charts above each other.
  it.each([
    { bottom: 84, lines: 3 },
    { bottom: 65, lines: 2 },
    { bottom: 40, lines: 0 },
  ])('shows $lines whole lines over $bottom px', ({ bottom, lines }) => {
    const chart = { left: 0, right: 340, top: 0, bottom };
    renderCard({ chart, pane: { ...chart, top: 24 } });
    expect(!!screen.queryByText('$1K')).toBe(lines >= 2);
    expect(!!screen.queryByText('-9.55%')).toBe(lines >= 3);
    expect(
      screen.queryByText(ETranslations.perp_liquidation_map_longs__title, {
        exact: false,
      }),
    ).toBeNull();
    expect(
      screen.queryByTestId(PerpTestIDs.LiquidationMapCard)?.style.maxHeight,
    ).toBe(lines ? `${bottom - 16}px` : undefined);
  });

  // In panels of a split view. A rail on the right stands past the price axis.
  it.each([
    { side: 'right', chart: [340, 139], pane: [0, 221, 78], card: [8, 205] },
    { side: 'left', chart: [303, 104], pane: [64, 248, 43], card: [36, 204] },
    // The price pane is too narrow for the details of a low card, not a tall one.
    { side: 'right', chart: [303, 104], pane: [0, 184, 43], card: [8, 204] },
    { side: 'right', chart: [303, 400], pane: [0, 184, 339], card: [8, 168] },
  ] as const)(
    'stays readable over a $chart chart, off its time axis',
    ({ side, chart: [chartRight, bottom], pane, card }) => {
      renderCard({
        side,
        chart: { left: 0, right: chartRight, top: 0, bottom },
        pane: { left: pane[0], right: pane[1], top: 24, bottom: pane[2] },
      });
      const { left, top, width } = screen.getByTestId(
        PerpTestIDs.LiquidationMapCard,
      ).style;

      // Where it is too tall with its labels, it has four lines without them.
      const label = screen.queryByText(ETranslations.limit_price_trigger);
      expect(!!label).toBe(bottom === 400);
      expect(parseInt(top, 10)).toBeGreaterThanOrEqual(8);
      expect(parseInt(top, 10) + (label ? 224 : 84)).toBeLessThan(bottom - 7);
      expect([left, width]).toEqual(card.map((value) => `${value}px`));
    },
  );
});
