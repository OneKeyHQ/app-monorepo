/** @jest-environment jsdom */
import { fireEvent, render } from '@testing-library/react';

import { useEarnOfferVisibility } from './useEarnOfferVisibility';

function List({
  keys,
  selected = 'unitas',
}: {
  keys: string[];
  selected?: string;
}) {
  const ref = useEarnOfferVisibility(
    selected,
    keys.map((key) => ({ key })),
    24,
  );
  return (
    <div data-testid="earn-offer-routes-column">
      <div ref={ref as never}>
        {keys.map((key) => (
          <div key={key} data-testid={`earn-offer-${key}`} />
        ))}
      </div>
    </div>
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

function setup(keys: string[]) {
  const view = render(<List keys={keys} />);
  const column = view.getByTestId('earn-offer-routes-column');
  Object.defineProperty(column, 'clientHeight', { value: 200 });
  column.getBoundingClientRect = () =>
    ({ top: 100, bottom: 300, height: 200 }) as DOMRect;
  const measure = (top: number, selected = 'unitas') => {
    view.getByTestId(`earn-offer-${selected}`).getBoundingClientRect = () =>
      ({ top, bottom: top + 60, height: 60 }) as DOMRect;
    jest.advanceTimersByTime(20);
  };
  return { view, column, measure };
}

it('realigns the same key after sorting in either direction, clear of the fade', () => {
  const { view, column, measure } = setup(['unitas', 'aave']);
  measure(110);
  expect(column.scrollTop).toBe(0);
  view.rerender(<List keys={['aave', 'unitas']} />);
  measure(260);
  expect(column.scrollTop).toBe(44);
  view.rerender(<List keys={['unitas', 'aave']} />);
  measure(56);
  expect(column.scrollTop).toBe(0);
});

it('waits for an absent card, respects wheel input and resumes on another pick', () => {
  const { view, column, measure } = setup(['aave']);
  view.rerender(<List keys={['aave', 'unitas']} />);
  measure(260);
  expect(column.scrollTop).toBe(44);
  fireEvent.wheel(column);
  view.rerender(<List keys={['unitas', 'aave']} />);
  measure(56);
  expect(column.scrollTop).toBe(44);
  view.rerender(<List selected="aave" keys={['unitas', 'aave']} />);
  measure(80, 'aave');
  expect(column.scrollTop).toBe(24);
});

it('still aligns after clicking the selected card without scrolling', () => {
  const { view, column, measure } = setup(['unitas', 'aave']);
  measure(110);
  const selected = view.getByTestId('earn-offer-unitas');
  fireEvent.pointerDown(selected);
  fireEvent.click(selected);
  view.rerender(<List keys={['aave', 'unitas']} />);
  measure(260);
  expect(column.scrollTop).toBe(44);
});

it('remembers manual input while the selected card is missing', () => {
  const { view, column, measure } = setup(['unitas', 'aave']);
  measure(110);
  view.rerender(<List keys={['aave']} />);
  fireEvent.wheel(column);
  column.scrollTop = 30;
  view.rerender(<List keys={['aave', 'unitas']} />);
  measure(260);
  expect(column.scrollTop).toBe(30);
  view.rerender(<List selected="aave" keys={['aave', 'unitas']} />);
  measure(80, 'aave');
  expect(column.scrollTop).toBe(10);
});

it('respects a wheel gesture before the first selected card arrives', () => {
  const { view, column, measure } = setup(['aave']);
  fireEvent.wheel(column);
  column.scrollTop = 20;
  view.rerender(<List keys={['aave', 'unitas']} />);
  measure(260);
  expect(column.scrollTop).toBe(20);
});
