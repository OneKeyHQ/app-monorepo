/** @jest-environment jsdom */
import { createRef } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

// eslint-disable-next-line import-js/order
import { DesktopAccountPicker, DesktopAccountPickerTrigger } from '.';

const mockRead = jest.fn();
const mockList = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>(
    '../../../../components/src/desktop/ui/popover',
  ),
  CommandDialog: ({ open, children }: { open: boolean; children: unknown }) =>
    open ? children : null,
  TipGroup: ({ children }: { children: unknown }) => children,
}));
jest.mock('./List', () => ({
  List: (props: unknown) => {
    mockList(props);
    return <div data-testid="list" />;
  },
}));
jest.mock('./Menus', () => ({ useMenus: () => ({ source: null }) }));
jest.mock('./referral', () => ({ AskReferrals: () => null }));
jest.mock('./useAccounts', () => ({
  useAccounts: (params: unknown) => {
    mockRead(params);
  },
}));
jest.mock('./useReorder', () => ({ isDragging: () => false }));
jest.mock('./words', () => ({ useWords: () => ({ accounts: 'Accounts' }) }));

const isOpen = () => Boolean(screen.queryByTestId('list'));
const settle = () => act(() => jest.advanceTimersByTimeAsync(400));
const press = async (element: Element) => {
  fireEvent.click(element);
  await settle();
};

describe('DesktopAccountPicker', () => {
  beforeAll(() => {
    // The test setup leaves these out on the window.
    const { addEventListener, removeEventListener } =
      Object.getOwnPropertyDescriptors(EventTarget.prototype);
    Object.defineProperties(globalThis, {
      addEventListener,
      removeEventListener,
    });
    Element.prototype.getAnimations = () => [];
    globalThis.ResizeObserver = class {
      observe = jest.fn();

      unobserve = jest.fn();

      disconnect = jest.fn();
    } as unknown as typeof globalThis.ResizeObserver;
  });
  beforeEach(() => {
    jest.useFakeTimers();
    mockRead.mockReset();
    mockList.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('opens and closes by its trigger, and by Esc', async () => {
    const onOpenChange = jest.fn();
    render(
      <DesktopAccountPicker num={0} editable onOpenChange={onOpenChange}>
        <DesktopAccountPickerTrigger>Account #1</DesktopAccountPickerTrigger>
      </DesktopAccountPicker>,
    );
    const trigger = screen.getByText('Account #1');
    expect(isOpen()).toBe(false);
    await press(trigger);
    expect(isOpen()).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({ params: { num: 0, editable: true } }),
    );
    await press(trigger);
    expect(isOpen()).toBe(false);
    await press(trigger);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await settle();
    expect(isOpen()).toBe(false);
    expect(onOpenChange.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it('reads the accounts as the pointer gets to its trigger', () => {
    const onPointerEnter = jest.fn();
    render(
      <DesktopAccountPicker num={1}>
        <DesktopAccountPickerTrigger onPointerEnter={onPointerEnter}>
          Account #1
        </DesktopAccountPickerTrigger>
      </DesktopAccountPicker>,
    );
    expect(mockRead).not.toHaveBeenCalled();
    fireEvent.pointerEnter(screen.getByText('Account #1'));
    expect(mockRead).toHaveBeenCalledWith({ num: 1 });
    expect(onPointerEnter).toHaveBeenCalledTimes(1);
  });

  it('keeps what its trigger is made of, with its ref and its own props', async () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = jest.fn();
    render(
      <DesktopAccountPicker num={0}>
        <DesktopAccountPickerTrigger
          ref={ref}
          data-testid="who"
          onClick={onClick}
          render={
            <button type="button" className="row" aria-label="Account #1" />
          }
        />
      </DesktopAccountPicker>,
    );
    const trigger = screen.getByTestId('who');
    expect(ref.current).toBe(trigger);
    expect(trigger.className).toBe('row');
    await press(trigger);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(true);
  });

  it('is as open as it is told to be', async () => {
    const onOpenChange = jest.fn();
    const at = (open: boolean) => (
      <DesktopAccountPicker num={0} open={open} onOpenChange={onOpenChange} />
    );
    const { rerender } = render(at(true));
    expect(isOpen()).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await settle();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(isOpen()).toBe(true);
    rerender(at(false));
    expect(isOpen()).toBe(false);
  });
});
