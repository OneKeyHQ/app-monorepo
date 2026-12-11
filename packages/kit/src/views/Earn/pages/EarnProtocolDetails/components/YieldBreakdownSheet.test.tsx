/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPopupActionIcon } from '@onekeyhq/shared/types/staking';

import { YieldBreakdownSheet } from './YieldBreakdownSheet';

const mockEvents: string[] = [];
const mockClosePopover = jest.fn(async () => {
  mockEvents.push('close');
});

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} role={role} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID} role={role}>
        {children}
      </div>
    );
  return {
    Divider: () => null,
    Icon: ({ name }: { name: string }) => <i data-testid={name} />,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({ buildKeyboardPressProps: () => undefined }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnIcon',
  () => ({ EarnIcon: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text }: { text?: { text: string } }) => (
      <span>{text?.text}</span>
    ),
  }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

const data = {
  title: { text: 'Yield' },
  items: [
    {
      title: { text: 'Base APY' },
      value: '+3.80%',
      kind: 'base',
      rate: '3.8',
    },
    {
      title: { text: 'Campaign bonus APY' },
      value: '+1.41%',
      kind: 'campaign',
      rate: '1.41',
    },
  ],
} as unknown as IEarnPopupActionIcon['data'];

beforeEach(() => {
  platformEnv.isNative = false;
  mockEvents.length = 0;
  mockClosePopover.mockClear();
});

// G5.20: the vault page has no bonus block; the bonus row of the rate's
// breakdown opens the campaign rules
describe('YieldBreakdownSheet campaign rules', () => {
  it('closes the breakdown, then opens the rules, from the campaign row alone', async () => {
    const onCampaignPress = jest.fn(() => {
      mockEvents.push('rules');
    });
    render(
      <YieldBreakdownSheet data={data} onCampaignPress={onCampaignPress} />,
    );
    const row = screen.getByTestId('earn-yield-campaign-rules');
    expect(row.textContent).toContain('Campaign bonus APY');
    expect(row.getAttribute('role')).toBe('button');
    expect(screen.getAllByTestId('ChevronRightSmallOutline')).toHaveLength(1);
    fireEvent.click(screen.getByText('Base APY'));
    expect(onCampaignPress).not.toHaveBeenCalled();
    fireEvent.click(row);
    await waitFor(() => expect(onCampaignPress).toHaveBeenCalledTimes(1));
    expect(mockEvents).toEqual(['close', 'rules']);
  });

  it('gives native no web role', () => {
    platformEnv.isNative = true;
    render(<YieldBreakdownSheet data={data} onCampaignPress={jest.fn()} />);
    expect(
      screen.getByTestId('earn-yield-campaign-rules').getAttribute('role'),
    ).toBeNull();
  });

  it('keeps every row plain without rules to open', () => {
    render(<YieldBreakdownSheet data={data} />);
    expect(screen.queryByTestId('earn-yield-campaign-rules')).toBeNull();
    expect(screen.queryByTestId('ChevronRightSmallOutline')).toBeNull();
  });
});
