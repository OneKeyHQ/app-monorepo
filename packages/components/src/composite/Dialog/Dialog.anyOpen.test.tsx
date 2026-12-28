/** @jest-environment jsdom */
// Desktop shortcuts rest while `isAnyDialogOpen()`. The dialog, the overlay
// view and its store are the real ones here: a dialog that nobody can see any
// more must not count, or the shortcuts would stay dead.

import type { ReactNode } from 'react';

import { Dialog, DialogContainer } from '.';

import {
  OverlayPageHost,
  overlayStore,
} from '@onekeyfe/react-native-native-overlay';
import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  ImperativeOverlayMountHost,
  registerImperativeOverlayPage,
} from '../../shared/imperativeOverlayMount';

import { isAnyDialogOpen } from './dialogInstances';

import type { IDialogShowProps } from './type';

jest.mock('react-native', () =>
  jest.requireActual<typeof import('react-native')>('react-native-web'),
);
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: { children?: ReactNode }) => children },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => ({}));
jest.mock('expo-clipboard', () => ({}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/native', () => ({
  NavigationRouteContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext(undefined),
}));
jest.mock('@tamagui/focus-scope', () => ({
  FocusScope: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  createLazyModuleComponent: () => () => null,
}));
jest.mock('../../primitives', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: ({ onPress, testID }: { onPress: () => void; testID: string }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        button
      </button>
    ),
    SizableText: Box,
    Stack: Box,
    ThemeableStack: Box,
    XStack: Box,
  };
});
jest.mock('../../actions/Toast', () => ({}));
jest.mock('../../content/Keyboard', () => ({
  Keyboard: { dismissWithDelay: () => undefined },
}));
jest.mock('../../content/SheetGrabber', () => ({}));
jest.mock('../../hocs/Portal', () => ({
  EPortalContainerConstantName: {
    FULL_WINDOW_OVERLAY_PORTAL: 'app',
    APP_STATE_LOCK_CONTAINER_OVERLAY: 'lock',
    PASSWORD_VERIFY_CONTAINER_PORTAL: 'password',
  },
}));
jest.mock('../../hocs', () => jest.requireMock<object>('../../hocs/Portal'));
jest.mock('../../hooks', () => ({
  useKeyboardEventWithoutNavigation: () => undefined,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('../../hooks/useLayout', () => ({
  useSafeAreaFrame: () => ({ width: 1200, height: 800 }),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('../../hooks/useKeyboardAnimation', () => ({
  useKeyboardAnimation: () => ({ height: { value: 0 } }),
}));
jest.mock('../../hooks/useOverlayWidthClass', () => ({
  useOverlayWidthClass: () => 'expanded',
}));
jest.mock('../../hooks/useStyle', () => ({
  useTheme: () => ({ bgBackdrop: { val: '#0004' }, bg: { val: '#fff' } }),
}));
jest.mock('../../layouts/Page/PageContext', () => ({}));
jest.mock('../../layouts/Page/iPadModalPageContext', () => ({
  useIPadModalPageWidth: () => undefined,
}));
jest.mock('../../layouts/ScrollView', () => ({}));
jest.mock('./BoundedDialogScrollLayout', () => ({}));
jest.mock('./DialogScrollView', () => ({}));
jest.mock('./Content', () => ({
  Content: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('./Header', () => ({
  DialogHeader: ({ onClose }: { onClose: () => void }) => (
    <button type="button" data-testid="x" onClick={onClose}>
      x
    </button>
  ),
  DialogHeaderContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext({}),
}));

// Every exit animation of these tests goes on for ever.
beforeAll(() => {
  Element.prototype.animate = () =>
    ({
      finished: new Promise(() => undefined),
      cancel: () => undefined,
    }) as unknown as Animation;
});

const doNothing = async () => undefined;
const click = (testID: string) =>
  act(async () => void fireEvent.click(screen.getByTestId(testID)));

const renderApp = (children?: ReactNode) =>
  render(
    <>
      <ImperativeOverlayMountHost target="global" />
      <ImperativeOverlayMountHost target="lock" />
      {children}
    </>,
  );

async function show(props: IDialogShowProps = {}) {
  let dialog: ReturnType<typeof Dialog.show> | undefined;
  await act(async () => {
    dialog = Dialog.show({ title: 'Title', testID: 'dialog', ...props });
  });
  return dialog;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => jest.runAllTimers());
  jest.useRealTimers();
});

it.each([
  ['X', () => click('x')],
  ['Cancel', () => click('dialog-cancel-btn')],
  ['Confirm', () => click('dialog-confirm-btn')],
  [
    'a click beside it',
    () =>
      act(
        async () =>
          void fireEvent.click(
            screen.getByTestId('dialog').firstElementChild as Element,
          ),
      ),
  ],
])('ends with %s, before the dialog has faded out', async (_name, close) => {
  renderApp();
  expect(isAnyDialogOpen()).toBe(false);
  await show();
  expect(isAnyDialogOpen()).toBe(true);
  await close();
  expect(screen.queryByTestId('dialog')).toBeTruthy();
  expect(isAnyDialogOpen()).toBe(false);
});

it('ends when the code closes the dialog, and when an error takes the app down', async () => {
  const app = renderApp();
  const dialog = await show();
  await act(async () => void dialog?.close());
  expect(isAnyDialogOpen()).toBe(false);

  await show();
  expect(isAnyDialogOpen()).toBe(true);
  app.unmount();
  expect(isAnyDialogOpen()).toBe(false);
});

it('goes on while Confirm keeps the dialog open', async () => {
  renderApp();
  await show({ onConfirm: ({ preventClose }) => preventClose() });
  await click('dialog-confirm-btn');
  expect(isAnyDialogOpen()).toBe(true);
  await click('x');
  expect(isAnyDialogOpen()).toBe(false);
});

it.each(['password', 'lock'])(
  'sees a dialog of the %s layer',
  async (layer) => {
    renderApp();
    await show({ portalContainer: layer as never });
    expect(isAnyDialogOpen()).toBe(true);
    await click('dialog-cancel-btn');
    expect(isAnyDialogOpen()).toBe(false);
  },
);

it('sees a dialog written as JSX, for as long as it is open', async () => {
  const dialog = (open: boolean) => (
    <DialogContainer open={open} onClose={doNothing} title="JSX" />
  );
  const view = render(dialog(false));
  expect(isAnyDialogOpen()).toBe(false);
  view.rerender(dialog(true));
  expect(isAnyDialogOpen()).toBe(true);
  view.rerender(dialog(false));
  expect(isAnyDialogOpen()).toBe(false);
  view.rerender(dialog(true));
  expect(isAnyDialogOpen()).toBe(true);
  await act(async () => view.unmount());
  expect(isAnyDialogOpen()).toBe(false);
});

it('goes on until the last of two dialogs is closed', async () => {
  renderApp();
  const first = await show();
  await show({ testID: 'second' });
  await act(async () => void first?.close());
  expect(isAnyDialogOpen()).toBe(true);
  await act(async () => {
    screen.getAllByTestId('x').at(-1)?.click();
  });
  expect(isAnyDialogOpen()).toBe(false);
});

it('leaves out the dialog of a page that is covered or was left', async () => {
  render(
    <>
      <OverlayPageHost hostKey="main" />
      <ImperativeOverlayMountHost target="page" />
    </>,
  );
  const page = { hostKey: 'main', ownerKey: 'home' };
  act(() => void registerImperativeOverlayPage(page, (node) => node));
  await show({ overlayPage: page });
  expect(isAnyDialogOpen()).toBe(true);
  act(() => overlayStore.setPageVisible('home', false));
  expect(isAnyDialogOpen()).toBe(false);
  act(() => overlayStore.setPageVisible('home', true));
  expect(isAnyDialogOpen()).toBe(true);
  act(() => overlayStore.removePage('home'));
  expect(isAnyDialogOpen()).toBe(false);
});

it('leaves out a dialog in the separate chart window', async () => {
  renderApp();
  const hostDocument = document.implementation.createHTMLDocument();
  const dialog = await show({ hostDocument });
  expect(hostDocument.querySelector('[data-testid="dialog"]')).toBeTruthy();
  expect(isAnyDialogOpen()).toBe(false);
  await act(async () => void dialog?.close());
});
