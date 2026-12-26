/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';

import type { IPortfolioSlice } from '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/DeFiPortfolioStats';

import { EarnPortfolioOverview } from './EarnPortfolioOverview';

import type { IEarnProtocolView } from '../mobile/earnPositionModel';

jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/DeFiPortfolioStackedBar',
  () => ({
    DeFiPortfolioStackedBar: ({
      slices,
      onPressSlice,
    }: {
      slices: IPortfolioSlice[];
      onPressSlice?: (protocolKeys: string[]) => void;
    }) => (
      <div data-testid="split">
        {slices.map((slice) => (
          <button
            key={slice.key}
            type="button"
            data-testid={`slice-${slice.key}`}
            onClick={() => onPressSlice?.(slice.protocolKeys ?? [slice.key])}
          >
            {`${slice.label} ${slice.percent.toFixed(1)}%`}
          </button>
        ))}
      </div>
    ),
  }),
);

function protocolOf({
  protocol,
  networkId,
  value,
}: {
  protocol: string;
  networkId: string;
  value: number;
}): IEarnProtocolView {
  return {
    key: `${networkId}-${protocol}`,
    protocol,
    networkId,
    name: protocol.charAt(0).toUpperCase() + protocol.slice(1),
    value: {
      value,
      hasAvailableValue: true,
      hasUnavailableValue: false,
    },
    positions: [],
  };
}

describe('EarnPortfolioOverview', () => {
  it('draws the stacked bar for a single protocol card at 100.0%', () => {
    render(
      <EarnPortfolioOverview
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 12 }),
        ]}
      />,
    );
    expect(screen.getByTestId('slice-morpho').textContent).toBe(
      'Morpho 100.0%',
    );
  });

  it('counts one protocol on two networks as one slice', () => {
    render(
      <EarnPortfolioOverview
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 12 }),
          protocolOf({ protocol: 'morpho', networkId: 'evm--8453', value: 4 }),
        ]}
      />,
    );
    expect(screen.getByTestId('slice-morpho').textContent).toBe(
      'Morpho 100.0%',
    );
  });

  it('forwards protocol keys for both a top slice and the Others slice', () => {
    const onOpenSplitProtocols = jest.fn();
    render(
      <EarnPortfolioOverview
        onOpenSplitProtocols={onOpenSplitProtocols}
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 50 }),
          protocolOf({ protocol: 'aave', networkId: 'evm--1', value: 25 }),
          protocolOf({ protocol: 'spark', networkId: 'evm--1', value: 10 }),
          protocolOf({ protocol: 'pendle', networkId: 'evm--1', value: 9 }),
          protocolOf({ protocol: 'lido', networkId: 'evm--1', value: 2 }),
          protocolOf({ protocol: 'kamino', networkId: 'sol--101', value: 4 }),
        ]}
      />,
    );
    fireEvent.click(screen.getByTestId('slice-morpho'));
    expect(onOpenSplitProtocols).toHaveBeenLastCalledWith(['morpho']);

    // lido is 2% (< 3% floor), so top-5 takes morpho, aave, spark, pendle, kamino and lido goes to others
    fireEvent.click(screen.getByTestId('slice-others'));
    expect(onOpenSplitProtocols).toHaveBeenLastCalledWith(['lido']);
  });

  it('draws nothing while nothing has a value yet', () => {
    render(
      <EarnPortfolioOverview
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 0 }),
        ]}
      />,
    );
    expect(screen.queryByTestId('split')).toBeNull();
  });
});
