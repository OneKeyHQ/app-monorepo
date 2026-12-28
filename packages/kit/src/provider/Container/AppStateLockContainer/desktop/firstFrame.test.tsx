/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';

import {
  skipFirstFrameWhenOpen,
  takeEarly,
  typedEarly,
  useFirstFrame,
} from './firstFrame';

// jest maps every `@onekeyhq/components/...` onto one shared mock.
jest.mock('@onekeyhq/components', () => ({
  FIRST_FRAME_ID: 'unl-boot',
  FIRST_FRAME_KEY: 'ONEKEY_LOCK_FIRST_FRAME',
  FIRST_FRAME_SKIP_KEY: 'ONEKEY_LOCK_FIRST_FRAME_SKIP',
  colorsAsked: () => ['--text'],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  appIsLocked: { atom: () => 'locked' },
  passwordPersistAtom: { atom: () => 'passcode' },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: jest.fn() },
}));

const FRAME =
  '<div id="unl-boot"><div class="unl"><div class="unl-waiting"><input></div></div></div>';
const early = () =>
  document.querySelector<HTMLInputElement>('#unl-boot .unl-waiting input');

function Lock({ hasField }: { hasField: boolean }) {
  const lockRef = { current: null as HTMLDivElement | null };
  useFirstFrame(lockRef, { label: 'Enter', loadingLabel: 'Loading' });
  return (
    <div
      className="unl"
      ref={(node) => {
        lockRef.current = node;
      }}
    >
      <div className="unl-asked">
        {hasField ? (
          <div className="unl-field">
            <input data-testid="field" />
          </div>
        ) : null}
        <div className="unl-waiting">
          <input data-testid="box" />
        </div>
      </div>
    </div>
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  document.body.innerHTML = FRAME;
});
afterEach(() => {
  jest.useRealTimers();
});

it('takes what was typed once, and that it was sent', () => {
  const box = early();
  if (box) {
    box.value = 'abc';
    box.dataset.sent = '';
  }
  expect(typedEarly()).toBe('abc');
  expect(takeEarly()).toEqual({ typed: 'abc', isSent: true });
  expect(takeEarly()).toEqual({ typed: '', isSent: false });
});

it('has nothing when there was no first frame', () => {
  document.body.innerHTML = '';
  expect(typedEarly()).toBe('');
  expect(takeEarly()).toEqual({ typed: '', isSent: false });
});

it('carries it over to the lock’s own box while the field is on its way', () => {
  const box = early();
  if (box) {
    box.value = 'abc';
    box.dataset.sent = '';
  }
  const { getByTestId } = render(<Lock hasField={false} />);
  const own = getByTestId('box') as HTMLInputElement;
  expect(document.getElementById('unl-boot')).toBeNull();
  expect(own.value).toBe('abc');
  expect(own.dataset.sent).toBe('');
  expect(document.activeElement).toBe(own);
});

it('leaves a sign for the next start, and nothing that was typed', () => {
  const { getByTestId } = render(<Lock hasField={false} />);
  (getByTestId('box') as HTMLInputElement).value = 'a secret';
  expect(localStorage.getItem('ONEKEY_LOCK_FIRST_FRAME')).toBeNull();
  act(() => {
    jest.advanceTimersByTime(800);
  });
  const left = localStorage.getItem('ONEKEY_LOCK_FIRST_FRAME') ?? '';
  expect(Object.keys(JSON.parse(left) as object).toSorted()).toEqual([
    'colors',
    'fonts',
    'label',
    'loadingLabel',
  ]);
  expect(left).not.toContain('a secret');
});

it.each([
  ['open and never to lock by itself', true, ELockDuration.Never, false, '1'],
  ['locked by hand', true, ELockDuration.Never, true, null],
  ['open but locked by a new page', true, '5', false, null],
  ['without a passcode', false, ELockDuration.Never, false, null],
])(
  'when the page goes while it is %s',
  (_name, isPasswordSet, appLockDuration, isLocked, skip) => {
    sessionStorage.setItem('ONEKEY_LOCK_FIRST_FRAME_SKIP', 'old');
    jest
      .mocked(jotaiDefaultStore.get)
      .mockImplementation((atom: unknown) =>
        atom === (appIsLocked.atom() as unknown)
          ? isLocked
          : { isPasswordSet, appLockDuration: Number(appLockDuration) },
      );
    const listen = jest.fn<void, [string, () => void]>();
    const before = globalThis.addEventListener;
    Object.assign(globalThis, { addEventListener: listen });
    skipFirstFrameWhenOpen();
    Object.assign(globalThis, { addEventListener: before });
    const [[type, go]] = listen.mock.calls;
    expect(type).toBe('pagehide');
    go();
    expect(sessionStorage.getItem('ONEKEY_LOCK_FIRST_FRAME_SKIP')).toBe(skip);
  },
);
