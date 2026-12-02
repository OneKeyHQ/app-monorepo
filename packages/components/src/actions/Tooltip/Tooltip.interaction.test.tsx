/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */
import type { ReactNode } from 'react';
import { useState } from 'react';

import { Tooltip } from '.';

import {
  autoUpdate,
  computePosition,
  offset as offsetMiddleware,
} from '@floating-ui/dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

let mockOverlayRequestDismiss: (() => void) | undefined;

jest.mock('../../primitives', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = React.forwardRef<
    HTMLDivElement,
    { children?: ReactNode; asChild?: boolean }
  >(function Box({ children, asChild }, ref) {
    if (
      asChild &&
      React.isValidElement<{ ref?: React.Ref<HTMLDivElement> }>(children)
    ) {
      return React.cloneElement(children, { ref });
    }
    return (
      <div ref={ref} data-testid="trigger">
        {children}
      </div>
    );
  });
  return { Stack: Box, YStack: Box };
});
jest.mock('./TooltipText', () => ({
  TooltipText: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@floating-ui/dom', () => ({
  autoUpdate: jest.fn((...[, , update]: Parameters<typeof autoUpdate>) => {
    update();
    return jest.fn();
  }),
  computePosition: jest.fn(async () => ({ x: 10, y: 20, placement: 'top' })),
  flip: () => ({}),
  offset: jest.fn(() => ({})),
  shift: () => ({}),
  size: () => ({}),
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OVERLAY_LEVEL_ORDER: { modal: 0 },
  getAnchoredTransformOrigin: () => 'center bottom',
  useNestedOverlayLevel: () => 'modal',
  OverlayView: ({
    visible,
    children,
    dismissOnBackPress,
    onRequestDismiss,
  }: {
    visible: boolean;
    children?: ReactNode;
    dismissOnBackPress?: boolean;
    onRequestDismiss?: () => void;
  }) => {
    mockOverlayRequestDismiss = onRequestDismiss;
    return visible ? (
      <div
        data-testid="tooltip"
        data-dismiss-on-back={
          dismissOnBackPress === undefined
            ? undefined
            : String(dismissOnBackPress)
        }
      >
        {children}
      </div>
    ) : null;
  },
}));

function pointer(node: HTMLElement, type: string, pointerType = 'mouse') {
  fireEvent(
    node,
    Object.assign(new Event(type, { bubbles: true }), { pointerType }),
  );
}

const triggerA = <button key="a">A</button>;
const triggerB = (
  <a key="b" href="#b">
    B
  </a>
);

