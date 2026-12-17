/** @jest-environment jsdom */

import { DesktopIndexedDbRecovery as PortableRecovery } from '.';

import { act, fireEvent, render } from '@testing-library/react';
import { createIntl } from 'react-intl';

import {
  clearDesktopIndexedDbBlockedFault,
  clearDesktopIndexedDbStartupFault,
  dismissDesktopIndexedDbRuntimeFault,
  getDesktopIndexedDbRecoveryFault,
  inheritDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
  setDesktopIndexedDbFaultReporter,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { getLocaleMessages } from '@onekeyhq/shared/src/locale/getDefaultLocale';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { useDesktopRecoveryIntl } from '../../desktopRecoveryLocale';

import { DesktopIndexedDbRecovery } from './index.desktop';
import { reloadDesktopProfile } from './reloadProfile';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

jest.mock('../../desktopRecoveryLocale', () => ({
  useDesktopRecoveryIntl: jest.fn(
    () =>
      jest.requireActual<
        typeof import('@onekeyhq/shared/src/locale/appLocale')
      >('@onekeyhq/shared/src/locale/appLocale').fallbackAppLocaleIntl,
  ),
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
  setDesktopIndexedDbFaultReporter(undefined);
  clearDesktopIndexedDbStartupFault();
  clearDesktopIndexedDbBlockedFault('OneKeyStorage');
  const fault = getDesktopIndexedDbRecoveryFault();
  if (fault) dismissDesktopIndexedDbRuntimeFault(fault);
  resetUtils.endResetting();
  jest.useRealTimers();
  jest.clearAllMocks();
});

it('uses the early desktop locale for storage failures and retry errors', async () => {
  const intl = createIntl({
    locale: 'zh-CN',
    messages: await getLocaleMessages('zh-CN'),
  });
  jest.mocked(useDesktopRecoveryIntl).withImplementation(
    () => intl,
    () => {
      reportDesktopIndexedDbStartupFault(
        'OneKeyGlobalStates',
        'read',
        unreadableError,
      );
      const view = render(<DesktopIndexedDbRecovery />);
      expect(view.getByRole('heading').textContent).toBe('无法读取部分数据');
      expect(view.getByText(/重置应用或恢复钱包前，请先联系客服/)).toBeTruthy();
      jest.mocked(reloadDesktopProfile).mockImplementationOnce(() => {
        throw new DOMException('Reload unavailable', 'SecurityError');
      });
      fireEvent.click(view.getByRole('button', { name: '重试' }));
      expect(view.getByRole('status').textContent).toContain(
        '请退出 OneKey 后再打开',
      );
    },
  );
});

it.each([
  ['zh-CN', '在此设备上找到了钱包备份', '请保留现有数据'],
  ['en-US', 'Wallet backup found on this device', 'Don’t delete your data.'],
] as const)(
  'shows the backup warning in %s before the wallet is ready',
  async (locale, title, warning) => {
    const intl = createIntl({
      locale,
      messages: await getLocaleMessages(locale),
    });
    jest.mocked(useDesktopRecoveryIntl).withImplementation(
      () => intl,
      () => {
        reportDesktopIndexedDbStartupFault(
          'OneKeyV5-backup-account',
          'read',
          new DOMException(
            'fixture backup',
            'WalletBackupConfirmationRequired',
          ),
          'Context',
        );
        const view = render(<DesktopIndexedDbRecovery />);
        expect(view.getByRole('heading').textContent).toBe(title);
        expect(view.getByRole('dialog').textContent).toContain(warning);
      },
    );
  },
);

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
  expect(view.getByText('Some data couldn’t be read')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(reloadDesktopProfile).not.toHaveBeenCalled();

  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  expect(reloadDesktopProfile).toHaveBeenCalledTimes(1);
  act(() => jest.advanceTimersByTime(5000));
  expect(view.getByText(/Quit and reopen the app/)).toBeTruthy();
});

it('reopens a required dialog after native close and keeps its actions available', () => {
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-backup-account',
      'read',
      new DOMException('fixture', 'WalletBackupConfirmationRequired'),
      'Context',
    );
  });
  const dialog = view.getByRole('dialog') as HTMLDialogElement;
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(
    false,
  );
  for (const _ of [1, 2]) {
    dialog.close();
    fireEvent(dialog, new Event('close'));
    expect(dialog.open).toBe(true);
  }
  expect(view.getByRole('button', { name: 'Retry' })).toHaveProperty(
    'disabled',
    false,
  );
  view.unmount();
  fireEvent(dialog, new Event('close'));
  expect(dialog.open).toBe(false);
});

