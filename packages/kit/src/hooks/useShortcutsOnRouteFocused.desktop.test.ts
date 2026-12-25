/** @jest-environment jsdom */

import { createElement } from 'react';

import { NavigationRouteContext } from '@react-navigation/core';
import { renderHook } from '@testing-library/react';

import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { useShortcutsOnRouteFocused } from './useShortcutsOnRouteFocused.desktop';

type IUseShortcutsArgs = [
  eventName: EShortcutEvents,
  callback: (event: EShortcutEvents) => void,
  routeKey?: string,
];
const mockUseShortcuts = jest.fn<void, IUseShortcutsArgs>();
jest.mock('@onekeyhq/components', () => ({
  useShortcuts: (...args: IUseShortcutsArgs) => mockUseShortcuts(...args),
}));

it('answers for the page it is on, without the event', () => {
  const onShortcuts = jest.fn();
  renderHook(
    () =>
      useShortcutsOnRouteFocused(EShortcutEvents.AccountSelector, onShortcuts),
    {
      wrapper: ({ children }) =>
        createElement(
          NavigationRouteContext.Provider,
          { value: { key: 'home-1', name: 'Home' } },
          children,
        ),
    },
  );
  expect(mockUseShortcuts).toHaveBeenCalledWith(
    EShortcutEvents.AccountSelector,
    expect.any(Function),
    'home-1',
  );
  // Some of the functions passed in take options of their own.
  mockUseShortcuts.mock.calls[0][1](EShortcutEvents.AccountSelector);
  expect(onShortcuts).toHaveBeenCalledWith();
});
