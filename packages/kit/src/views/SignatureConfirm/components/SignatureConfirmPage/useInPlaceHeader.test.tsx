/** @jest-environment jsdom */

import type { ReactElement } from 'react';

import { act, renderHook } from '@testing-library/react';

import {
  useInPlaceBack,
  useInPlaceHeader,
  useOverlayTakesEsc,
} from './useInPlaceHeader';

// What Esc does is under test; the header's drawing is not.
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  overlayStore: { resolveBack: () => ({ kind: 'pass' }) },
}));
// The request's place in its stack: second over a send's form, or first on its own.
const mockNavigationGoBack = jest.fn<void, []>();
let mockRouteIndex = 0;
jest.mock('@react-navigation/core', () => ({
  useNavigation: () => ({ goBack: mockNavigationGoBack }),
  useRoute: () => ({ key: 'request' }),
  useNavigationState: (
    selector: (state: { routes: { key: string }[] }) => unknown,
  ) =>
    selector({
      routes: mockRouteIndex
        ? [{ key: 'form' }, { key: 'request' }]
        : [{ key: 'request' }],
    }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  useBackHandler: () => undefined,
  SizableText: () => null,
  glassBarItem: (button: unknown) => button,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./SignGuardPush', () => ({
  SignGuardHeaderLeftButton: () => null,
  SignGuardPushTitle: () => null,
}));
jest.mock('./SignatureConfirmHeaderTitle', () => ({}));

// A menu over the page takes Esc on the document as it goes down, before the page hears it; it has gone after that.
let isMenuOpen = false;
const onMenuKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && isMenuOpen) {
    isMenuOpen = false;
    event.stopPropagation();
    event.preventDefault();
  }
};
// The modal closes as the key comes up, past the page.
const closeModal = jest.fn<void, []>();
const onModalKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    closeModal();
  }
};
const goBack = jest.fn<void, []>();

function send(type: 'keydown' | 'keyup') {
  document.body.dispatchEvent(
    new KeyboardEvent(type, { key: 'Escape', bubbles: true, cancelable: true }),
  );
}

function press() {
  send('keydown');
  send('keyup');
}

describe('useOverlayTakesEsc', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    isMenuOpen = false;
    document.addEventListener('keydown', onMenuKey, true);
    document.addEventListener('keyup', onModalKey);
  });
  afterEach(() => {
    document.removeEventListener('keydown', onMenuKey, true);
    document.removeEventListener('keyup', onModalKey);
  });

  it('leaves Esc to the modal while nothing is over the page', () => {
    renderHook(() => useOverlayTakesEsc(true));
    press();
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it('keeps the request open for the Esc a menu took, and only for that one', () => {
    renderHook(() => useOverlayTakesEsc(true));
    isMenuOpen = true;
    send('keydown');
    // Held a moment longer, the key repeats with the menu gone.
    send('keydown');
    send('keyup');
    expect(isMenuOpen).toBe(false);
    expect(closeModal).not.toHaveBeenCalled();
    press();
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it('keeps a pushed page where it is for the Esc a menu took', () => {
    renderHook(() => {
      useOverlayTakesEsc(true);
      useInPlaceBack({ isInPlace: true, goBack });
    });
    isMenuOpen = true;
    press();
    expect(goBack).not.toHaveBeenCalled();
    press();
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();
  });

  it('is out of the way where the page is not the new one', () => {
    renderHook(() => useOverlayTakesEsc(false));
    isMenuOpen = true;
    press();
    expect(closeModal).toHaveBeenCalledTimes(1);
  });
});

type IHeaderLeftButton = ReactElement<{
  isBack: boolean;
  onBack: () => void;
  onClose: () => void;
}>;

describe('useInPlaceHeader', () => {
  const closeData = jest.fn<void, []>();
  const data = { title: 'Data', onBack: closeData };

  // Opens the data page in place, then goes back to the request, as Show more's Data › does.
  function openAndCloseData() {
    const hook = renderHook(
      ({ pushedPage }: { pushedPage?: typeof data }) =>
        useInPlaceHeader({
          isEnabled: true,
          renderRequestTitle: () => null,
          pushedPage,
        }),
      { initialProps: { pushedPage: data as typeof data | undefined } },
    );
    hook.rerender({ pushedPage: undefined });
    // Off iOS 26 the left button is headerLeft.
    const { headerLeft } = hook.result.current as {
      headerLeft?: () => IHeaderLeftButton;
    };
    expect(headerLeft).toEqual(expect.any(Function));
    return (headerLeft as () => IHeaderLeftButton)().props;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('gives a request pushed over a send form its back button again', () => {
    mockRouteIndex = 1;
    const button = openAndCloseData();
    expect(button.isBack).toBe(true);
    act(() => button.onBack());
    expect(mockNavigationGoBack).toHaveBeenCalledTimes(1);
    expect(closeData).not.toHaveBeenCalled();
  });

  it('gives a request opened on its own its close button again', () => {
    mockRouteIndex = 0;
    const button = openAndCloseData();
    expect(button.isBack).toBe(false);
    act(() => button.onClose());
    expect(mockNavigationGoBack).toHaveBeenCalledTimes(1);
  });
});
