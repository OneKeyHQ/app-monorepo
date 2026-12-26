// The app's account window while it is open from the desktop window: what it says of the site in view before anything is
// picked, and whether it was opened at that site. The window itself ends it (WalletDetailsHeader/index.desktop.tsx).
type IOpened = { line?: string; atSite?: boolean };

let now: IOpened | undefined;
const listeners = new Set<() => void>();
const tell = (next?: IOpened) => {
  now = next;
  listeners.forEach((listener) => listener());
};

export const accountWindow = {
  get: () => now,
  opened: (next: IOpened) => tell(next),
  closed: () => tell(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
