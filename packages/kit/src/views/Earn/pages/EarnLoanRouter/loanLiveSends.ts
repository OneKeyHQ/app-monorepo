// A Loans send its wallet may still sign, from before its claim is written
// until its confirm settles: no window may dismiss that claim as abandoned.
// A shared Web Lock tells other web tabs, windows and extension pages, and
// goes away with the page that holds it
const LIVE_SEND_LOCK_PREFIX = 'onekey-earn-loan-live-send:';
const liveSends = new Map<string, number>();

const lockName = (scope: string) => `${LIVE_SEND_LOCK_PREFIX}${scope}`;

export async function holdLoanSend(scope: string): Promise<() => void> {
  liveSends.set(scope, (liveSends.get(scope) ?? 0) + 1);
  let unlock: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    unlock = () => resolve();
  });
  const locks = globalThis.navigator?.locks;
  if (locks) {
    await new Promise<void>((granted) => {
      void locks
        .request(lockName(scope), { mode: 'shared' }, () => {
          granted();
          return held;
        })
        // This runtime's own record still covers its windows
        .catch(() => granted());
    });
  }
  let isHeld = true;
  return () => {
    if (!isHeld) return;
    isHeld = false;
    unlock();
    const count = (liveSends.get(scope) ?? 1) - 1;
    if (count > 0) liveSends.set(scope, count);
    else liveSends.delete(scope);
  };
}

export async function isLoanSendLive(scope: string) {
  if (liveSends.has(scope)) return true;
  const locks = globalThis.navigator?.locks;
  if (!locks) return false;
  try {
    const { held } = await locks.query();
    return Boolean(held?.some((lock) => lock.name === lockName(scope)));
  } catch {
    // Without a snapshot only this runtime's sends are known
    return false;
  }
}
