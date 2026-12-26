// The rules of the browser's tabs, with none of the browser in them:
//   - A tab never moves while it is used. Its place is set when it shows up and only a drag changes it.
//   - A tab opened by a link goes after the tab it came from and what that one opened before, so links open in the order
//     they were clicked. Any other goes to the end.
//   - A site opened again goes to the tab it is already in, unless another page of it is asked for.
//   - A pinned tab stays, and can go back to the address it was pinned at.
//   - A tab not pinned and not looked at for 12 hours closes.
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

// What is remembered of the tabs besides the app's own list.
export type ITabNotes = {
  order: string[];
  // Which tab a tab was opened from by a link.
  openers: Record<string, string>;
  // The address each tab was opened with.
  openedAt: Record<string, string>;
  pinnedAt: Record<string, string>;
};
type ITwin = { id: string; twin: string };

export const IDLE_MS = 12 * 60 * 60 * 1000;

// A start tab nothing has been opened in yet.
export const isBlankStart = (tab?: IWebTab) => tab?.type === 'home' && !tab.url;
// The app drops a trailing slash when it loads an address.
export const sameUrl = (a: string, b: string) =>
  a.replace(/\/$/, '') === b.replace(/\/$/, '');

// Hosts that give every site a subdomain of its own.
const SHARED_HOSTS = new Set([
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'github.io',
  'web.app',
  'firebaseapp.com',
  'eth.limo',
  'eth.link',
  'on-fleek.app',
]);
const urlOf = (url: string) => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};
// What an address says of a site: who it is, for the app and for you.
export const partsOf = (url: string) => {
  const { origin = '', host = url } = urlOf(url) ?? {};
  return { origin, host };
};
// The site an address belongs to: its domain without subdomains, so app.ether.fi and www.ether.fi, where it redirects, are
// one site.
export const siteOf = (url: string) => {
  const host = urlOf(url)?.hostname.replace(/^www\./, '') ?? '';
  if (!host.includes('.') || /^[\d.]+$/.test(host)) return host;
  const labels = host.split('.');
  const base = labels.slice(-2).join('.');
  return SHARED_HOSTS.has(base) ? labels.slice(-3).join('.') : base;
};
const isFrontPage = (url: string) => {
  const { pathname, search, hash } = urlOf(url) ?? {};
  return `${pathname ?? ''}${search ?? ''}${hash ?? ''}` === '/';
};

// The place after a tab and what was opened from it.
const afterRelated = (
  order: string[],
  from: string,
  openers: Record<string, string>,
) => {
  let at = order.indexOf(from);
  while (at + 1 < order.length && openers[order[at + 1]] === from) at += 1;
  return at + 1;
};

const keep = (
  notes: Record<string, string>,
  isKept: (id: string, value: string) => boolean,
) =>
  Object.fromEntries(
    Object.entries(notes).filter(([id, value]) => isKept(id, value)),
  );

// The order to show, for whoever only shows it: the one remembered, and after it what is not in there yet.
export function shownOrder(tabs: IWebTab[], order: string[]) {
  const open = new Set(tabs.map(({ id }) => id));
  const known = new Set(order);
  return [
    ...order.filter((id) => open.has(id)),
    ...tabs.flatMap(({ id }) => (known.has(id) ? [] : id)),
  ];
}

// The notes brought up to the tabs that are open now, blank start tabs left out. `from` is the site you were on when they
// changed; none when something else than a link on it opened them. `twins` are tabs that are not to be: the site has one.
export function settle(
  tabs: IWebTab[],
  notes: ITabNotes,
  from?: string,
): ITabNotes & { twins: ITwin[] } {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const order = notes.order.filter((id) => byId.has(id));
  const known = new Set(order);
  const arrivals = tabs.filter(({ id }) => !known.has(id));
  // Nothing remembered: the first start, or every tab replaced. The list is taken as it comes.
  const isFirst = order.length === 0;
  const openers = { ...notes.openers };
  const twins: ITwin[] = [];
  arrivals.forEach((tab) => {
    const { id, url } = tab;
    const opener =
      !isFirst && from && from !== id && known.has(from) && !tab.isPinned
        ? from
        : undefined;
    const site = siteOf(url);
    const isIts = (other: IWebTab) =>
      isFrontPage(url) ||
      sameUrl(url, other.url) ||
      sameUrl(url, notes.openedAt[other.id] ?? '');
    const twin =
      !isFirst && !opener && arrivals.length === 1 && site
        ? tabs.find(
            (other) =>
              known.has(other.id) && siteOf(other.url) === site && isIts(other),
          )
        : undefined;
    if (twin) {
      twins.push({ id, twin: twin.id });
      return;
    }
    if (opener) {
      order.splice(afterRelated(order, opener, openers), 0, id);
      openers[id] = opener;
    } else {
      order.push(id);
    }
    known.add(id);
  });
  const isOpen = (id: string) => known.has(id);
  const openedAt = keep(notes.openedAt, isOpen);
  const pinnedAt: Record<string, string> = {};
  order.forEach((id) => {
    const tab = byId.get(id);
    if (!tab) return;
    openedAt[id] ??= tab.url;
    if (tab.isPinned) pinnedAt[id] = notes.pinnedAt[id] ?? tab.url;
  });
  return {
    order,
    openers: keep(openers, (id, opener) => isOpen(id) && isOpen(opener)),
    openedAt,
    pinnedAt,
    twins,
  };
}

// When each tab was last looked at, up to now, and which have been left alone too long. One never seen starts counting
// now; the one on screen counts from when it is left.
export function sweep(
  tabs: IWebTab[],
  seenAt: Record<string, number>,
  now: number,
  { inView, active }: { inView?: string; active?: string | null },
) {
  const seen: Record<string, number> = {};
  const idle: string[] = [];
  tabs.forEach(({ id, isPinned }) => {
    seen[id] = id === inView ? now : (seenAt[id] ?? now);
    if (!isPinned && id !== active && now - seen[id] > IDLE_MS) idle.push(id);
  });
  return { seen, idle };
}
