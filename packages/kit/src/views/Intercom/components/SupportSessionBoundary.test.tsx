/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import { SupportPanelContext } from '../hooks/useSupportNavigation';

import { SupportSessionBoundary } from './SupportSessionBoundary';

type IPageProps = PropsWithChildren<{
  shouldRedirect?: () => boolean;
  onRedirected?: () => void;
}>;

let mockLocked = false;
let mockUser: { isLoggedIn: boolean; onekeyUserId?: string };
const mockAppGoBack = jest.fn();
const mockPopStack = jest.fn();
const mockRoute = { key: 'home', name: 'IntercomHome', params: {} };

jest.mock('@onekeyhq/components', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    // A redirect goes back in the app's own navigation first (usePageLifeCycle).
    Page: ({ shouldRedirect, onRedirected }: IPageProps) => {
      const redirect = !!shouldRedirect?.();
      useEffect(() => {
        if (!redirect) return;
        mockAppGoBack();
        onRedirected?.();
        // The first render decides, as in the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [redirect]);
      return <div data-testid="blank" />;
    },
    YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  };
});
jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove: () => undefined }),
  },
}));
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useNavigation: () => ({}),
  useRoute: () => mockRoute,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: mockPopStack }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  createIntercomMessengerSession: async () => ({}),
  getIntercomSessionGeneration: () => 0,
  peekIntercomMessengerSession: () => undefined,
  subscribeToIntercomSessionGeneration: () => () => undefined,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockLocked],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({
  usePrimePersistAtom: () => [mockUser],
}));

const mockClosePanel = jest.fn();
const panel = { visible: true, show: jest.fn(), close: mockClosePanel };
const content = (inPanel: boolean) => (
  <SupportPanelContext.Provider value={inPanel ? panel : undefined}>
    <SupportSessionBoundary>
      {() => <div data-testid="support" />}
    </SupportSessionBoundary>
  </SupportPanelContext.Provider>
);
const settle = () => act(async () => undefined);

beforeEach(() => {
  jest.clearAllMocks();
  mockLocked = false;
  mockUser = { isLoggedIn: true, onekeyUserId: 'A' };
  mockRoute.params = { userId: 'A' };
});

it.each([
  ['another user signs in', { isLoggedIn: true, onekeyUserId: 'B' }, false],
  ['the user signs out', { isLoggedIn: false }, false],
  ['the user changes behind the lock', { isLoggedIn: false }, true],
])(
  'closes the panel, and no page of the app, when %s',
  async (_, user, locked) => {
    const { rerender } = render(content(true));
    await settle();
    expect(screen.queryByTestId('support')).not.toBeNull();
    expect(mockClosePanel).not.toHaveBeenCalled();

    mockUser = user;
    mockLocked = locked;
    rerender(content(true));
    await settle();
    expect(screen.queryByTestId('support')).toBeNull();
    expect(mockClosePanel).toHaveBeenCalledTimes(1);
    expect(mockAppGoBack).not.toHaveBeenCalled();
    expect(mockPopStack).not.toHaveBeenCalled();
  },
);

it('leaves a support page through the navigation of the app', async () => {
  const { rerender } = render(content(false));
  await settle();
  mockUser = { isLoggedIn: false };
  rerender(content(false));
  await settle();
  expect(mockAppGoBack).toHaveBeenCalledTimes(1);
  expect(mockPopStack).toHaveBeenCalledTimes(1);
  expect(mockClosePanel).not.toHaveBeenCalled();
});

it('goes blank while the app is locked and stays open', async () => {
  const { rerender } = render(content(true));
  await settle();
  mockLocked = true;
  rerender(content(true));
  await settle();
  expect(screen.queryByTestId('support')).toBeNull();
  expect(screen.queryByTestId('blank')).not.toBeNull();
  expect(mockClosePanel).not.toHaveBeenCalled();
  mockLocked = false;
  rerender(content(true));
  await settle();
  expect(screen.queryByTestId('support')).not.toBeNull();
});
