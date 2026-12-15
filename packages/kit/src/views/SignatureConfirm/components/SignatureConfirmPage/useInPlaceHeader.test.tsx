/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useInPlaceBack, useOverlayTakesEsc } from './useInPlaceHeader';

// What Esc does is under test; the header's drawing is not.
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  overlayStore: { resolveBack: () => ({ kind: 'pass' }) },
}));
jest.mock('@react-navigation/core', () => ({ useNavigation: () => ({}) }));
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/components', () => ({ useBackHandler: () => undefined }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./SignGuardPush', () => ({}));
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
