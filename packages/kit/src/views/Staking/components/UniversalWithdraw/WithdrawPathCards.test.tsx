/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { EClaimType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnToken,
  IEarnTokenInfo,
  IEarnTransactionTip,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { WithdrawPathCards, WithdrawPathClaim } from './WithdrawPathCards';

import type { IWithdrawPathBox } from './WithdrawPathCards';

const mockClaimStart = jest.fn<void, []>();
const mockClaimState = { current: { disabled: false, loading: false } };

jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
    role,
    testID,
    ...props
  }: {
    children?: ReactNode;
    onPress?: () => void;
    role?: string;
    testID?: string;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
  }) =>
    role === 'radio' ? (
      <div
        role="radio"
        aria-checked={props['aria-checked']}
        aria-disabled={props['aria-disabled']}
        data-testid={testID}
        tabIndex={onPress ? 0 : -1}
        onClick={onPress}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onPress?.();
        }}
      >
        {children}
      </div>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Button: ({
      children,
      onPress,
      disabled,
      loading,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
      testID?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        data-loading={Boolean(loading)}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: ({ name }: { name: string }) => <i data-icon={name} />,
    SizableText: Container,
    Skeleton: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
  };
});
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({ buildKeyboardPressProps: () => undefined }),
);
jest.mock('../ProtocolDetails/EarnText', () => ({
  EarnText: ({ text }: { text?: { text?: string } }) => (
    <span>{text?.text}</span>
  ),
  resolveEarnAlertType: (type?: string, fallback?: string) => type ?? fallback,
}));
jest.mock('../ProtocolDetails/EarnActionIcon', () => ({
  EarnActionIcon: ({
    trigger,
  }: {
    trigger: (params: {
      onPress: () => void;
      disabled: boolean;
      loading: boolean;
    }) => ReactNode;
  }) => trigger({ onPress: () => mockClaimStart(), ...mockClaimState.current }),
}));

const claimToken: IEarnToken = {
  uniqueKey: 'claim-token',
  address: '0xclaim',
  decimals: 18,
  isNative: false,
  logoURI: '',
  name: 'Claim token',
  symbol: 'CLAIM',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: '',
  networkId: 'evm--1',
};
const claimTip: IEarnTransactionTip = {
  type: 'info',
  text: { text: 'Claim the previous withdrawal first' },
  description: { text: '1 CLAIM is ready' },
  button: {
    type: EClaimType.Claim,
    text: { text: 'Claim' },
    disabled: false,
    data: { balance: '1', token: { price: '1', info: claimToken } },
  },
};
const protocolInfo: IProtocolInfo = {
  stakeTag: '',
  provider: 'etherfi',
  networkId: 'evm--1',
  symbol: 'eETH',
  vault: '0xvault',
  providerDetail: { name: 'ether.fi', logoURI: '' },
};
const tokenInfo: IEarnTokenInfo = {
  accountId: 'account-a',
  networkId: 'evm--1',
  provider: 'etherfi',
  vault: '0xvault',
  balanceParsed: '2',
  token: claimToken,
  price: '1',
};

// P0R-4: a single way's Claim used to leave its line whenever it could not
// be pressed; Claim stays where it belongs, in a row or on its line
describe.each(['row', 'line'] as const)(
  'WithdrawPathClaim as a %s',
  (placement) => {
    beforeEach(() => {
      mockClaimStart.mockClear();
      mockClaimState.current = { disabled: false, loading: false };
    });

    const renderClaim = (
      overrides: Partial<ComponentProps<typeof WithdrawPathClaim>> = {},
    ) =>
      render(
        <WithdrawPathClaim
          tip={claimTip}
          protocolInfo={protocolInfo}
          tokenInfo={tokenInfo}
          isLocked={false}
          onClaimed={jest.fn()}
          placement={placement}
          lineTestID="claim-line"
          {...overrides}
        />,
      );

    it('keeps Claim in place, disabled, while the server holds it', () => {
      mockClaimState.current = { disabled: true, loading: false };
      const screen = renderClaim();
      const claim = screen.getByRole('button', { name: 'Claim' });
      expect(claim.hasAttribute('disabled')).toBe(true);
      fireEvent.click(claim);
      expect(mockClaimStart).not.toHaveBeenCalled();
    });

    it('keeps Claim in place, disabled, while the form is locked', () => {
      const screen = renderClaim({ isLocked: true });
      const claim = screen.getByRole('button', { name: 'Claim' });
      expect(claim.hasAttribute('disabled')).toBe(true);
      fireEvent.click(claim);
      expect(mockClaimStart).not.toHaveBeenCalled();
    });

    it('keeps Claim in place, spinning, while a claim is on its way', () => {
      mockClaimState.current = { disabled: true, loading: true };
      const screen = renderClaim();
      const claim = screen.getByRole('button', { name: 'Claim' });
      expect(claim.getAttribute('data-loading')).toBe('true');
      expect(claim.hasAttribute('disabled')).toBe(true);
    });

    it('starts the claim when it can be made', () => {
      const screen = renderClaim();
      fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
      expect(mockClaimStart).toHaveBeenCalledTimes(1);
    });

    it('shows nothing for a tip that is not a claim', () => {
      const screen = renderClaim({
        tip: { type: 'info', text: { text: 'Requests settle in turn' } },
      });
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByText('Requests settle in turn')).toBeNull();
    });
  },
);

