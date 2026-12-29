/** @jest-environment jsdom */
/* oxlint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events */
import type { ReactElement, ReactNode } from 'react';

import { fireEvent, render, renderHook, screen } from '@testing-library/react';

import {
  EarnWaysFundingValue,
  EarnWaysRow,
  getEarnWaysSecondaryAction,
  useEarnFeeShortReason,
} from './EarnWaysRow';

import type {
  IEarnWay,
  IEarnWaySource,
  IEarnWaysState,
} from './earnWays.types';
import type { IEarnFeeShortfall } from './useEarnFeeShortfall';

type IMockOption = {
  value: string;
  label: (state: { active: boolean; hovered: boolean }) => ReactElement;
  testID?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  itemStyleProps?: { w?: number; opacity?: number; hoverStyle?: object };
};

let mockDesktopDesign = true;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id} ${JSON.stringify(values)}` : id,
  }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockDesktopDesign,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({ networkId, symbol }: { networkId: string; symbol: string }) => (
    <span data-token={`${symbol}@${networkId}`} />
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    XStack: Box,
    Stack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Icon: ({ name }: { name: string }) => <i data-icon={name} />,
    Tooltip: ({
      renderTrigger,
      renderContent,
      triggerAsChild,
    }: {
      renderTrigger: ReactNode;
      renderContent: string;
      triggerAsChild?: boolean;
    }) => (
      <div data-tip={renderContent} data-as-child={triggerAsChild}>
        {renderTrigger}
      </div>
    ),
    SegmentControl: ({
      value,
      options,
      onChange,
      size,
    }: {
      value: string;
      options: IMockOption[];
      onChange: (value: string) => void;
      size: string;
    }) => (
      <div data-size={size}>
        {options.map((option) => (
          <div
            key={option.value}
            role="button"
            tabIndex={0}
            data-testid={option.testID}
            aria-label={option.accessibilityLabel}
            aria-pressed={option.value === value}
            aria-disabled={Boolean(option.disabled)}
            data-mark={option.itemStyleProps?.w}
            data-opacity={option.itemStyleProps?.opacity}
            data-hover={option.itemStyleProps?.hoverStyle ? 'on' : undefined}
            onClick={() => onChange(option.value)}
          >
            {option.label({ active: option.value === value, hovered: false })}
          </div>
        ))}
      </div>
    ),
  };
});

const eth = {
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
  address: '',
  isNative: true,
};
const usdc = { ...eth, symbol: 'USDC', isNative: false, address: '0xusdc' };
const ethBase: IEarnWaySource = {
  key: 'eth-base',
  networkId: 'evm--8453',
  token: eth,
  amount: '0.0123',
};
const bridge: IEarnWay = {
  key: 'bridge:eth-base',
  kind: 'bridge',
  source: ethBase,
  fromAmount: '0.00102',
};
const swap: IEarnWay = {
  key: 'swap:usdc-arb',
  kind: 'swap',
  source: {
    key: 'usdc-arb',
    networkId: 'evm--42161',
    token: usdc,
    amount: '170.85',
  },
};
const card: IEarnWay = { key: 'card', kind: 'card' };
const receive: IEarnWay = { key: 'receive', kind: 'receive' };
const pick = jest.fn<void, [string]>();

function makeState(patch: Partial<IEarnWaysState> = {}): IEarnWaysState {
  const ways = patch.ways ?? [bridge, swap, card, receive];
  return {
    need: undefined,
    purpose: 'fee',
    ways,
    picked: ways[0],
    pick,
    phase: 'idle',
    locked: false,
    funding: undefined,
    visible: true,
    active: true,
    button: undefined,
    run: jest.fn(),
    networkNames: { 'evm--8453': 'Base', 'evm--42161': 'Arbitrum' },
    ...patch,
  };
}

beforeEach(() => {
  mockDesktopDesign = true;
  pick.mockReset();
});

it('renders nothing while there is no way to show', () => {
  const { container } = render(
    <EarnWaysRow ways={makeState({ visible: false })} />,
  );
  expect(container.innerHTML).toBe('');
});

it('spells out the pick and shows the other ways as named marks', () => {
  render(<EarnWaysRow ways={makeState()} />);
  const picked = screen.getByTestId('earn-way-bridge');
  expect(picked.getAttribute('aria-pressed')).toBe('true');
  expect(picked.getAttribute('data-mark')).toBeNull();
  expect(picked.textContent).toBe('Base0.0123 ETH');
  const marks = ['earn-way-swap', 'earn-way-card', 'earn-way-receive'].map(
    (id) => screen.getByTestId(id),
  );
  expect(marks.map((mark) => mark.getAttribute('data-mark'))).toEqual([
    '40',
    '40',
    '40',
  ]);
  expect(marks.map((mark) => mark.textContent)).toEqual(['', '', '']);
  expect(marks.map((mark) => mark.getAttribute('aria-label'))).toEqual([
    'Arbitrum 170.85 USDC',
    'global_buy_crypto',
    'global.receive',
  ]);
  // Each mark names itself across its whole face and lights up on hover;
  // the pick does neither
  const tip = screen.getByTestId('earn-way-card').querySelector('[data-tip]');
  expect(tip?.getAttribute('data-tip')).toBe('global_buy_crypto');
  expect(tip?.getAttribute('data-as-child')).toBe('true');
  expect(marks.map((mark) => mark.getAttribute('data-hover'))).toEqual([
    'on',
    'on',
    'on',
  ]);
  expect(picked.getAttribute('data-hover')).toBeNull();
  expect(picked.querySelector('[data-tip]')).toBeNull();
  fireEvent.click(screen.getByTestId('earn-way-card'));
  expect(pick).toHaveBeenCalledWith('card');
});

it('spells out both of two ways on the phone track', () => {
  mockDesktopDesign = false;
  const ways = [card, receive];
  render(<EarnWaysRow ways={makeState({ ways, picked: card })} />);
  expect(screen.getByTestId('earn-way-card').textContent).toBe(
    'global_buy_crypto',
  );
  expect(screen.getByTestId('earn-way-receive').textContent).toBe(
    'global.receive',
  );
  expect(
    screen
      .getByTestId('earn-way-card')
      .parentElement?.getAttribute('data-size'),
  ).toBe('large');
  // Touch has no hover
  expect(
    screen.getByTestId('earn-way-receive').getAttribute('data-hover'),
  ).toBeNull();
});

it('gives the unpicked of two desktop ways the hover background', () => {
  render(<EarnWaysRow ways={makeState({ ways: [card, receive] })} />);
  expect(
    screen.getByTestId('earn-way-receive').getAttribute('data-hover'),
  ).toBe('on');
  expect(
    screen.getByTestId('earn-way-card').getAttribute('data-hover'),
  ).toBeNull();
});

it('shows phone marks as bare icons, without hover labels', () => {
  mockDesktopDesign = false;
  render(<EarnWaysRow ways={makeState()} />);
  const mark = screen.getByTestId('earn-way-card');
  expect(mark.getAttribute('data-mark')).toBe('48');
  expect(mark.querySelector('[data-tip]')).toBeNull();
  expect(mark.querySelector('[data-icon="CreditCardOutline"]')).toBeTruthy();
  expect(mark.getAttribute('aria-label')).toBe('global_buy_crypto');
});

it('shows marks only after the red reason in the compact row', () => {
  render(<EarnWaysRow compact reason="Not enough ETH" ways={makeState()} />);
  expect(screen.getByText('Not enough ETH')).toBeTruthy();
  expect(screen.getByTestId('earn-way-bridge').getAttribute('data-mark')).toBe(
    '40',
  );
  expect(screen.getByTestId('earn-way-bridge').textContent).toBe('');
});

describe("Buy and Receive as the form's two buttons", () => {
  const secondary = { key: 'receive', label: 'Receive USDC' };

  it('shows no row: there is nothing to pick between', () => {
    const { container } = render(
      <EarnWaysRow
        ways={makeState({ ways: [card, receive], picked: card, secondary })}
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('keeps only the red reason in the compact row', () => {
    const view = render(
      <EarnWaysRow
        compact
        reason="Not enough ETH"
        testID="ways-row"
        ways={makeState({ ways: [card, receive], picked: card, secondary })}
      />,
    );
    expect(screen.getByTestId('ways-row').textContent).toBe('Not enough ETH');
    expect(screen.queryByTestId('earn-way-card')).toBeNull();
    expect(screen.queryByTestId('earn-way-receive')).toBeNull();
    // With no reason to give, nothing
    view.rerender(
      <EarnWaysRow
        compact
        testID="ways-row"
        ways={makeState({ ways: [card, receive], picked: card, secondary })}
      />,
    );
    expect(view.container.innerHTML).toBe('');
  });

  it("gives the form's second button the way it runs", () => {
    const runWay = jest.fn(async (_key: string) => undefined);
    expect(getEarnWaysSecondaryAction(undefined)).toBeUndefined();
    expect(getEarnWaysSecondaryAction(makeState({ runWay }))).toBeUndefined();
    expect(
      getEarnWaysSecondaryAction(makeState({ secondary })),
    ).toBeUndefined();
    const action = getEarnWaysSecondaryAction(
      makeState({ ways: [card, receive], secondary, runWay }),
    );
    expect(action?.label).toBe('Receive USDC');
    action?.onPress();
    expect(runWay).toHaveBeenCalledWith('receive');
  });
});

it('locks the other ways while one runs', () => {
  render(<EarnWaysRow ways={makeState({ locked: true, phase: 'funding' })} />);
  expect(
    screen.getByTestId('earn-way-bridge').getAttribute('aria-disabled'),
  ).toBe('false');
  const swapMark = screen.getByTestId('earn-way-swap');
  expect(swapMark.getAttribute('aria-disabled')).toBe('true');
  expect(swapMark.getAttribute('data-opacity')).toBe('0.4');
  expect(
    screen.getByTestId('earn-way-bridge').getAttribute('data-opacity'),
  ).toBeNull();
  // A locked row has no hover: no background, no label
  expect(swapMark.getAttribute('data-hover')).toBeNull();
  expect(swapMark.querySelector('[data-tip]')).toBeNull();
  expect(swapMark.querySelector('[data-token]')).toBeTruthy();
});

it('shows the balance a bridge spends and its wait in the fee row', () => {
  const { rerender } = render(
    <EarnWaysFundingValue
      ways={makeState({
        phase: 'funding',
        locked: true,
        funding: { kind: 'bridge', source: ethBase },
      })}
    />,
  );
  const value = screen.getByTestId('earn-ways-funding');
  expect(value.querySelector('[data-token]')?.getAttribute('data-token')).toBe(
    'ETH@evm--8453',
  );
  expect(value.textContent).toBe('Base');
  rerender(
    <EarnWaysFundingValue
      ways={makeState({
        phase: 'funding',
        locked: true,
        funding: { kind: 'bridge', source: ethBase, estimatedSeconds: 95 },
      })}
    />,
  );
  expect(screen.getByTestId('earn-ways-funding').textContent).toBe(
    'receive_arrival_time_min {"number":2}',
  );
  rerender(<EarnWaysFundingValue ways={makeState()} />);
  expect(screen.queryByTestId('earn-ways-funding')).toBeNull();
});

it('names what is short for the fee row', () => {
  const shortfall: IEarnFeeShortfall = {
    token: eth,
    networkId: 'evm--42161',
    networkName: 'Arbitrum',
    held: '0',
    fee: '0.001',
    shortfall: '0.001',
    isShort: true,
  };
  const { result, rerender } = renderHook(
    (props: { value: IEarnFeeShortfall | undefined }) =>
      useEarnFeeShortReason(props.value),
    { initialProps: { value: shortfall } },
  );
  expect(result.current).toBe(
    'insufficient_native_for_network_fees__msg {"symbol":"ETH"}',
  );
  rerender({ value: { ...shortfall, shortfall: '0', isShort: false } });
  expect(result.current).toBeUndefined();
  // A form across two networks names the one that is short
  const { result: named } = renderHook(() =>
    useEarnFeeShortReason(shortfall, { withNetwork: true }),
  );
  expect(named.current).toBe(
    `insufficient_native_for_network_fees__msg ${JSON.stringify({
      symbol:
        'binance_deposit_asset_on_network__desc {"symbol":"ETH","network":"Arbitrum"}',
    })}`,
  );
});
