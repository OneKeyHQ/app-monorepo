/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';

import { EarnPortfolioOverview } from './EarnPortfolioOverview';

import type { IEarnDesktopShares } from '../../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnProtocolView } from '../mobile/earnPositionModel';

jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnDesktopProtocolSplit',
  () => ({
    ProtocolSplit: ({ shares }: { shares: IEarnDesktopShares }) => (
      <div data-testid="split">
        {shares.top
          .map((share) => `${share.name} ${share.percent}%`)
          .join(', ')}
        {shares.rest ? ` +${shares.rest.count}` : ''}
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
  it('draws the bar for a single protocol card at 100%', () => {
    render(
      <EarnPortfolioOverview
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 12 }),
        ]}
      />,
    );
    expect(screen.getByTestId('split').textContent).toBe('Morpho 100%');
  });

  it('counts one protocol on two networks as one share', () => {
    render(
      <EarnPortfolioOverview
        protocols={[
          protocolOf({ protocol: 'morpho', networkId: 'evm--1', value: 12 }),
          protocolOf({ protocol: 'morpho', networkId: 'evm--8453', value: 4 }),
        ]}
      />,
    );
    expect(screen.getByTestId('split').textContent).toBe('Morpho 100%');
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
