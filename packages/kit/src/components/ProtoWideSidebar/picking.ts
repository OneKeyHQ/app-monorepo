// PROTO(wide-sidebar) — an account window that is open: what it says of a site, and which site it was opened from.
type IPicking = {
  // Said before anything is picked.
  line?: string;
  // Opened at a site: that site, and which of its accounts.
  site?: { origin: string; num: number };
};

let now: IPicking | undefined;
const listeners = new Set<() => void>();
const tell = (next?: IPicking) => {
  now = next;
  listeners.forEach((listener) => listener());
};

export const picking = {
  get: () => now,
  start: (next: IPicking) => tell(next),
  end: () => tell(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
