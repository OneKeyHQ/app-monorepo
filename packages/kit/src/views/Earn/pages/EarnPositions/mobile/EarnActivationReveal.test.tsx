/** @jest-environment jsdom */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import {
  ActivationDateText,
  ActivationRevealSlot,
  ActivationRevealTitle,
  useActivationReveal,
} from './EarnActivationReveal';
import { buildEarnPortfolioView } from './earnPositionModel';
import {
  position as fixtureOf,
  token as tokenOf,
} from './earnPositionModel.fixtures';

import type { IEarnPositionView } from './earnPositionModel';

let mockReduceMotion = false;

jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => mockReduceMotion,
}));
// The suite maps every components path to one stand-in module (the scale
// the model imports included), so the stand-in's own exports stay
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<Record<string, unknown>>('@onekeyhq/components'),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({
    children,
    opacity,
    pointerEvents,
    'aria-hidden': ariaHidden,
  }: {
    children: ReactNode;
    opacity?: number;
    pointerEvents?: string;
    'aria-hidden'?: boolean;
  }) => (
    <div
      data-testid="layer"
      data-opacity={opacity}
      data-pointer-events={pointerEvents}
      aria-hidden={ariaHidden}
    >
      {children}
    </div>
  ),
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values?.time ? `Est. ${values.time}` : id,
    formatDate: (date: Date, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
        date,
      ),
  }),
}));

const translate = (id: ETranslations) => id as string;
const ACTIVATES_AT = Date.UTC(2026, 11, 2);

function holdingOf({
  amount,
  activating,
  owner,
}: {
  amount: string;
  activating?: string;
  owner: string;
}): IEarnPositionView {
  const position: IEarnPortfolioPosition = {
    ...fixtureOf({
      networkId: 'sol--101',
      chain: 'sol',
      protocol: 'everstake',
      protocolName: 'Everstake',
      category: 'staked',
      groupId: 'everstake:sol--101:SOL',
      name: 'Everstake SOL',
      assets: [tokenOf({ symbol: 'SOL', amount, price: 135.3 })],
      earn: activating
        ? {
            pendingActivation: {
              amount: activating,
              fiatValue: '135.3',
              activatesAt: ACTIVATES_AT,
            },
          }
        : {},
    }),
    owner,
  };
  return buildEarnPortfolioView({
    response: {
      positions: { 'sol--101': [position] },
      protocolSummaries: [],
      errors: [],
    },
    translate,
  }).protocols[0].positions[0];
}

// The row's Withdraw, which holds its press while the picker opens
function WithdrawButton() {
  const [isOpening, setIsOpening] = useState(false);
  return (
    <button type="button" onClick={() => setIsOpening(true)}>
      {isOpening ? 'Opening' : 'Withdraw'}
    </button>
  );
}

// What a card draws: its section titles, or the change once it plays
function Card({ position }: { position: IEarnPositionView }) {
  const reveal = useActivationReveal(position);
  if (!reveal) {
    return (
      <span data-testid="titles">
        {position.sections.map((section) => section.title).join(',')}
      </span>
    );
  }
  return (
    <>
      <ActivationRevealTitle reveal={reveal}>
        {ETranslations.earn_deposited}
      </ActivationRevealTitle>
      <ActivationRevealSlot reveal={reveal}>
        <WithdrawButton />
      </ActivationRevealSlot>
    </>
  );
}

function layerOf(text: string): HTMLElement {
  const layer = screen.getByText(text).closest('[data-testid="layer"]');
  if (!(layer instanceof HTMLElement)) {
    throw new OneKeyLocalError(`no layer around ${text}`);
  }
  return layer;
}

