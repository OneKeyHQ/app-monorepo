/** @jest-environment jsdom */

import { DesktopIndexedDbRecovery } from '.';

import { act, fireEvent, render } from '@testing-library/react';

import {
  clearDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';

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
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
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
