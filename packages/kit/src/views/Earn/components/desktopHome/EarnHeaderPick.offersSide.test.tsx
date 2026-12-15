/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { EarnHeaderOffersSide } from './EarnHeaderPick';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    w,
  }: {
    children?: ReactNode;
    testID?: string;
    w?: number;
  }) => (
    <div data-testid={testID} data-width={w}>
      {children}
    </div>
  );
  return {
    Icon: () => null,
    SizableText: Box,
    Spinner: () => null,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));

describe('EarnHeaderOffersSide', () => {
  it("puts the asset, then the network, at the offers' column's left edge (12-10)", () => {
    render(
      <EarnHeaderOffersSide
        width={380}
        asset={<span data-testid="asset" />}
        network={<span data-testid="network" />}
      >
        <span data-testid="history" />
      </EarnHeaderOffersSide>,
    );
    const asset = screen.getByTestId('asset');
    const network = screen.getByTestId('network');
    expect(asset.nextElementSibling).toBe(network);
    // The window's own controls stand apart, at the column's right
    expect(screen.getByTestId('history').parentElement).not.toBe(
      asset.parentElement,
    );
    expect(asset.closest('[data-width="380"]')).toBeTruthy();
  });

  it('keeps the network alone where the title holds the asset', () => {
    render(
      <EarnHeaderOffersSide
        width={380}
        asset={null}
        network={<span data-testid="network" />}
      />,
    );
    expect(screen.getByTestId('network').parentElement?.children).toHaveLength(
      1,
    );
  });
});
