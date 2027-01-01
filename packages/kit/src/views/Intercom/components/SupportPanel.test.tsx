/** @jest-environment jsdom */

import { Fragment, StrictMode, useSyncExternalStore } from 'react';
import type { CSSProperties, PropsWithChildren, Ref } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import { DefaultTheme, ThemeProvider } from '@react-navigation/native';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import {
  EIntercomRoutes,
  type IIntercomSupportRoute,
} from '@onekeyhq/shared/src/routes/intercom';

import {
  openSupportContext,
  updateSupportContext,
} from '../client/supportContextStore';
import {
  closeSupportPanel,
  getSupportPanel,
  isSupportPanelFocused,
  openSupportPanel,
  removeSupportPanel,
  subscribeToSupportPanel,
} from '../client/supportPanel';

import { SupportPanel } from './SupportPanel';

import type { OverlayView } from '@onekeyfe/react-native-native-overlay';

type IOverlay = Parameters<typeof OverlayView>[0];
let mockOverlay: IOverlay;
let mockHasLayers = false;
let mockLocked = false;
const mockLockListeners = new Set<() => void>();
const mockPageView = jest.fn<void, [string]>();
const mockAppNavigation = {
  push: jest.fn(),
  pop: jest.fn(),
  popStack: jest.fn(),
  setParams: jest.fn(),
};

