/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import type { IElement } from '@onekeyhq/components';

import { useDappHeaderSearchFit } from './useDappHeaderSearchFit';

let observerCallback: (() => void) | undefined;
const layout = {
  headerWidth: 1000,
  navigationRight: 400,
  // Where the actions group starts while the field (256 px) shows.
  actionsLeftWithField: 600,
};
const ICON_WIDTH = 38;
const FIELD_WIDTH = 256;

function rect(left: number, width: number) {
  return { left, right: left + width, width } as DOMRect;
}

function Header() {
  const { entryRef, showField } = useDappHeaderSearchFit({
    enabled: true,
    fieldWidth: FIELD_WIDTH,
  });
  const entryWidth = showField ? FIELD_WIDTH : ICON_WIDTH;
  // Read at measure time, so a test can move things between renders.
  const actionsLeft = () =>
    layout.actionsLeftWithField + (showField ? 0 : FIELD_WIDTH - ICON_WIDTH);
  return (
    <div
      data-testid="row"
      ref={(element) => {
        if (element) {
          Object.defineProperty(element, 'offsetWidth', {
            configurable: true,
            get: () => layout.headerWidth,
          });
        }
      }}
    >
      <div
        data-testid="Header-Navigation"
        ref={(element) => {
          if (element) {
            element.getBoundingClientRect = () =>
              rect(0, layout.navigationRight);
          }
        }}
      />
      <div
        ref={(element) => {
          if (element) {
            element.getBoundingClientRect = () => rect(actionsLeft(), 300);
          }
        }}
      >
        <div
          data-testid={showField ? 'field' : 'icon'}
          ref={(element) => {
            if (element) {
              element.getBoundingClientRect = () =>
                rect(actionsLeft(), entryWidth);
            }
            entryRef.current = element as IElement | null;
          }}
        />
      </div>
    </div>
  );
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      observerCallback = callback;
    }

    observe() {}

    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  layout.headerWidth = 1000;
  layout.navigationRight = 400;
  layout.actionsLeftWithField = 600;
});

test('falls back to the icon when the navigation leaves too little room', () => {
  const { getByTestId, queryByTestId } = render(<Header />);
  expect(getByTestId('field')).toBeTruthy();

  // A wider account pushes the actions left, 10 px from the navigation.
  layout.actionsLeftWithField = 410;
  act(() => observerCallback?.());
  expect(getByTestId('icon')).toBeTruthy();

  // Back to 30 px: above the minimum gap but inside the hysteresis band.
  layout.actionsLeftWithField = 430;
  act(() => observerCallback?.());
  expect(queryByTestId('field')).toBeNull();

  layout.actionsLeftWithField = 432;
  act(() => observerCallback?.());
  expect(getByTestId('field')).toBeTruthy();
});

test('keeps its state while the tab header is hidden', () => {
  const { getByTestId } = render(<Header />);
  layout.headerWidth = 0;
  layout.actionsLeftWithField = 0;
  layout.navigationRight = 0;
  act(() => observerCallback?.());

  expect(getByTestId('field')).toBeTruthy();
});
