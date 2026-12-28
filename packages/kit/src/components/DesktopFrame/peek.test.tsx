/** @jest-environment jsdom */
import { act, fireEvent, render } from '@testing-library/react';

import { usePeek } from './peek';

const root = document.documentElement;
const peek = () => root.getAttribute('data-ws-peek');
// The slides that are under way, each ended by hand.
let slides: { finished: Promise<void>; end: () => void; stop: () => void }[];
const slide = () => {
  let end = () => {};
  let stop = () => {};
  const finished = new Promise<void>((resolve, reject) => {
    end = resolve;
    stop = () => reject(new Error('AbortError'));
  });
  slides.push({ finished, end, stop });
};

function Frame({ collapsed }: { collapsed: boolean }) {
  const { open, onPoint } = usePeek(collapsed);
  return (
    <>
      <button type="button" onPointerEnter={onPoint}>
        {open ? 'open' : 'shut'}
      </button>
      <nav className="ws-sidebar">
        <div className="ws-inner" />
      </nav>
    </>
  );
}
const point = (button: Element) =>
  fireEvent(
    button,
    Object.assign(new MouseEvent('pointerover', { bubbles: true }), {
      pointerType: 'mouse',
    }),
  );

beforeEach(() => {
  slides = [];
  root.removeAttribute('data-ws-peek');
  Object.assign(Element.prototype, { getAnimations: () => slides });
});

it('moves the hidden sidebar only once it has slid out, however long that takes', async () => {
  jest.useFakeTimers();
  const { rerender } = render(<Frame collapsed={false} />);
  slide();
  rerender(<Frame collapsed />);
  await act(() => jest.advanceTimersByTimeAsync(5000));
  expect(peek()).toBeNull();
  slides[0].end();
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(peek()).toBe('out');
  jest.useRealTimers();
});

it('leaves it alone when it is shown again on its way out', async () => {
  const { rerender } = render(<Frame collapsed={false} />);
  slide();
  rerender(<Frame collapsed />);
  rerender(<Frame collapsed={false} />);
  await act(async () => slides[0].stop());
  expect(peek()).toBeNull();
});

it('is moved at once when nothing slides', async () => {
  const { rerender } = render(<Frame collapsed={false} />);
  await act(async () => rerender(<Frame collapsed />));
  expect(peek()).toBe('out');
});

it('stays on top until the page has moved out from under it when the float is kept', async () => {
  const { rerender, getByRole } = render(<Frame collapsed={false} />);
  await act(async () => rerender(<Frame collapsed />));
  point(getByRole('button'));
  expect(getByRole('button').textContent).toBe('open');
  expect(peek()).toBe('in');
  slide();
  await act(async () => rerender(<Frame collapsed={false} />));
  expect(peek()).toBe('in');
  await act(async () => slides[0].end());
  expect(peek()).toBeNull();
});