// The overlay renders with it. The stand-in of the test setup has no views.
jest.mock('react-native', () =>
  jest.requireActual<typeof import('react-native')>('react-native'),
);
jest.mock('@onekeyfe/react-native-native-overlay', () => {
  const { createPortal } =
    jest.requireActual<typeof import('react-dom')>('react-dom');
  const actual = jest.requireActual<
    typeof import('@onekeyfe/react-native-native-overlay')
  >('@onekeyfe/react-native-native-overlay');
  return {
    overlayStore: actual.overlayStore,
    OverlayView: ({ children, ...props }: IOverlay) => {
      mockOverlay = props;
      if (mockHasLayers)
        return <actual.OverlayView {...props}>{children}</actual.OverlayView>;
      return createPortal(
        <div data-testid="layer">{children}</div>,
        document.body,
      );
    },
  };
});
jest.mock('@onekeyhq/components', () => {
  const { createContext, useEffect } =
    jest.requireActual<typeof import('react')>('react');
  const { StackRouter, createNavigatorFactory, useNavigationBuilder } =
    jest.requireActual<typeof import('@react-navigation/native')>(
      '@react-navigation/native',
    );
  // The app's stack without its look: every page of the stack is there.
  function StackNavigator({
    children,
    screenLayout,
    screenOptions,
  }: Pick<
    Parameters<typeof useNavigationBuilder>[1],
    'children' | 'screenLayout'
  > & { screenOptions: { keyboardHandlingEnabled?: boolean } }) {
    const { state, descriptors, NavigationContent } = useNavigationBuilder(
      StackRouter,
      { children, screenLayout },
    );
    // It puts the keyboard away when a page comes, on the web by taking the
    // focus from the text field that has it, wherever that is.
    const { keyboardHandlingEnabled = true } = screenOptions;
    useEffect(() => {
      if (keyboardHandlingEnabled)
        (document.activeElement as HTMLElement | null)?.blur();
    }, [keyboardHandlingEnabled, state.index]);
    return (
      <NavigationContent>
        {state.routes.map(({ key }) => (
          <div key={key}>{descriptors[key].render()}</div>
        ))}
      </NavigationContent>
    );
  }
  return {
    EPageType: { modal: 'modal' },
    PageTypeContext: createContext({}),
    createStackNavigator: createNavigatorFactory(StackNavigator),
    useTheme: () => ({ bgApp: { val: '#ffffff' } }),
    YStack: ({
      children,
      id,
      testID,
      className,
      role,
      tabIndex,
      ref,
      'aria-label': label,
    }: PropsWithChildren<{
      id?: string;
      testID?: string;
      className?: string;
      role?: string;
      tabIndex?: number;
      ref?: Ref<HTMLDivElement>;
      style?: CSSProperties;
      'aria-label'?: string;
    }>) => (
      <div
        ref={ref}
        id={id}
        data-testid={testID}
        className={className}
        role={role}
        aria-label={label}
        tabIndex={tabIndex}
      >
        {children}
      </div>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: { global_support: 'Support' },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isWeb: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { page: { pageView: (name: string) => mockPageView(name) } },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => {
    const { useSyncExternalStore: useStore } =
      jest.requireActual<typeof import('react')>('react');
    return [
      useStore(
        (listener) => {
          mockLockListeners.add(listener);
          return () => mockLockListeners.delete(listener);
        },
        () => mockLocked,
      ),
    ];
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockAppNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  // The page of the app that is in front of the others.
  useRouteIsFocused: () => true,
}));
jest.mock('../router', () => {
  const { useRoute } = jest.requireActual<
    typeof import('@react-navigation/native')
  >('@react-navigation/native');
  const { useSupportIsFocused, useSupportNavigation } = jest.requireActual<
    typeof import('../hooks/useSupportNavigation')
  >('../hooks/useSupportNavigation');
  function MockPage() {
    const { name, params } = useRoute() as {
      name: string;
      params: IIntercomSupportRoute;
    };
    const navigation = useSupportNavigation();
    const id = `${name}${params.conversationId ?? params.composeId ?? ''}`;
    return (
      <section
        data-testid={id}
        data-visible={useSupportIsFocused()}
        data-request={params.requestId}
        data-compose={params.composeId}
      >
        <textarea data-testid={`text-${id}`} />
        <button
          type="button"
          data-testid={`open-${id}`}
          onClick={() =>
            navigation.push('IntercomConversation' as EIntercomRoutes, {
              userId: params.userId,
              conversationId: '7',
            })
          }
        >
          Open
        </button>
        <button
          type="button"
          data-testid={`created-${id}`}
          onClick={() => navigation.setParams({ conversationId: '12' })}
        >
          Created
        </button>
        <button
          type="button"
          data-testid={`back-${id}`}
          onClick={navigation.pop}
        >
          Back
        </button>
        <button
          type="button"
          data-testid={`close-${id}`}
          onClick={navigation.close}
        >
          Close
        </button>
      </section>
    );
  }
  return {
    IntercomRouter: [
      'IntercomHome',
      'IntercomMessages',
      'IntercomHelp',
      'IntercomConversation',
    ].map((name) => ({ name, component: MockPage })),
  };
});

const ownsKey: Parameters<typeof SupportPanel>[0]['ownsKey'] = {
  current: undefined,
};
function Panel() {
  const panel = useSyncExternalStore(subscribeToSupportPanel, getSupportPanel);
  return panel ? (
    <SupportPanel key={panel.id} panel={panel} ownsKey={ownsKey} />
  ) : null;
}
function App({ mode: Mode = StrictMode }: { mode?: typeof StrictMode }) {
  return (
    <Mode>
      <ThemeProvider value={DefaultTheme}>
        <input data-testid="page" />
        <Panel />
      </ThemeProvider>
    </Mode>
  );
}

const show = (conversationId?: string, requestId?: string) =>
  act(() => {
    openSupportPanel({
      screen: conversationId
        ? EIntercomRoutes.Conversation
        : EIntercomRoutes.Home,
      params: { userId: null, conversationId, requestId },
    });
  });
const lock = (locked: boolean) =>
  act(() => {
    mockLocked = locked;
    mockLockListeners.forEach((listener) => listener());
  });
const presented = () => act(() => mockOverlay.onPresented?.());
const exited = () => act(() => mockOverlay.onClose?.('programmatic'));
const frame = () => screen.getByTestId('support-panel');
const pages = () =>
  screen.getAllByRole('textbox', { hidden: true }).flatMap((field) => {
    const { testid = '' } = field.dataset;
    return testid.startsWith('text-') ? testid.slice('text-'.length) : [];
  });
const page = (id: string) => screen.getByTestId(id);
const field = (id: string) =>
  screen.getByTestId<HTMLTextAreaElement>(`text-${id}`);
const press = (id: string) => fireEvent.click(screen.getByTestId(id));
// The page in front is the only one that can be used.
const front = () => {
  const usable = pages().filter((id) => !page(id).closest('[inert]'));
  expect(usable).toHaveLength(1);
  expect(pages().filter((id) => page(id).dataset.visible === 'true')).toEqual(
    getSupportPanel()?.open && !mockLocked ? usable : [],
  );
  return usable[0];
};

let opener: HTMLElement;
const start = (mode?: typeof StrictMode) => {
  render(<App mode={mode} />);
  opener = screen.getByTestId('page');
  opener.focus();
};
beforeEach(() => {
  mockLocked = false;
  jest.clearAllMocks();
  start();
});
afterEach(() => {
  act(() => {
    closeSupportPanel();
    removeSupportPanel(getSupportPanel()?.id ?? 0);
  });
});

it('floats above the pages without blocking them', () => {
  show();
  expect(mockOverlay).toMatchObject({
    visible: true,
    level: 'secure',
    blocking: false,
    backdrop: false,
    dismissOnBackPress: false,
  });
  expect(frame().getAttribute('role')).toBe('dialog');
  expect(frame().getAttribute('aria-label')).toBe('Support');
  // The top of the desktop window drags it.
  expect(frame().classList.contains('app-region-no-drag')).toBe(true);
  expect(front()).toBe('IntercomHome');
  expect(mockPageView.mock.calls.at(-1)).toEqual(['IntercomHome']);
});

describe('with a password prompt', () => {
  const layers = () => overlayStore.getSnapshot().entries.map(({ id }) => id);
  const ask = () =>
    act(() => {
      overlayStore.request({ id: 'password', level: 'secure' });
    });
  const answer = () => act(() => overlayStore.finalize('password'));
  const canBeSeen = () => getComputedStyle(frame()).opacity !== '0';
  beforeEach(() => {
    mockHasLayers = true;
    // jsdom has no animations.
    Element.prototype.animate = () =>
      ({ finished: Promise.resolve(), cancel: jest.fn() }) as never;
    // The effects of strict mode ask for a second place and block it with the
    // first one. The app does not use that mode.
    cleanup();
    start(Fragment);
  });
  afterEach(() => {
    mockHasLayers = false;
    answer();
  });

  it('waits for the one that is there, unseen and without the focus', async () => {
    ask();
    await act(async () => show());
    expect(layers()).toEqual(['password']);
    expect(canBeSeen()).toBe(false);
    expect(document.activeElement).toBe(opener);
    await act(async () => answer());
    expect(layers()).toEqual([expect.not.stringMatching('password')]);
    expect(canBeSeen()).toBe(true);
    expect(document.activeElement).toBe(frame());
  });

  it('is below one that comes later', async () => {
    await act(async () => show());
    ask();
    expect(layers()).toEqual([expect.any(String), 'password']);
    expect(overlayStore.getBlockingTop()?.id).toBe('password');
    expect(canBeSeen()).toBe(true);
  });

  it('does not wait for the support that is just closing', async () => {
    await act(async () => show());
    const [closing] = layers();
    Element.prototype.animate = () =>
      ({ finished: new Promise(jest.fn()), cancel: jest.fn() }) as never;
    await act(async () => closeSupportPanel());
    expect(layers()).toEqual([closing]);
    await act(async () => show());
    expect(layers()).toEqual([expect.not.stringMatching(closing)]);
    expect(canBeSeen()).toBe(true);
  });
});

it('moves between its pages without the navigation of the app', () => {
  show();
  press('open-IntercomHome');
  expect(front()).toBe('IntercomConversation7');
  expect(mockPageView.mock.calls.at(-1)).toEqual(['IntercomConversation']);
  press('back-IntercomConversation7');
  expect(front()).toBe('IntercomHome');
  expect(pages()).toEqual(['IntercomHome']);
  // There is nothing to go back to: this closes support.
  press('back-IntercomHome');
  expect(getSupportPanel()?.open).toBe(false);
  Object.values(mockAppNavigation).forEach((move) =>
    expect(move).not.toHaveBeenCalled(),
  );
});

it('goes to each conversation that is asked for, once, with the text not sent yet', () => {
  show('7');
  fireEvent.change(field('IntercomConversation7'), {
    target: { value: 'text of 7' },
  });
  show('9');
  expect(front()).toBe('IntercomConversation9');
  fireEvent.change(field('IntercomConversation9'), {
    target: { value: 'text of 9' },
  });
  show('7');
  expect(front()).toBe('IntercomConversation7');
  expect(field('IntercomConversation7').value).toBe('text of 7');
  expect(field('IntercomConversation9').value).toBe('text of 9');
  expect(pages().toSorted()).toEqual([
    'IntercomConversation7',
    'IntercomConversation9',
  ]);
  press('back-IntercomConversation7');
  expect(front()).toBe('IntercomConversation9');
});

it('finds a conversation that got its number in the panel', () => {
  show();
  act(() => {
    openSupportPanel({
      screen: EIntercomRoutes.Conversation,
      params: { userId: null },
    });
  });
  fireEvent.change(field('IntercomConversation'), {
    target: { value: 'next question' },
  });
  press('created-IntercomConversation');
  show('12');
  expect(front()).toBe('IntercomConversation12');
  expect(field('IntercomConversation12').value).toBe('next question');
  expect(pages()).toHaveLength(2);
});

it('keeps a conversation that starts with something to send apart and whole', () => {
  const compose = (composeId?: string, conversationId?: string) =>
    act(() => {
      openSupportPanel({
        screen: EIntercomRoutes.Conversation,
        params: { userId: null, composeId, conversationId },
      });
    });
  compose('order-1');
  fireEvent.change(field('IntercomConversationorder-1'), {
    target: { value: 'about the order' },
  });
  // An ordinary new conversation is another page.
  compose();
  expect(front()).toBe('IntercomConversation');
  compose('order-1');
  expect(front()).toBe('IntercomConversationorder-1');
  expect(pages()).toHaveLength(2);
  // A typed message gave the page a number that whoever asks does not know.
  press('created-IntercomConversationorder-1');
  expect(front()).toBe('IntercomConversation12');
  compose('order-1');
  expect(front()).toBe('IntercomConversation12');
  // From the message list: only the number is known.
  show('12');
  expect(pages()).toHaveLength(2);
  expect(page('IntercomConversation12').dataset.compose).toBe('order-1');
  expect(field('IntercomConversation12').value).toBe('about the order');
});

it('hands something new to the conversation that is open', () => {
  const compose = (orderId: string) => {
    const opened = openSupportContext(
      { key: orderId, title: 'buyOrder', fields: [] },
      '6.9.0',
    );
    act(() => {
      openSupportPanel({
        screen: EIntercomRoutes.Conversation,
        params: { userId: null, ...opened },
      });
    });
    return opened.composeId;
  };
  show('7');
  fireEvent.change(field('IntercomConversation7'), {
    target: { value: 'half a sentence' },
  });
  const first = compose('order-1');
  expect(pages()).toHaveLength(1);
  expect(page('IntercomConversation7').dataset.compose).toBe(first);
  const second = compose('order-2');
  expect(page('IntercomConversation7').dataset.compose).toBe(second);
  expect(field('IntercomConversation7').value).toBe('half a sentence');
  // It may already have started a conversation: only its own page finds that.
  updateSupportContext(first, { attempted: true, status: 'failed' });
  expect(compose('order-1')).toBe(first);
  expect(front()).toBe(`IntercomConversation${first}`);
});

it('stays where the user is when support is only opened again', () => {
  show('7');
  fireEvent.change(field('IntercomConversation7'), {
    target: { value: 'half a sentence' },
  });
  show();
  expect(front()).toBe('IntercomConversation7');
  expect(field('IntercomConversation7').value).toBe('half a sentence');
  show(undefined, 'request-1');
  expect(front()).toBe('IntercomConversation7');
  expect(page('IntercomConversation7').dataset.request).toBe('request-1');
  // Asked for without a request, it keeps the one it has.
  show('7');
  expect(page('IntercomConversation7').dataset.request).toBe('request-1');
});

it('takes the focus when it is there and gives it back when it closes', () => {
  show();
  expect(document.activeElement).toBe(opener);
  presented();
  expect(document.activeElement).toBe(frame());
  field('IntercomHome').focus();
  // A text field that already has the focus keeps it.
  show(undefined, 'request-1');
  expect(document.activeElement).toBe(field('IntercomHome'));
  press('close-IntercomHome');
  expect(mockOverlay.visible).toBe(false);
  expect(document.activeElement).toBe(opener);
  expect(front()).toBe('IntercomHome');
  exited();
  expect(getSupportPanel()).toBeUndefined();
  expect(screen.queryByTestId('support-panel')).toBeNull();
});

it('knows for the shortcuts of the desktop app whether it has the focus', () => {
  show();
  expect(isSupportPanelFocused()).toBe(false);
  presented();
  expect(isSupportPanelFocused()).toBe(true);
  field('IntercomHome').focus();
  expect(isSupportPanelFocused()).toBe(true);
  opener.focus();
  expect(isSupportPanelFocused()).toBe(false);
});

it('leaves the focus to a page the user went to', () => {
  show();
  presented();
  opener.focus();
  press('close-IntercomHome');
  expect(document.activeElement).toBe(opener);
});

it('does not leave the focus in a page that is covered', () => {
  show('7');
  field('IntercomConversation7').focus();
  show('9');
  expect(document.activeElement).toBe(frame());
});

it('is neither visible nor in use while the app is locked', () => {
  show('7');
  presented();
  expect(document.head.innerHTML + document.body.innerHTML).toContain(
    '.onekey-modal-screen',
  );
  lock(true);
  expect(mockOverlay.visible).toBe(false);
  expect(mockOverlay.keepContentMounted).toBe(true);
  // No page behind the lock screen makes room for it.
  expect(document.head.innerHTML + document.body.innerHTML).not.toContain(
    '.onekey-modal-screen',
  );
  expect(front()).toBe('IntercomConversation7');
  lock(false);
  expect(mockOverlay.visible).toBe(true);
  expect(front()).toBe('IntercomConversation7');
  // Closed behind the lock screen, it is gone without an exit.
  lock(true);
  act(closeSupportPanel);
  expect(getSupportPanel()).toBeUndefined();
});

describe('what happens in the panel', () => {
  const types = ['keydown', 'keypress', 'focusin', 'focusout'];
  const heard = jest.fn<void, [string]>();
  const hear = (event: Event) => heard(event.type);
  beforeEach(() => {
    types.forEach((type) => document.addEventListener(type, hear));
    show();
    presented();
    heard.mockClear();
  });
  afterEach(() => {
    types.forEach((type) => document.removeEventListener(type, hear));
  });

  it('stays in the panel: shortcuts and focus traps do not notice it', () => {
    field('IntercomHome').focus();
    fireEvent.keyDown(field('IntercomHome'), { key: '1' });
    fireEvent.keyPress(field('IntercomHome'), { key: '1' });
    expect(heard).not.toHaveBeenCalled();
    // The focus that comes from a page is nothing for its focus trap either.
    act(() => opener.focus());
    heard.mockClear();
    act(() => field('IntercomHome').focus());
    expect(heard).not.toHaveBeenCalled();
    fireEvent.keyDown(opener, { key: '1' });
    expect(heard).toHaveBeenCalledWith('keydown');
  });

  it('tells the document that a key was released', () => {
    // React Native waits for it there to end a press with the keyboard.
    document.addEventListener('keyup', hear);
    fireEvent.keyUp(field('IntercomHome'), { key: 'Enter' });
    document.removeEventListener('keyup', hear);
    expect(heard).toHaveBeenCalledWith('keyup');
  });

  it('owns the keys that go to the body until the user goes elsewhere', () => {
    const owns = (target: Element) => {
      let owned: boolean | undefined;
      const ask = (event: KeyboardEvent) => {
        owned = ownsKey.current?.(event);
      };
      document.addEventListener('keydown', ask, true);
      fireEvent.keyDown(target, { key: 'Escape' });
      document.removeEventListener('keydown', ask, true);
      return owned;
    };
    fireEvent.pointerDown(page('IntercomHome'));
    expect(owns(field('IntercomHome'))).toBe(true);
    expect(owns(document.body)).toBe(true);
    expect(owns(opener)).toBe(false);
    fireEvent.pointerDown(opener);
    expect(owns(document.body)).toBe(false);
    // A press beside the panel does not close it.
    expect(getSupportPanel()?.open).toBe(true);
  });
});
