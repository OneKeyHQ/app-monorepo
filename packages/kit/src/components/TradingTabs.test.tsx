/** @jest-environment jsdom */
import { useRef } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { useTradingPagerInput } from './useTradingPagerInput';

jest.mock('@onekeyhq/components', () => ({ usePagerWheel: jest.fn() }));

function Panel({
  select,
  open,
}: {
  select: (index: number) => void;
  open: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { shouldSuppressPress } = useTradingPagerInput(ref, 0, 2, true, select);
  return (
    <div ref={ref}>
      <input aria-label="amount" />
      <button
        type="button"
        onClick={() => {
          if (!shouldSuppressPress()) open();
        }}
      >
        ETH
      </button>
    </div>
  );
}

function pointer(target: Element, type: string, clientX: number) {
  fireEvent(
    target,
    Object.assign(new MouseEvent(type, { clientX, bubbles: true }), {
      pointerType: 'mouse',
      pointerId: 1,
    }),
  );
}

it('leaves editable drags and text selections to the browser', () => {
  const select = jest.fn();
  render(<Panel select={select} open={jest.fn()} />);
  const input = screen.getByRole('textbox');
  pointer(input, 'pointerdown', 120);
  pointer(input, 'pointerup', 10);
  expect(select).not.toHaveBeenCalled();

  const row = screen.getByRole('button');
  pointer(row, 'pointerdown', 120);
  const selection = document.getSelection();
  selection?.selectAllChildren(row);
  try {
    pointer(row, 'pointerup', 10);
    expect(select).not.toHaveBeenCalled();
  } finally {
    selection?.removeAllRanges();
  }
});

it('blocks the click after a swipe but allows a subsequent screen-reader click', () => {
  const select = jest.fn();
  const open = jest.fn();
  render(<Panel select={select} open={open} />);
  const row = screen.getByRole('button');
  pointer(row, 'pointerdown', 120);
  pointer(row, 'pointerup', 10);
  expect(select).toHaveBeenCalledWith(1);
  fireEvent.click(row, { detail: 1 });
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(row, { detail: 0 });
  expect(open).toHaveBeenCalledTimes(1);
});
