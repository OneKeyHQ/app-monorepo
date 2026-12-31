/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { EPasswordPromptType } from '@onekeyhq/shared/types/password';

import PasswordVerifyPromptMount from './PasswordVerifyPromptMount.desktop';

let mockAsked: object | undefined;
let mockTurn: (() => void) | undefined;
let mockGone: (() => void) | undefined;
const mockCancel = jest.fn<void, [number]>();
const mockPreload = jest.fn<void, []>();
const mockStop = jest.fn();
const mockFinger = jest.fn<unknown, []>();

function MockContent() {
  const { useContext } = jest.requireActual<typeof import('react')>('react');
  mockTurn = useContext(
    jest.requireMock<{
      TurnContext: React.Context<(() => void) | undefined>;
    }>('../components/DialogField.desktop').TurnContext,
  );
  return null;
}

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  AppDialog: (props: {
    isOpen: boolean;
    waiting?: { onSkip: () => void };
    onClose: () => void;
    onGone: () => void;
    children: ReactNode;
  }) => {
    mockGone = props.onGone;
    return (
      <div
        data-testid="dialog"
        data-open={props.isOpen}
        data-waiting={Boolean(props.waiting)}
      >
        <button data-testid="close" onClick={props.onClose}>
          Close
        </button>
        <button data-testid="skip" onClick={props.waiting?.onSkip}>
          Skip
        </button>
        {props.children}
      </div>
    );
  },
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target: unknown, key: string) => key }),
}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => Object.assign(MockContent, { preload: () => mockPreload() }),
}));
jest.mock('@onekeyhq/kit/src/provider/preloadComponents', () => ({
  preloadTasksOnIdle: (tasks: { preload: () => void }[]) => {
    tasks.forEach((task) => task.preload());
    return mockStop;
  },
}));
jest.mock('../components/DialogField.desktop', () => ({
  TurnContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext(undefined),
}));
jest.mock('./PasswordVerifyPromptMount.tsx', () => ({
  __esModule: true,
  default: () => <div data-testid="shared" />,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/password', () => ({
  usePasswordBiologyAuthInfoAtom: () => mockFinger(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordPromptPromiseTriggerAtom: () => [
    { passwordPromptPromiseTriggerData: mockAsked },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      cancelPasswordPromptDialog: (id: number) => mockCancel(id),
    },
  },
}));

const verify = (idNumber: number) => ({
  idNumber,
  type: EPasswordPromptType.PASSWORD_VERIFY,
});

beforeEach(() => {
  mockAsked = undefined;
  mockCancel.mockClear();
});

it('is nothing until it is asked for', () => {
  const { container } = render(<PasswordVerifyPromptMount />);
  expect(container.innerHTML).toBe('');
});

it('loads what is in it before it is asked for', () => {
  mockPreload.mockClear();
  const { unmount } = render(<PasswordVerifyPromptMount />);
  expect(mockPreload).toHaveBeenCalledTimes(1);
  expect(mockFinger).toHaveBeenCalled();
  unmount();
  expect(mockStop).toHaveBeenCalled();
});

it('waits for its turn, every time anew, and stays while it leaves', () => {
  mockAsked = verify(1);
  const view = render(<PasswordVerifyPromptMount />);
  const state = () => view.getByTestId('dialog').dataset;
  expect(state()).toMatchObject({ open: 'true', waiting: 'true' });
  act(() => mockTurn?.());
  expect(state()).toMatchObject({ open: 'true', waiting: 'false' });

  mockAsked = undefined;
  view.rerender(<PasswordVerifyPromptMount />);
  expect(state()).toMatchObject({ open: 'false', waiting: 'false' });
  act(() => mockGone?.());
  expect(view.queryByTestId('dialog')).toBeNull();

  mockAsked = verify(2);
  view.rerender(<PasswordVerifyPromptMount />);
  expect(state()).toMatchObject({ open: 'true', waiting: 'true' });
});

it('comes when the wait is skipped', () => {
  mockAsked = verify(3);
  const { getByTestId } = render(<PasswordVerifyPromptMount />);
  fireEvent.click(getByTestId('skip'));
  expect(getByTestId('dialog').dataset.waiting).toBe('false');
});

it('tells who asked that it was left', () => {
  mockAsked = verify(7);
  const { getByTestId } = render(<PasswordVerifyPromptMount />);
  fireEvent.click(getByTestId('close'));
  expect(mockCancel).toHaveBeenCalledWith(7);
});

it('leaves setting a passcode to the shared one, until it is gone', () => {
  mockAsked = { idNumber: 3, type: EPasswordPromptType.PASSWORD_SETUP };
  const view = render(<PasswordVerifyPromptMount />);
  expect(view.queryByTestId('shared')).not.toBeNull();
  expect(view.queryByTestId('dialog')).toBeNull();
  // The shared one closes its dialog by itself.
  mockAsked = undefined;
  view.rerender(<PasswordVerifyPromptMount />);
  expect(view.queryByTestId('shared')).not.toBeNull();
});
