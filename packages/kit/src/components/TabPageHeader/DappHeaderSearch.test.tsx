/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { DappHeaderSearch } from './DappHeaderSearch';

let mockIsFocused = true;
let mockGtLg = true;
let mockIsMac = true;
let mockIsDesktop = false;

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockIsFocused,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    get isDesktop() {
      return mockIsDesktop;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/shortcuts/shortcutsKeys.enum', () => ({
  get isMacStyleKeyboard() {
    return mockIsMac;
  },
  shortcutsKeys: {},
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
  SearchBar: ({ addOns }: { addOns?: { label?: ReactNode }[] }) => (
    <div>
      {addOns?.map(({ label }, index) => (
        <div key={index}>{label}</div>
      ))}
    </div>
  ),
  ShortcutKeys: () => <span data-testid="shortcut-keys" />,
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

const macShortcut = { key: 'k', code: 'KeyK', metaKey: true };
const ctrlShortcut = { key: 'k', code: 'KeyK', ctrlKey: true };

afterEach(() => {
  mockIsFocused = true;
  mockGtLg = true;
  mockIsMac = true;
  mockIsDesktop = false;
  document.body.innerHTML = '';
});

test('opens the search on ⌘K on macOS and keeps the browser default away', () => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  const event = pressKey(document.body, macShortcut);

  expect(onPress).toHaveBeenCalledTimes(1);
  expect(event.defaultPrevented).toBe(true);
});

test('opens the search on Ctrl+K on Windows and Linux', () => {
  mockIsMac = false;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  const event = pressKey(document.body, ctrlShortcut);

  expect(onPress).toHaveBeenCalledTimes(1);
  // Chrome and Firefox would otherwise focus the address bar search.
  expect(event.defaultPrevented).toBe(true);
});

test.each([
  ['Ctrl+K on macOS', true, ctrlShortcut],
  ['⌘K off macOS', false, macShortcut],
])('ignores %s', (_, isMac, init) => {
  mockIsMac = isMac;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  const event = pressKey(document.body, init);

  expect(onPress).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test.each([
  { key: 'K', code: 'KeyK', metaKey: true },
  // The K key on a Cyrillic layout.
  { key: 'л', code: 'KeyK', metaKey: true },
])('matches the K key: %p', (init) => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, init);

  expect(onPress).toHaveBeenCalledTimes(1);
});

test.each([
  { ...macShortcut, shiftKey: true },
  { ...macShortcut, altKey: true },
  { ...macShortcut, ctrlKey: true },
  { ...macShortcut, repeat: true },
  { ...macShortcut, isComposing: true },
  { key: 'k', code: 'KeyK' },
  // Dvorak puts T on the K position: ⌘T stays the browser's new tab.
  { key: 't', code: 'KeyK', metaKey: true },
])('ignores %p', (init) => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, init);

  expect(onPress).not.toHaveBeenCalled();
});

test('works from a text field, like the desktop shortcut', () => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);
  const input = document.createElement('input');
  document.body.append(input);

  pressKey(input, macShortcut);

  expect(onPress).toHaveBeenCalledTimes(1);
});

test('works from an input that stops keydown propagation', () => {
  // React Native Web's TextInput does this for every key.
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);
  const input = document.createElement('input');
  input.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(input);

  const event = pressKey(input, macShortcut);

  expect(onPress).toHaveBeenCalledTimes(1);
  expect(event.defaultPrevented).toBe(true);
});

test('leaves an IME `Process` key to the input method', () => {
  mockIsMac = false;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: 'Process',
    code: 'KeyK',
    ctrlKey: true,
  });
  Object.defineProperty(event, 'keyCode', { value: 229 });
  document.body.dispatchEvent(event);

  expect(onPress).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test.each([
  ['a dialog', 'role', 'dialog'],
  // An anchored popover's entry carries no dialog role.
  ['an app overlay', 'data-onekey-overlay-entry', 'popover-1'],
])('leaves the shortcut alone inside %s', (_, attribute, value) => {
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);
  const overlay = document.createElement('div');
  overlay.setAttribute(attribute, value);
  const input = document.createElement('input');
  overlay.append(input);
  document.body.append(overlay);

  const event = pressKey(input, macShortcut);

  expect(onPress).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

test('stays quiet while its tab is hidden or covered by a modal', () => {
  mockIsFocused = false;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, macShortcut);

  expect(onPress).not.toHaveBeenCalled();
});

test('leaves the shortcut to the app menu on desktop', () => {
  mockIsDesktop = true;
  const onPress = jest.fn();
  render(<DappHeaderSearch onPress={onPress} />);

  pressKey(document.body, macShortcut);

  expect(onPress).not.toHaveBeenCalled();
});

test('stops listening once unmounted', () => {
  const onPress = jest.fn();
  const { unmount } = render(<DappHeaderSearch onPress={onPress} />);
  unmount();

  pressKey(document.body, macShortcut);

  expect(onPress).not.toHaveBeenCalled();
});

test('shows the key caps in the field and opens the search on press', () => {
  const onPress = jest.fn();
  const { getByTestId } = render(<DappHeaderSearch onPress={onPress} />);

  expect(getByTestId('shortcut-keys')).toBeTruthy();
  fireEvent.click(getByTestId('header-right-search'));

  expect(onPress).toHaveBeenCalledTimes(1);
});

test('drops the key caps with the icon button but keeps the shortcut', () => {
  mockGtLg = false;
  const onPress = jest.fn();
  const { getByTestId, queryByTestId } = render(
    <DappHeaderSearch onPress={onPress} />,
  );

  expect(getByTestId('search-icon')).toBeTruthy();
  expect(queryByTestId('shortcut-keys')).toBeNull();
  pressKey(document.body, macShortcut);

  expect(onPress).toHaveBeenCalledTimes(1);
});
