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

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useDesktopRecoveryIntl } from '../../desktopRecoveryLocale';

import { DesktopIndexedDbRecovery } from './index.desktop';
import { reloadDesktopProfile } from './reloadProfile';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceDBBackup: { forceRestoreFromLocalBackup: jest.fn() } },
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

it.each([
  ['zh-HK', '從本機備份還原', '要使用這份備份還原錢包嗎？', '恢復'],
  ['zh-TW', '從本機備份還原', '要用這份備份還原錢包嗎？', '恢復'],
  [
    'ja-JP',
    'ローカルバックアップから復元',
    'このバックアップからウォレットを復元しますか？',
    '復元',
  ],
] as const)(
  'localizes the second restore prompt in %s',
  async (locale, button, title, confirm) => {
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
          new DOMException('fixture', 'WalletBackupConfirmationRequired'),
          'Context',
        );
        const view = render(<DesktopIndexedDbRecovery />);
        const restore = jest.spyOn(
          backgroundApiProxy.serviceDBBackup,
          'forceRestoreFromLocalBackup',
        );
        fireEvent.click(view.getByRole('button', { name: button }));
        expect(view.getByRole('heading').textContent).toBe(title);
        expect(view.getByRole('button', { name: confirm })).toBeTruthy();
        expect(restore).not.toHaveBeenCalled();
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
  fireEvent.click(view.getByRole('button', { name: /restore/i }));
  expect(view.getByRole('button', { name: 'Cancel' })).toHaveProperty(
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

it('allows explicit restore after a provisional timeout and keeps later wrapper errors from replacing it', async () => {
  const report = jest.fn();
  setDesktopIndexedDbFaultReporter(report);
  report.mockClear();
  const restore = jest.spyOn(
    backgroundApiProxy.serviceDBBackup,
    'forceRestoreFromLocalBackup',
  );
  const confirmation = Promise.withResolvers<boolean>();
  restore.mockReturnValueOnce(confirmation.promise);
  const view = render(<DesktopIndexedDbRecovery />);
  act(() => {
    reportDesktopIndexedDbStartupFault(
      'OneKeyGlobalStates',
      'open',
      new DOMException('fixture idle', 'TimeoutError'),
      undefined,
      { provisional: true },
    );
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-backup-account',
      'read',
      new DOMException('fixture backup', 'WalletBackupConfirmationRequired'),
    );
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-account',
      'read',
      new Error('fixture raw wrapper path'),
    );
  });
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({ category: 'backup-confirmation' }),
  );
  expect(getDesktopIndexedDbRecoveryFault()?.category).toBe(
    'backup-confirmation',
  );
  expect(JSON.stringify(report.mock.calls)).not.toContain(
    'fixture raw wrapper path',
  );
  fireEvent.click(
    view.getByRole('button', { name: 'Restore from local backup' }),
  );
  fireEvent.click(view.getByRole('button', { name: 'Cancel' }));
  expect(restore).not.toHaveBeenCalled();
  fireEvent.click(
    view.getByRole('button', { name: 'Restore from local backup' }),
  );
  const confirm = view.getByRole('button', { name: /^Restore$/ });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(restore).toHaveBeenCalledTimes(1);
  await act(async () =>
    confirmation.reject(new Error('fixture restore failure')),
  );
  expect(view.getByText('Couldn’t finish restoring the wallet')).toBeTruthy();
  expect(view.getByRole('button', { name: 'Retry' })).toBeTruthy();
});

it.each(['early unmount', 'success', 'failure', 'unmounted'] as const)(
  'offers a profile reload while one backup confirmation is still pending (%s)',
  async (outcome) => {
    jest.useFakeTimers();
    const request = Promise.withResolvers<boolean>();
    const restore = jest
      .spyOn(backgroundApiProxy.serviceDBBackup, 'forceRestoreFromLocalBackup')
      .mockReturnValueOnce(request.promise);
    act(() => {
      reportDesktopIndexedDbStartupFault(
        'OneKeyV5-backup-account',
        'read',
        new DOMException(
          'fixture recovery',
          'WalletBackupConfirmationRequired',
        ),
      );
    });
    const view = render(<DesktopIndexedDbRecovery />);
    fireEvent.click(
      view.getByRole('button', { name: 'Restore from local backup' }),
    );
    const confirm = view.getByRole('button', {
      name: /^Restore$/,
    }) as HTMLButtonElement;
    fireEvent.click(confirm);
    expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
    const report = jest.fn();
    if (outcome === 'early unmount' || outcome === 'success') {
      setDesktopIndexedDbFaultReporter(report);
      report.mockClear();
    }
    const dialog = view.getByRole('dialog') as HTMLDialogElement;
    dialog.close();
    fireEvent(dialog, new Event('close'));
    expect(dialog.open).toBe(true);
    if (outcome === 'early unmount') {
      view.unmount();
      fireEvent(dialog, new Event('close'));
      expect(dialog.open).toBe(false);
      await act(async () => jest.advanceTimersByTimeAsync(5000));
      await act(async () => request.resolve(true));
      expect(report).not.toHaveBeenCalled();
      expect(restore).toHaveBeenCalledTimes(1);
      return;
    }
    await act(async () => jest.advanceTimersByTimeAsync(5000));
    if (outcome === 'success') {
      expect(report.mock.calls).toEqual([
        [
          {
            database: 'desktop-profile',
            store: 'other',
            phase: 'backup-restore-request',
            category: 'timeout',
            channel: 'other',
          },
        ],
      ]);
      expect(getDesktopIndexedDbRecoveryFault()?.category).toBe(
        'backup-confirmation',
      );
    }
    expect(confirm.disabled).toBe(true);
    fireEvent(
      view.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    );
    fireEvent.click(confirm);
    expect(restore).toHaveBeenCalledTimes(1);
    jest.mocked(reloadDesktopProfile).mockImplementationOnce(() => {
      throw new DOMException(
        'fixture reload bridge failure',
        'InvalidStateError',
      );
    });
    fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    expect(reloadDesktopProfile).toHaveBeenCalledTimes(1);
    expect(view.getByRole('dialog')).toBeTruthy();
    if (outcome === 'unmounted') {
      view.unmount();
      const schedule = jest.spyOn(globalThis, 'setTimeout');
      try {
        await act(async () => request.resolve(true));
        expect(schedule).not.toHaveBeenCalledWith(expect.any(Function), 5000);
      } finally {
        jest.restoreAllMocks();
      }
      return;
    }
    await act(async () => {
      if (outcome === 'failure')
        request.reject(new Error('fixture late response'));
      else request.resolve(true);
    });
    if (outcome === 'success') {
      expect(confirm.disabled).toBe(true);
      await act(async () => jest.advanceTimersByTimeAsync(5000));
    }
    expect(view.getByText('Couldn’t finish restoring the wallet')).toBeTruthy();
    expect(view.getByRole('dialog')).toBeTruthy();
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