it('passes the optional back-dismiss behavior to the overlay', () => {
  const view = render(
    <Tooltip open renderTrigger={triggerA} renderContent="Hint" />,
  );
  expect(
    screen.getByTestId('tooltip').getAttribute('data-dismiss-on-back'),
  ).toBeNull();
  view.rerender(
    <Tooltip
      open
      dismissOnBackPress
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  expect(
    screen.getByTestId('tooltip').getAttribute('data-dismiss-on-back'),
  ).toBe('true');
});

it('requests closure without overriding a controlled open tooltip', () => {
  const onOpenChange = jest.fn();
  const view = render(
    <Tooltip
      open
      dismissOnBackPress
      onOpenChange={onOpenChange}
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  act(() => mockOverlayRequestDismiss?.());
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(screen.getByTestId('tooltip')).toBeTruthy();
  view.rerender(
    <Tooltip
      open={false}
      dismissOnBackPress
      onOpenChange={onOpenChange}
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  expect(screen.queryByTestId('tooltip')).toBeNull();
});

it('notifies explicit dismissals without treating trigger events as dismissals', () => {
  const onDismiss = jest.fn();
  const onOpenChange = jest.fn();
  render(
    <Tooltip
      open
      onDismiss={onDismiss}
      onOpenChange={onOpenChange}
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  pointer(screen.getAllByTestId('trigger')[0], 'pointerleave');
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  expect(onDismiss).not.toHaveBeenCalled();
  pointer(document.body, 'pointerdown');
  expect(onDismiss).toHaveBeenCalledTimes(1);
  act(() => mockOverlayRequestDismiss?.());
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

it('rebinds hover, touch and focus when asChild replaces button A with anchor B', () => {
  const onOpenChange = jest.fn();
  const view = render(
    <Tooltip
      triggerAsChild
      open={false}
      onOpenChange={onOpenChange}
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  const oldTrigger = screen.getByRole('button');
  pointer(oldTrigger, 'pointerenter');
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  view.rerender(
    <Tooltip
      triggerAsChild
      open={false}
      onOpenChange={onOpenChange}
      renderTrigger={triggerB}
      renderContent="Hint"
    />,
  );
  onOpenChange.mockClear();
  pointer(oldTrigger, 'pointerenter');
  pointer(oldTrigger, 'pointerdown', 'touch');
  fireEvent.focusOut(oldTrigger);
  expect(onOpenChange).not.toHaveBeenCalled();
  const trigger = screen.getByRole('link');
  pointer(trigger, 'pointerenter');
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  pointer(trigger, 'pointerleave');
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  pointer(trigger, 'pointerdown', 'touch');
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  jest.spyOn(trigger, 'matches').mockReturnValue(true);
  fireEvent.focusIn(trigger);
  expect(onOpenChange).toHaveBeenLastCalledWith(true);
  fireEvent.focusOut(trigger);
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
});

it('reanchors the actual positioning hook to B while open and cleans up A', async () => {
  jest.mocked(autoUpdate).mockClear();
  jest.mocked(computePosition).mockClear();
  const view = render(
    <Tooltip
      triggerAsChild
      open
      renderTrigger={triggerA}
      renderContent="Hint"
    />,
  );
  const a = screen.getByRole('button');
  expect(autoUpdate).toHaveBeenLastCalledWith(
    a,
    expect.any(HTMLDivElement),
    expect.any(Function),
    { animationFrame: false },
  );
  const releaseA = jest.mocked(autoUpdate).mock.results.at(-1)
    ?.value as jest.Mock;
  view.rerender(
    <Tooltip
      triggerAsChild
      open
      renderTrigger={triggerB}
      renderContent="Hint"
    />,
  );
  const b = screen.getByRole('link');
  expect(releaseA).toHaveBeenCalledTimes(1);
  expect(autoUpdate).toHaveBeenLastCalledWith(
    b,
    expect.any(HTMLDivElement),
    expect.any(Function),
    { animationFrame: false },
  );
  expect(computePosition).toHaveBeenLastCalledWith(
    b,
    expect.any(HTMLDivElement),
    expect.any(Object),
  );
  const releaseB = jest.mocked(autoUpdate).mock.results.at(-1)
    ?.value as jest.Mock;
  pointer(b, 'pointerdown', 'touch');
  await act(async () => {});
  view.unmount();
  expect(releaseB).toHaveBeenCalledTimes(1);
});

it('uses the default and supplied offsets, including zero and updates while open', () => {
  const getLastOffset = () => jest.mocked(offsetMiddleware).mock.lastCall?.[0];
  jest.mocked(offsetMiddleware).mockClear();
  const view = render(
    <Tooltip open renderTrigger="Trigger" renderContent="Hint" />,
  );
  expect(getLastOffset()).toBe(6);
  view.rerender(
    <Tooltip open offset={12} renderTrigger="Trigger" renderContent="Hint" />,
  );
  expect(getLastOffset()).toBe(12);
  view.rerender(
    <Tooltip open offset={0} renderTrigger="Trigger" renderContent="Hint" />,
  );
  expect(getLastOffset()).toBe(0);
});
it('ignores hover and touch open requests while disabled', () => {
  const onOpenChange = jest.fn();
  const view = render(
    <Tooltip
      disabled
      onOpenChange={onOpenChange}
      renderTrigger="Trigger"
      renderContent="Hint"
    />,
  );
  fireEvent.pointerEnter(screen.getByTestId('trigger'));
  fireEvent.pointerDown(screen.getByTestId('trigger'), {
    pointerType: 'touch',
  });
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(screen.queryByTestId('tooltip')).toBeNull();
  view.rerender(
    <Tooltip disabled open renderTrigger="Trigger" renderContent="Hint" />,
  );
  expect(screen.queryByTestId('tooltip')).toBeNull();
});
it('routes controlled ref open and close commands to the parent', async () => {
  jest.useFakeTimers();
  // This ref is created once per test and is stable across component renders.
  // oxlint-disable-next-line react-perf/jsx-no-new-object-as-prop
  const ref = {
    current: { openTooltip: async () => {}, closeTooltip: async () => {} },
  };
  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <Tooltip
        ref={ref}
        open={open}
        onOpenChange={setOpen}
        renderTrigger="Trigger"
        renderContent="Hint"
      />
    );
  }
  render(<Example />);
  let opened: Promise<void> | undefined;
  act(() => {
    opened = ref.current?.openTooltip();
    jest.advanceTimersByTime(50);
  });
  await opened;
  expect(screen.getByTestId('tooltip')).toBeTruthy();
  let closed: Promise<void> | undefined;
  act(() => {
    closed = ref.current?.closeTooltip();
    jest.advanceTimersByTime(200);
  });
  await closed;
  expect(screen.queryByTestId('tooltip')).toBeNull();
  jest.useRealTimers();
});
