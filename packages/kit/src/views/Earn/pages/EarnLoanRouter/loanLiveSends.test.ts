import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { holdLoanSend, isLoanSendLive } from './loanLiveSends';

const LOCK_PREFIX = 'onekey-earn-loan-live-send:';
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

// Web Locks as the browser shares them: `otherPages` are held elsewhere
function installLocks({
  otherPages = [],
  refuse = false,
}: { otherPages?: string[]; refuse?: boolean } = {}) {
  const held = [...otherPages];
  const locks = {
    request: jest.fn(
      async (
        name: string,
        _options: LockOptions,
        callback: () => Promise<void>,
      ) => {
        if (refuse) throw new OneKeyLocalError('The request is not allowed');
        held.push(name);
        try {
          return await callback();
        } finally {
          held.splice(held.indexOf(name), 1);
        }
      },
    ),
    query: jest.fn(async () => {
      if (refuse) throw new OneKeyLocalError('The request is not allowed');
      return { held: held.map((name) => ({ name, mode: 'shared' as const })) };
    }),
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks: locks as unknown as LockManager },
  });
  return { locks, held };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  if (realNavigator)
    Object.defineProperty(globalThis, 'navigator', realNavigator);
  else Reflect.deleteProperty(globalThis, 'navigator');
});

it('counts a send live in this runtime until each hold is let go', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {},
  });
  const first = await holdLoanSend('runtime-scope');
  const second = await holdLoanSend('runtime-scope');
  await expect(isLoanSendLive('runtime-scope')).resolves.toBe(true);
  await expect(isLoanSendLive('other-scope')).resolves.toBe(false);
  first();
  // Letting go twice changes nothing
  first();
  await expect(isLoanSendLive('runtime-scope')).resolves.toBe(true);
  second();
  await expect(isLoanSendLive('runtime-scope')).resolves.toBe(false);
});

it('sees a send another page holds through its Web Lock', async () => {
  installLocks({ otherPages: [`${LOCK_PREFIX}tab-scope`] });
  await expect(isLoanSendLive('tab-scope')).resolves.toBe(true);
  await expect(isLoanSendLive('free-scope')).resolves.toBe(false);
});

it('holds a shared Web Lock for other pages while its send is live', async () => {
  const { locks, held } = installLocks();
  const release = await holdLoanSend('shared-scope');
  expect(locks.request).toHaveBeenCalledWith(
    `${LOCK_PREFIX}shared-scope`,
    { mode: 'shared' },
    expect.any(Function),
  );
  expect(held).toEqual([`${LOCK_PREFIX}shared-scope`]);
  release();
  await settle();
  expect(held).toEqual([]);
  await expect(isLoanSendLive('shared-scope')).resolves.toBe(false);
});

it('still knows its own send when Web Locks are refused', async () => {
  installLocks({ refuse: true });
  const release = await holdLoanSend('refused-scope');
  await expect(isLoanSendLive('refused-scope')).resolves.toBe(true);
  await expect(isLoanSendLive('unseen-scope')).resolves.toBe(false);
  release();
  await expect(isLoanSendLive('refused-scope')).resolves.toBe(false);
});
