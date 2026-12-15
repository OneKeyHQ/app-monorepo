/** @jest-environment jsdom */

import { DesktopIndexedDbRecovery } from '.';

import { act, fireEvent, render } from '@testing-library/react';

import {
  clearDesktopIndexedDbBlockedFault,
  clearDesktopIndexedDbStartupFault,
  dismissDesktopIndexedDbRuntimeFault,
  getDesktopIndexedDbRecoveryFault,
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { reloadDesktopProfile } from './reloadProfile';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

jest.mock('./reloadProfile', () => ({
  reloadDesktopProfile: jest.fn(),
}));

const unreadableError = new DOMException(
  'Data lost due to missing file. Affected record should be considered irrecoverable',
  'NotReadableError',
);

beforeAll(() => {
  // JSDOM does not implement Chromium's dialog top layer.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

afterEach(() => {
  clearDesktopIndexedDbStartupFault();
  clearDesktopIndexedDbBlockedFault('OneKeyStorage');
  const fault = getDesktopIndexedDbRecoveryFault();
  if (fault) dismissDesktopIndexedDbRuntimeFault(fault);
  resetUtils.endResetting();
  jest.useRealTimers();
  jest.clearAllMocks();
});

it('shows a blocking startup recovery and reports a reload that does not navigate', () => {
  jest.useFakeTimers();
  const view = render(<DesktopIndexedDbRecovery />);
  expect(view.queryByRole('dialog')).toBeNull();

  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyGlobalStates',
      'read',
      unreadableError,
    );
  });
  expect(view.getByRole('dialog')).toBeTruthy();
  expect(view.getByText('A local record could not be read')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(reloadDesktopProfile).not.toHaveBeenCalled();

  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  expect(reloadDesktopProfile).toHaveBeenCalledTimes(1);
  act(() => jest.advanceTimersByTime(5000));
  expect(view.getByText(/Quit and reopen OneKey/)).toBeTruthy();
});

it('allows the user to dismiss runtime recovery and reports a failed reload immediately', () => {
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => {
    reportDesktopIndexedDbFault(
      'OneKeyV5-account',
      'read',
      unreadableError,
      'Wallet',
    );
  });
  jest.mocked(reloadDesktopProfile).mockImplementationOnce(() => {
    throw new DOMException('Reload unavailable', 'SecurityError');
  });
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  expect(view.getByText(/Quit and reopen OneKey/)).toBeTruthy();
  const dismissedFault = getDesktopIndexedDbRecoveryFault();
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  expect(view.queryByRole('dialog')).toBeNull();
  act(() => {
    reportDesktopIndexedDbFault(
      'OneKeyV5-account',
      'read',
      unreadableError,
      'Wallet',
    );
  });
  expect(view.queryByRole('dialog')).toBeNull();
  act(() => {
    reportDesktopIndexedDbFault(
      'OneKeySimpleDB',
      'read',
      unreadableError,
      'keyvaluepairs',
    );
    if (dismissedFault) dismissDesktopIndexedDbRuntimeFault(dismissedFault);
  });
  expect(view.getByRole('button', { name: 'Retry' })).toHaveProperty(
    'disabled',
    false,
  );
  fireEvent(
    view.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  );
  expect(view.queryByRole('dialog')).toBeNull();
});

it('shows update guidance for an unsupported wallet database version', () => {
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-account',
      'open',
      new DOMException('Wallet DB is newer than this build', 'VersionError'),
    );
  });
  expect(view.getByText(/using the latest version/)).toBeTruthy();
});

it('gives startup failures priority and still clears recovered blocked opens', () => {
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => reportDesktopIndexedDbFault('OneKeyStorage', 'blocked', undefined));
  expect(view.getByRole('button', { name: 'Close' })).toHaveProperty(
    'disabled',
    false,
  );
  const blocked = getDesktopIndexedDbRecoveryFault();
  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-address',
      'read',
      unreadableError,
    );
    if (blocked) dismissDesktopIndexedDbRuntimeFault(blocked);
    clearDesktopIndexedDbBlockedFault('OneKeyStorage');
  });
  expect(view.getByRole('dialog')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
  act(() => clearDesktopIndexedDbStartupFault());
  expect(view.queryByRole('dialog')).toBeNull();
});

it('surfaces terminal startup failures while ordinary reset storage errors stay hidden', () => {
  resetUtils.startResetting();
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => {
    reportDesktopIndexedDbFault('OneKeyStorage', 'read', unreadableError);
    reportDesktopIndexedDbStartupFault(
      'OneKeyStorage',
      'read',
      unreadableError,
    );
  });
  expect(view.queryByRole('dialog')).toBeNull();
  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyStorage',
      'read',
      unreadableError,
      undefined,
      { terminal: true },
    );
  });
  expect(view.getByRole('button', { name: 'Retry' })).toHaveProperty(
    'disabled',
    false,
  );
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
});