describe('WithdrawPathClaim on its own line', () => {
  // WD-16: a single way's claim is a line of the form, Claim at its end
  it("writes a single way's claim as a line with Claim at its end", () => {
    mockClaimState.current = { disabled: false, loading: false };
    const screen = render(
      <WithdrawPathClaim
        tip={claimTip}
        protocolInfo={protocolInfo}
        tokenInfo={tokenInfo}
        isLocked={false}
        onClaimed={jest.fn()}
        placement="line"
        testID="claim"
        lineTestID="claim-line"
      />,
    );
    const line = screen.getByTestId('claim-line');
    expect(line.textContent).toContain('Claim the previous withdrawal first');
    expect(line.textContent).toContain('1 CLAIM is ready');
    expect(line.contains(screen.getByTestId('claim'))).toBe(true);
  });
});

describe('WithdrawPathCards', () => {
  const boxes: IWithdrawPathBox[] = [
    {
      withdrawType: 'instant',
      title: { text: 'Instant' },
      description: { text: '0.995' },
      subtitleDescription: { text: '0.5% fee' },
      tip: { type: 'warning', text: { text: 'Liquidity is low' } },
    },
    {
      withdrawType: 'queued',
      title: { text: 'Queued' },
      description: { text: '1' },
      subtitleDescription: { text: 'No fee' },
      tip: {
        type: 'warning',
        text: { text: 'The full unclaimed amount starts a new cooldown' },
      },
    },
  ];
  const renderCards = (
    overrides: Partial<ComponentProps<typeof WithdrawPathCards>> = {},
  ) =>
    render(
      <WithdrawPathCards
        boxes={boxes}
        selectedIndex={0}
        onSelect={jest.fn()}
        disabled={false}
        renderInlineAction={() => null}
        hasInlineClaim={() => false}
        {...overrides}
      />,
    );

  // WD-02: a way's own tip is written in its row, on the way picked
  it("writes the picked way's tip in its row and not the others'", () => {
    const screen = renderCards();
    expect(
      screen.getByRole('radio', { name: /Instant/ }).textContent,
    ).toContain('Liquidity is low');
    expect(
      screen.queryByText('The full unclaimed amount starts a new cooldown'),
    ).toBeNull();
  });

  it('says on a way that cannot be picked why, and takes no pick on it', () => {
    const onSelect = jest.fn();
    const screen = renderCards({
      boxes: [boxes[0], { ...boxes[1], disabled: true }],
      onSelect,
    });
    const queued = screen.getByRole('radio', { name: /Queued/ });
    expect(queued.getAttribute('aria-disabled')).toBe('true');
    expect(queued.textContent).toContain(
      'The full unclaimed amount starts a new cooldown',
    );
    fireEvent.click(queued);
    expect(onSelect).not.toHaveBeenCalled();
  });

  // WD-04: held between answers, the rows stay as they were, without a pick
  it('keeps the rows, with their fees, but takes no pick while held', () => {
    const onSelect = jest.fn();
    const screen = renderCards({ disabled: true, onSelect });
    const queued = screen.getByRole('radio', { name: /Queued/ });
    expect(queued.getAttribute('aria-disabled')).toBe('true');
    expect(queued.textContent).toContain('No fee');
    fireEvent.click(queued);
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen
        .getByRole('radio', { name: /Instant/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  // D252: Claim takes the place of the fee and the radio of a way held by
  // its claim
  it('puts Claim in place of the fee and the radio of a way held by its claim', () => {
    const held: IWithdrawPathBox = {
      ...boxes[1],
      disabled: true,
      tip: claimTip,
    };
    const screen = renderCards({
      boxes: [boxes[0], held],
      hasInlineClaim: (box) => box === held,
      renderInlineAction: (box) =>
        box === held ? (
          <button type="button" disabled>
            Claim
          </button>
        ) : null,
    });
    const queued = screen.getByRole('radio', { name: /Queued/ });
    expect(queued.textContent).toContain('Claim the previous withdrawal first');
    expect(queued.textContent).not.toContain('No fee');
    expect(queued.querySelector('[data-icon]')).toBeNull();
    expect(
      queued.parentElement?.contains(
        screen.getByRole('button', { name: 'Claim' }),
      ),
    ).toBe(true);
    expect(
      screen
        .getByRole('radio', { name: /Instant/ })
        .querySelector('[data-icon="CheckRadioSolid"]'),
    ).toBeTruthy();
  });
});
