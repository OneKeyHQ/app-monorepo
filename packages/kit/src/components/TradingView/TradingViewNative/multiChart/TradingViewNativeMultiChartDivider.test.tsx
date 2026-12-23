/** @jest-environment jsdom */

import { createEvent, fireEvent, render } from '@testing-library/react';

import { TradingViewNativeMultiChartDivider } from './TradingViewNativeMultiChartDivider';

jest.mock('@onekeyhq/components', () => ({
  useTheme: () => new Proxy({}, { get: () => ({ val: '#000000' }) }),
}));

// OK-70081: the divider takes the pointer from the charts beside it.
it('passes on the pointer over it, except while it is dragged', () => {
  const onHover = jest.fn();
  const onMove = jest.fn();
  const { getByRole, unmount } = render(
    <TradingViewNativeMultiChartDivider
      divider={{ axis: 'columns', index: 0, position: 0.5, start: 0, end: 1 }}
      label="Resize"
      onEnd={jest.fn()}
      onHover={onHover}
      onMove={onMove}
      onStart={jest.fn()}
    />,
  );
  const divider = getByRole('separator');
  divider.setPointerCapture = jest.fn();
  divider.releasePointerCapture = jest.fn();
  const fire = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number) =>
    fireEvent(
      divider,
      Object.assign(createEvent[type](divider), {
        button: 0,
        clientX: x,
        clientY: 80,
      }),
    );

  fire('pointerMove', 566);
  expect(onHover).toHaveBeenLastCalledWith({ clientX: 566, clientY: 80 });
  fireEvent.pointerLeave(divider);
  expect(onHover).toHaveBeenLastCalledWith(null);

  fire('pointerMove', 566);
  fire('pointerDown', 566);
  expect(onHover).toHaveBeenLastCalledWith(null);
  onHover.mockClear();
  fire('pointerMove', 500);
  expect(onHover).not.toHaveBeenCalled();
  expect(onMove).toHaveBeenLastCalledWith(-66);
  fire('pointerUp', 500);
  fire('pointerMove', 501);
  expect(onHover).toHaveBeenLastCalledWith({ clientX: 501, clientY: 80 });

  // Taken away under the pointer, it gets no leave event.
  unmount();
  expect(onHover).toHaveBeenLastCalledWith(null);
});
