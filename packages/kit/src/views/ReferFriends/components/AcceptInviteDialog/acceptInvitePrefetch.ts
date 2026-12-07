import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type {
  IInviteCodeLookupResult,
  IInvitePostConfig,
} from '@onekeyhq/shared/src/referralCode/type';

export type IAcceptInvitePrefetch = {
  lookup: IInviteCodeLookupResult;
  postConfig: IInvitePostConfig | undefined;
};

const UNKNOWN_LOOKUP: IInviteCodeLookupResult = {
  validity: 'unknown',
  profile: null,
};

// Upper bound on each read, measured here: the service bounds a request at
// 3s, but a retry on another route or a slow bridge can stretch that. Past
// it the dialog opens with the generic invite and the default rate; the
// rate hook still picks up a late config.
const READ_WAIT_MS = 3000;
// A landing that never opens the dialog must not leave a stale answer for
// the next link with the same code.
const PREFETCH_TTL_MS = 60_000;

type IPrefetchEntry = {
  promise: Promise<IAcceptInvitePrefetch>;
  ttlTimer?: ReturnType<typeof setTimeout>;
};

const prefetches = new Map<string, IPrefetchEntry>();

async function readWithin<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        try {
          return await read();
        } catch {
          return fallback;
        }
      })(),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), READ_WAIT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function deleteIfCurrent(referralCode: string, entry: IPrefetchEntry) {
  if (prefetches.get(referralCode) === entry) {
    clearTimeout(entry.ttlTimer);
    prefetches.delete(referralCode);
  }
}

function startPrefetch(referralCode: string): IPrefetchEntry {
  const entry: IPrefetchEntry = {
    promise: Promise.all([
      readWithin(
        () =>
          backgroundApiProxy.serviceReferralCode.lookupInviteCode({
            code: referralCode,
          }),
        UNKNOWN_LOOKUP,
      ),
      readWithin(
        () => backgroundApiProxy.serviceReferralCode.getPostConfig(),
        undefined,
      ),
    ]).then(([lookup, postConfig]) => ({ lookup, postConfig })),
  };
  prefetches.set(referralCode, entry);
  void entry.promise.then(() => {
    if (prefetches.get(referralCode) === entry) {
      entry.ttlTimer = setTimeout(
        () => deleteIfCurrent(referralCode, entry),
        PREFETCH_TTL_MS,
      );
    }
  });
  return entry;
}

/**
 * Starts reading what the accept-invite dialog shows above the fold: whether
 * the code is valid, the inviter's public profile and the rebate rate. The
 * landing page calls this while it switches tabs, so by the time the dialog
 * opens it renders its final header at once instead of swapping in the
 * inviter after a placeholder. Never rejects; each read is bounded.
 */
export function prefetchAcceptInvite(
  referralCode: string,
): Promise<IAcceptInvitePrefetch> {
  return (prefetches.get(referralCode) ?? startPrefetch(referralCode)).promise;
}

/** Reads the prefetch (starting it if needed) and drops it from the cache. */
export async function takeAcceptInvitePrefetch(
  referralCode: string,
): Promise<IAcceptInvitePrefetch> {
  const entry = prefetches.get(referralCode) ?? startPrefetch(referralCode);
  try {
    return await entry.promise;
  } finally {
    deleteIfCurrent(referralCode, entry);
  }
}
