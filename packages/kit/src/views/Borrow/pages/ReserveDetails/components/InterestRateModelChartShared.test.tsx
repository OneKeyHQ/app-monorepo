/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import {
  INTEREST_RATE_CHART_COLORS,
  InterestRateModelLegend,
  InterestRateModelTooltip,
} from './InterestRateModelChartShared';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Icon: ({ color }: { color?: string }) => <i data-color={color} />,
  };
});

const readTexts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('span'), (node) => node.textContent);

// LEND-06 (12-04): the model reads in the page's order, supply first
describe('InterestRateModelLegend', () => {
  it('lists Supply, Borrow, then the current utilization, each in its line colour', () => {
    const { container } = render(
      <InterestRateModelLegend
        supplyApyLabel="Supply APY"
        borrowApyLabel="Borrow APY"
        currentUtilizationLabel="Current utilization"
      />,
    );
    expect(readTexts(container)).toEqual([
      'Supply APY',
      'Borrow APY',
      'Current utilization',
    ]);
    expect(
      Array.from(container.querySelectorAll('i'), (node) =>
        node.getAttribute('data-color'),
      ),
    ).toEqual([
      INTEREST_RATE_CHART_COLORS.supply.line,
      INTEREST_RATE_CHART_COLORS.borrow.line,
      '$iconSubdued',
    ]);
  });
});

describe('InterestRateModelTooltip', () => {
  it('shows the supply rate before the borrow rate', () => {
    const { container } = render(
      <InterestRateModelTooltip
        hoverData={{
          utilizationRatio: 0.8,
          supplyApy: 2.5,
          borrowApy: 4,
          x: 0,
          y: 0,
        }}
        popoverPosition={{ left: 0, translateXValue: 0, top: 0 }}
        utilizationRatioLabel="Utilization"
        supplyApyLabel="Supply APY"
        borrowApyLabel="Borrow APY"
      />,
    );
    expect(readTexts(container)).toEqual([
      'Utilization',
      '80.00%',
      'Supply APY',
      '2.50%',
      'Borrow APY',
      '4.00%',
    ]);
  });
});
