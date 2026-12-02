/** @jest-environment jsdom */

import { StrictMode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { LoanLtvBar } from '@onekeyhq/kit/src/views/Earn/pages/EarnLoanRouter/LoanLtvBar';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/components', () => ({
  SizableText: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
  useTheme: () => ({ focusRing: { val: '#000' } }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'dark',
}));
jest.mock('./loanToneColors', () => ({
  LOAN_BAR_SURFACES: {
    dark: {
      track: '#000',
      locked: '#000',
      used: '#000',
      wall: '#000',
      thumb: '#fff',
      thumbShadow: '',
      halo: '#000',
    },
  },
  useLoanToneColors: () => ({
    fill: { success: '#0f0', caution: '#ff0', critical: '#f00' },
  }),
}));

const bar = {
  used: 0,
  value: 0.2,
  cap: 0.8,
  liquidation: 0.9,
  isPreview: true,
};
const rect = {
  x: 0,
  y: 0,
  width: 200,
  height: 6,
  top: 0,
  right: 200,
  bottom: 6,
  left: 0,
  toJSON: () => ({}),
};

function pointer(element: Element, type: string, x: number, pointerId = 1) {
  const event = Object.assign(
    new Event(type, { bubbles: true, cancelable: true }),
    { clientX: x, pointerId },
  );
  fireEvent(element, event);
}

function getSlider() {
  const slider = screen.getByRole('slider');
  const track = slider.children[1];
  jest.spyOn(track, 'getBoundingClientRect').mockReturnValue(rect);
  return slider;
}

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
beforeEach(() => {
  frames = new Map();
  nextFrame = 0;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
    nextFrame += 1;
    frames.set(nextFrame, callback);
    return nextFrame;
  };
  globalThis.cancelAnimationFrame = (id: number | null | undefined) => {
    if (id !== null && id !== undefined) frames.delete(id);
  };
});
afterEach(() => {
  globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  jest.restoreAllMocks();
});
function flushFrames() {
  const callbacks = [...frames.values()];
  frames.clear();
  act(() => callbacks.forEach((callback) => callback(0)));
}

it('ends an active drag without a final value when the bar becomes disabled', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  const view = render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  const slider = getSlider();
  pointer(slider, 'pointerdown', 80);
  view.rerender(
    <LoanLtvBar
      bar={bar}
      tone="success"
      disabled
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  flushFrames();
  pointer(slider, 'pointerup', 130);
  expect(onChange).not.toHaveBeenCalled();
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});

it('releases the parent drag state without submitting when the bar unmounts', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  const view = render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  pointer(getSlider(), 'pointerdown', 80);
  view.unmount();
  flushFrames();
  expect(onChange).not.toHaveBeenCalled();
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});

it('ends an active drag only once when effects reconnect in Strict Mode', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  const view = render(
    <StrictMode>
      <LoanLtvBar
        bar={bar}
        tone="success"
        onChange={onChange}
        onSlideEnd={onSlideEnd}
      />
    </StrictMode>,
  );
  pointer(getSlider(), 'pointerdown', 80);
  view.unmount();
  flushFrames();
  expect(onChange).not.toHaveBeenCalled();
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});

it('still emits the final value once on a normal drag', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  const slider = getSlider();
  pointer(slider, 'pointerdown', 80);
  pointer(slider, 'pointermove', 130);
  flushFrames();
  pointer(slider, 'pointerup', 130);
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(onChange.mock.calls[0][1]).toBe(false);
  expect(onChange.mock.calls[1][1]).toBe(true);
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});

it('ignores movement and release from a different pointer', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  const slider = getSlider();
  pointer(slider, 'pointerdown', 80, 1);
  pointer(slider, 'pointermove', 130, 2);
  pointer(slider, 'pointerup', 130, 2);
  expect(onSlideEnd).not.toHaveBeenCalled();
  flushFrames();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][1]).toBe(false);
  pointer(slider, 'pointerup', 80, 1);
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(onChange.mock.calls[1][1]).toBe(true);
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});

it('releases pointer capture once when a drag is disabled', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  const view = render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  const slider = getSlider();
  const release = jest.fn();
  Object.defineProperties(slider, {
    setPointerCapture: { value: jest.fn(), configurable: true },
    hasPointerCapture: { value: () => true, configurable: true },
    releasePointerCapture: { value: release, configurable: true },
  });
  pointer(slider, 'pointerdown', 80, 7);
  view.rerender(
    <LoanLtvBar
      bar={bar}
      tone="success"
      disabled
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  pointer(slider, 'lostpointercapture', 80, 7);
  pointer(slider, 'pointercancel', 80, 7);
  expect(release).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledWith(7);
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
});

it('keeps a previously emitted preview without submitting it when disabled', () => {
  const onChange = jest.fn();
  const onSlideEnd = jest.fn();
  const view = render(
    <LoanLtvBar
      bar={bar}
      tone="success"
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  const slider = getSlider();
  pointer(slider, 'pointerdown', 80);
  flushFrames();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][1]).toBe(false);
  view.rerender(
    <LoanLtvBar
      bar={bar}
      tone="success"
      disabled
      onChange={onChange}
      onSlideEnd={onSlideEnd}
    />,
  );
  pointer(slider, 'pointerup', 80);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onSlideEnd).toHaveBeenCalledTimes(1);
});
