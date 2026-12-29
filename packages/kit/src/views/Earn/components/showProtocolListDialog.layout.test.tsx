/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { ProtocolListContent } from './showProtocolListDialog';

let mockIsEarnDesktopDesign = false;

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Badge: Object.assign(Box, { Text: Box }),
    Dialog: { show: jest.fn() },
    Empty: () => null,
    Icon: () => null,
    SizableText: Box,
    Skeleton: () => null,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: false }),
  };
});
// The components stub has no layout hook: the design comes from here
jest.mock('../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../hooks/useEarnLayout')>(
    '../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsEarnDesktopDesign,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const MockListItem = ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid="protocol-row" onClick={onPress}>
      {children}
    </button>
  );
  MockListItem.Text = ({ primary }: { primary?: ReactNode }) => (
    <span>{primary}</span>
  );
  return { ListItem: MockListItem };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
  formatTvl: () => '',
}));
jest.mock('./AprText', () => ({ AprText: () => null }));
jest.mock('./EarnAprSuffixText', () => ({ EarnAprSuffixText: () => null }));

const protocol = {
  provider: { name: 'morpho', logoURI: '' },
  network: { networkId: 'evm--8453', name: 'Base', logoURI: '' },
} as unknown as IStakeProtocolListItem;

it.each([
  [false, 'P'],
  [true, 'D'],
] as const)(
  'hands the pick the design it happened in (desktop design %s)',
  async (isDesktopDesign, layout) => {
    mockIsEarnDesktopDesign = isDesktopDesign;
    const onProtocolSelect = jest.fn(async () => undefined);
    render(
      <ProtocolListContent
        symbol="USDC"
        accountId="account"
        protocols={[protocol]}
        onProtocolSelect={onProtocolSelect}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('protocol-row'));
    });
    expect(onProtocolSelect).toHaveBeenCalledWith(protocol, layout);
  },
);
