/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { DappHeaderSearch } from './DappHeaderSearch';

let mockIsFocused = true;
let mockGtLg = true;

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components', () => ({
  HeaderIconButton: ({ onPress }: { onPress: () => void }) => (
    <button
      type="button"
      aria-label="search"
      data-testid="search-icon"
      onClick={onPress}
    />
  ),
  SearchBar: () => null,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  XStack: ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
  useMedia: () => ({ gtLg: mockGtLg }),
}));

function pressKey(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  mockIsFocused = true;
  mockGtLg = true;
  document.body.innerHTML = '';
});

test('opens the search on `/` and keeps the key out of the next field', () => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  const event = pressKey(document.body, { key: '/' });

  expect(onPress).toHaveBeenCalledTimes(1);
  expect(event.defaultPrevented).toBe(true);
});

test('also listens while the header shows the icon button', () => {
  mockGtLg = false;
  const onPress = jest.fn();
  const { getByTestId } = render(<DappHeaderSearch onPress={onPress} />);

  expect(getByTestId('search-icon')).toBeTruthy();
  pressKey(document.body, { key: '/' });

  expect(onPress).toHaveBeenCalledTimes(1);
});

test.each([
  ['an input', () => document.createElement('input')],
  ['a textarea', () => document.createElement('textarea')],
  [
    'an editable element',
    () => {
      const element = document.createElement('div');
      element.contentEditable = 'true';
      // jsdom does not derive isContentEditable from the attribute.
      Object.defineProperty(element, 'isContentEditable', { value: true });
      return element;
    },
  ],
  [
    'a dialog',
    () => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      const button = document.createElement('button');
      dialog.append(button);
      return dialog;
    },
  ],
])('leaves `/` alone in %s', (_, createTarget) => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);
  const element = createTarget();
  document.body.append(element);

  const event = pressKey(element.firstElementChild ?? element, { key: '/' });

  expect(onPress).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test.each([
  { key: '/', metaKey: true },
  { key: '/', ctrlKey: true },
  { key: '/', altKey: true },
  { key: '/', repeat: true },
  { key: '/', isComposing: true },
  { key: '?' },
])('ignores %p', (init) => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, init);

  expect(onPress).not.toHaveBeenCalled();
});

test('stays quiet while its tab is hidden or covered by a modal', () => {
  mockIsFocused = false;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, { key: '/' });

  expect(onPress).not.toHaveBeenCalled();
});

test('stops listening once unmounted', () => {
  const onPress = jest.fn();
  const { unmount } = render(<DappHeaderSearch onPress={onPress} />);
  unmount();

  pressKey(document.body, { key: '/' });

  expect(onPress).not.toHaveBeenCalled();
});

test('opens the search when the field is pressed', () => {
  const onPress = jest.fn();
  const { getByTestId } = render(<DappHeaderSearch onPress={onPress} />);

  fireEvent.click(getByTestId('header-right-search'));

  expect(onPress).toHaveBeenCalledTimes(1);
});