beforeEach(() => {
  mockReduceMotion = false;
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('writes the day a stake starts earning as Est. and a day and short month, and nothing for no day', () => {
  const { rerender, container } = render(
    <ActivationDateText activatesAt={ACTIVATES_AT} />,
  );
  expect(screen.getByText('Est. 2 Dec')).toBeTruthy();
  rerender(<ActivationDateText activatesAt={Number.NaN} />);
  expect(container.textContent).toBe('');
});

it('plays the change in place once the stake that was activating earns, then shows the end state (D393)', () => {
  const owner = 'owner-in-place';
  const { rerender } = render(
    <Card position={holdingOf({ amount: '1', activating: '1', owner })} />,
  );
  expect(screen.getByTestId('titles').textContent).toBe(
    ETranslations.earn_pending_activation,
  );
  rerender(<Card position={holdingOf({ amount: '1', owner })} />);
  // first the old state: Pending activation and its day, Withdraw hidden and
  // out of reach
  expect(layerOf(ETranslations.earn_pending_activation).dataset.opacity).toBe(
    '1',
  );
  expect(layerOf('Est. 2 Dec').dataset.opacity).toBe('1');
  expect(layerOf(ETranslations.earn_deposited).dataset.opacity).toBe('0');
  const withdraw = layerOf('Withdraw');
  expect(withdraw.dataset.opacity).toBe('0');
  expect(withdraw.dataset.pointerEvents).toBe('none');
  expect(withdraw.getAttribute('aria-hidden')).toBe('true');
  // 1.2 s after the card shows, Deposited and Withdraw rise in
  act(() => {
    jest.advanceTimersByTime(1199);
  });
  expect(layerOf('Withdraw').dataset.opacity).toBe('0');
  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(layerOf('Withdraw').dataset.opacity).toBe('1');
  expect(layerOf('Withdraw').dataset.pointerEvents).toBe('auto');
  expect(layerOf(ETranslations.earn_deposited).dataset.opacity).toBe('1');
  expect(layerOf(ETranslations.earn_pending_activation).dataset.opacity).toBe(
    '0',
  );
  expect(layerOf('Est. 2 Dec').dataset.opacity).toBe('0');
  // past the 0.48 s fade the old state goes and the new one stays in place
  act(() => {
    jest.advanceTimersByTime(600);
  });
  expect(screen.queryByText(ETranslations.earn_pending_activation)).toBeNull();
  expect(screen.queryByText('Est. 2 Dec')).toBeNull();
  expect(layerOf(ETranslations.earn_deposited).dataset.opacity).toBe('1');
  expect(layerOf('Withdraw').dataset.opacity).toBe('1');
  expect(layerOf('Withdraw').dataset.pointerEvents).toBe('auto');
  expect(layerOf('Withdraw').getAttribute('aria-hidden')).toBe('false');
});

it('keeps a Withdraw pressed during the change as it is when the change ends, and through later refreshes', () => {
  const owner = 'owner-press';
  const { rerender } = render(
    <Card position={holdingOf({ amount: '1', activating: '1', owner })} />,
  );
  rerender(<Card position={holdingOf({ amount: '1', owner })} />);
  act(() => {
    jest.advanceTimersByTime(1200);
  });
  const withdraw = screen.getByRole('button');
  fireEvent.click(withdraw);
  expect(withdraw.textContent).toBe('Opening');
  act(() => {
    jest.advanceTimersByTime(600);
  });
  // The same button, its press still in flight: a second press cannot open
  // the picker again
  expect(screen.getByRole('button')).toBe(withdraw);
  expect(withdraw.textContent).toBe('Opening');
  // A stake joining the earning one (D394) leaves the row as it is
  rerender(
    <Card position={holdingOf({ amount: '2', activating: '1', owner })} />,
  );
  expect(screen.getByRole('button')).toBe(withdraw);
  expect(withdraw.textContent).toBe('Opening');
  expect(layerOf(ETranslations.earn_deposited).dataset.opacity).toBe('1');
});

it('plays the change once for a card that mounts after the stake activated', () => {
  const owner = 'owner-remount';
  const first = render(
    <Card position={holdingOf({ amount: '1', activating: '1', owner })} />,
  );
  first.unmount();
  const second = render(<Card position={holdingOf({ amount: '1', owner })} />);
  expect(screen.getByText(ETranslations.earn_pending_activation)).toBeTruthy();
  act(() => {
    jest.advanceTimersByTime(1200);
  });
  act(() => {
    jest.advanceTimersByTime(600);
  });
  expect(screen.queryByText(ETranslations.earn_pending_activation)).toBeNull();
  expect(layerOf(ETranslations.earn_deposited).dataset.opacity).toBe('1');
  second.unmount();
  render(<Card position={holdingOf({ amount: '1', owner })} />);
  expect(screen.getByTestId('titles').textContent).toBe(
    ETranslations.earn_deposited,
  );
});

it('shows the end state at once under reduced motion', () => {
  mockReduceMotion = true;
  const owner = 'owner-reduced';
  const { rerender } = render(
    <Card position={holdingOf({ amount: '1', activating: '1', owner })} />,
  );
  rerender(<Card position={holdingOf({ amount: '1', owner })} />);
  expect(screen.getByTestId('titles').textContent).toBe(
    ETranslations.earn_deposited,
  );
  expect(screen.queryByText('Est. 2 Dec')).toBeNull();
});

it('plays nothing when a stake joins one that earns (D394), or for another account', () => {
  const { rerender } = render(
    <Card
      position={holdingOf({
        amount: '2',
        activating: '1',
        owner: 'owner-both',
      })}
    />,
  );
  expect(screen.getByTestId('titles').textContent).toBe(
    [ETranslations.earn_deposited, ETranslations.earn_pending_activation].join(
      ',',
    ),
  );
  rerender(<Card position={holdingOf({ amount: '2', owner: 'owner-both' })} />);
  expect(screen.getByTestId('titles').textContent).toBe(
    ETranslations.earn_deposited,
  );
  rerender(
    <Card
      position={holdingOf({
        amount: '1',
        activating: '1',
        owner: 'owner-before',
      })}
    />,
  );
  rerender(
    <Card position={holdingOf({ amount: '1', owner: 'owner-after' })} />,
  );
  expect(screen.getByTestId('titles').textContent).toBe(
    ETranslations.earn_deposited,
  );
});
