/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import {
  InterestRateModelLegend,
  InterestRateModelTooltip,
} from './InterestRateModelChartShared';

let mockIsDesktopDesign = true;
let mockThemeVariant: 'light' | 'dark' = 'dark';

jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => mockThemeVariant,
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    useIsWebHorizontalLayout: () => mockIsDesktopDesign,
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
  const renderLegend = () =>
    render(
      <InterestRateModelLegend
        supplyApyLabel="Supply APY"
        borrowApyLabel="Borrow APY"
        currentUtilizationLabel="Current utilization"
      />,
    ).container;
  const readColors = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('i'), (node) =>
      node.getAttribute('data-color'),
    );

  beforeEach(() => {
    mockIsDesktopDesign = true;
    mockThemeVariant = 'dark';
  });

  it('lists Supply, Borrow, then the current utilization', () => {
    expect(readTexts(renderLegend())).toEqual([
      'Supply APY',
      'Borrow APY',
      'Current utilization',
    ]);
  });

  // OK-70463: the model's green was a darker one than the chart above it
  it("takes the rate charts' colors on the desktop design, per theme", () => {
    expect(readColors(renderLegend())).toEqual([
      '#43FEA4AB',
      '#DA8A00C9',
      '$iconSubdued',
    ]);
    mockThemeVariant = 'light';
    expect(readColors(renderLegend())).toEqual([
      '#008647D4',
      '#DA8A00C9',
      '$iconSubdued',
    ]);
  });

  it('keeps its own colors on the phone', () => {
    mockIsDesktopDesign = false;
    expect(readColors(renderLegend())).toEqual([
      '#008347D6',
      '#DA8A00C9',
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
