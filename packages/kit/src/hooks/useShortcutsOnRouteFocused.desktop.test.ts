/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { SUPPORT_PANEL_ID } from '../views/Intercom/client/supportPanel';

import { useShortcutsOnRouteFocused } from './useShortcutsOnRouteFocused.desktop';

let mockFocused = true;
let mockPress: () => void;

jest.mock('@onekeyhq/components', () => ({
  useShortcuts: (_: EShortcutEvents, callback: () => void) => {
    mockPress = callback;
  },
}));
jest.mock('./useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
}));

it('serves the page in front, unless the user is in the support panel beside it', () => {
  document.body.innerHTML = `<input /><div id="${SUPPORT_PANEL_ID}"><textarea></textarea></div>`;
  const onShortcuts = jest.fn();
  const { rerender } = renderHook(() =>
    useShortcutsOnRouteFocused(EShortcutEvents.CopyAddressOrUrl, onShortcuts),
  );
  document.querySelector('textarea')?.focus();
  mockPress();
  expect(onShortcuts).not.toHaveBeenCalled();
  document.querySelector('input')?.focus();
  mockPress();
  expect(onShortcuts).toHaveBeenCalledTimes(1);

  mockFocused = false;
  rerender();
  mockPress();
  expect(onShortcuts).toHaveBeenCalledTimes(1);
});