it('leaves a dismissible runtime dialog closed after native close', () => {
  const view = render(<DesktopIndexedDbRecovery />);
  act(() =>
    reportDesktopIndexedDbFault('OneKeyV5-account', 'read', unreadableError),
  );
  const dialog = view.getByRole('dialog') as HTMLDialogElement;
  dialog.close();
  fireEvent(dialog, new Event('close'));
  expect(dialog.open).toBe(false);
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
  expect(view.getByText(/Quit and reopen the app/)).toBeTruthy();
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

it.each([
  ['OneKeyV5-account', 'VersionError', 'version'],
  [
    'OneKeyGlobalStates',
    'InvalidPersistedPasswordState',
    'password-state-invalid',
  ],
  [
    'OneKeyGlobalStates',
    'WalletPasswordStateMismatch',
    'password-state-mismatch',
  ],
  [
    'OneKeyV5-account',
    'InvalidWalletPasswordVerification',
    'wallet-password-verification',
  ],
])(
  'keeps the specific startup fault after a timeout (%s, %s)',
  (database, name, category) => {
    const report = jest.fn();
    setDesktopIndexedDbFaultReporter(report);
    report.mockClear();
    reportDesktopIndexedDbStartupFault(
      'OneKeyGlobalStates',
      'open',
      new DOMException('fixture timeout', 'TimeoutError'),
      undefined,
      { provisional: true },
    );
    const specific = reportDesktopIndexedDbStartupFault(
      database,
      'read',
      new DOMException('fixture-private-value', name),
    );
    reportDesktopIndexedDbStartupFault(
      database,
      'open',
      new Error('fixture-private-wrapper'),
    );
    expect(specific).toMatchObject({ database, category });
    expect(getDesktopIndexedDbRecoveryFault()).toBe(specific);
    expect(report).toHaveBeenCalledWith(specific);
    expect(JSON.stringify(report.mock.calls)).not.toContain('fixture-private');
  },
);

it('renders nothing on the portable entry point', () => {
  expect(render(<PortableRecovery />).container.childElementCount).toBe(0);
});

it('keeps the first startup fault attribution across callers and a local wrapper', () => {
  const original = new DOMException('private fixture', 'NotReadableError');
  const wrapped = new Error('private wrapper', { cause: original });
  const report = jest.fn();
  setDesktopIndexedDbFaultReporter(report);
  report.mockClear();
  const first = reportDesktopIndexedDbStartupFault(
    'OneKeyV5-address',
    'open',
    original,
  );
  inheritDesktopIndexedDbStartupFault(wrapped, original);
  reportDesktopIndexedDbStartupFault('OneKeyV5-account', 'read', original);
  reportDesktopIndexedDbStartupFault('OneKeyGlobalStates', 'read', wrapped);
  expect(report.mock.calls).toEqual([[first]]);
  expect(getDesktopIndexedDbRecoveryFault()).toBe(first);

  clearDesktopIndexedDbStartupFault();
  reportDesktopIndexedDbStartupFault('OneKeyGlobalStates', 'read', wrapped);
  expect(report).toHaveBeenCalledTimes(1);
  expect(getDesktopIndexedDbRecoveryFault()).toBe(first);
  clearDesktopIndexedDbStartupFault();
  reportDesktopIndexedDbStartupFault(
    'OneKeyGlobalStates',
    'read',
    new DOMException('new fixture', 'NotReadableError'),
  );
  expect(report).toHaveBeenCalledTimes(2);
  expect(getDesktopIndexedDbRecoveryFault()).toMatchObject({
    database: 'OneKeyGlobalStates',
    phase: 'read',
  });
});
