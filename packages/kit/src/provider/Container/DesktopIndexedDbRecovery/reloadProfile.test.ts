import { setDesktopIndexedDbFaultReporter } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';

import { reloadDesktopProfile } from './reloadProfile';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: { markBootSuccess: jest.fn() },
}));

it('records failure to mark boot success and reloads the current profile even if the reporter throws', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const reload = jest.fn();
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { reload },
  });
  const report = jest.fn(() => {
    throw new DOMException(
      'fixture diagnostic channel failure',
      'InvalidStateError',
    );
  });
  setDesktopIndexedDbFaultReporter(report);
  jest.spyOn(BootRecovery, 'markBootSuccess').mockImplementationOnce(() => {
    throw new DOMException('fixture-private-path', 'InvalidStateError');
  });
  try {
    expect(() => reloadDesktopProfile()).not.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      database: 'desktop-profile',
      store: 'other',
      phase: 'boot-success-marker',
      category: 'aborted-or-invalid-state',
      channel: 'other',
    });
  } finally {
    setDesktopIndexedDbFaultReporter(undefined);
    if (original) Object.defineProperty(globalThis, 'location', original);
    else Reflect.deleteProperty(globalThis, 'location');
  }
});
