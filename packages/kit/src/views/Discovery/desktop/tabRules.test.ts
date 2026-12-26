import {
  IDLE_MS,
  isBlankStart,
  settle,
  shownOrder,
  siteOf,
  sweep,
} from './tabRules';

import type { ITabNotes } from './tabRules';
import type { IWebTab } from '../types';

const tab = (id: string, url: string, more: Partial<IWebTab> = {}) =>
  ({ id, url, title: id, ...more }) as IWebTab;
const NONE: ITabNotes = { order: [], openers: {}, openedAt: {}, pinnedAt: {} };
const A = tab('a', 'https://app.aave.com/');
const B = tab('b', 'https://lido.fi/');
const C = tab('c', 'https://snapshot.org/');
const known = settle([A, B, C], NONE);

describe('siteOf', () => {
  it.each([
    ['https://app.ether.fi/stake', 'ether.fi'],
    ['https://www.ether.fi', 'ether.fi'],
    ['https://one.vercel.app/', 'one.vercel.app'],
    ['http://127.0.0.1:8080', '127.0.0.1'],
    ['not an address', ''],
  ])('%s is %s', (url, site) => expect(siteOf(url)).toBe(site));
});

describe('settle', () => {
  it('takes the saved list as it comes the first time', () => {
    expect(known.order).toEqual(['a', 'b', 'c']);
    expect(known.twins).toEqual([]);
  });

  it('puts what links open after their tab, in the order clicked', () => {
    const one = tab('one', 'https://one.org/');
    const two = tab('two', 'https://two.org/');
    const first = settle([A, B, C, one], known, 'a');
    const second = settle([A, B, C, one, two], first, 'a');
    expect(second.order).toEqual(['a', 'one', 'two', 'b', 'c']);
  });

  it('puts any other at the end', () => {
    const one = tab('one', 'https://one.org/');
    expect(settle([A, B, C, one], known).order).toEqual(['a', 'b', 'c', 'one']);
  });

  it('goes to the tab a site is already in', () => {
    const again = tab('again', 'https://app.aave.com');
    const { order, twins } = settle([A, B, C, again], known);
    expect(twins).toEqual([{ id: 'again', twin: 'a' }]);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('gives another page of an open site its own tab', () => {
    const page = tab('page', 'https://app.aave.com/reserve?asset=1');
    const { order, twins } = settle([A, B, C, page], known);
    expect(twins).toEqual([]);
    expect(order).toEqual(['a', 'b', 'c', 'page']);
  });

  it('never folds a link clicked on a site into another tab', () => {
    const again = tab('again', 'https://lido.fi/');
    const { order, twins } = settle([A, B, C, again], known, 'a');
    expect(twins).toEqual([]);
    expect(order).toEqual(['a', 'again', 'b', 'c']);
  });

  it('keeps the address a tab was pinned at, and forgets closed tabs', () => {
    const pinned = settle([{ ...A, isPinned: true }, B, C], known);
    const moved = { ...A, isPinned: true, url: 'https://app.aave.com/other' };
    const next = settle([moved, C], pinned);
    expect(next.pinnedAt).toEqual({ a: 'https://app.aave.com/' });
    expect(next.order).toEqual(['a', 'c']);
    expect(next.openedAt).not.toHaveProperty('b');
    expect(settle([A, C], next).pinnedAt).toEqual({});
  });
});

describe('shownOrder', () => {
  it('shows what is not remembered yet at the end', () => {
    expect(shownOrder([C, B, A], ['a', 'gone', 'c'])).toEqual(['a', 'c', 'b']);
  });
});

describe('sweep', () => {
  const now = IDLE_MS * 3;
  const seenAt = { a: 0, b: 0, c: now - IDLE_MS };

  it('closes what was not looked at for 12 hours', () => {
    expect(sweep([A, B, C], seenAt, now, {}).idle).toEqual(['a', 'b']);
  });

  it('leaves the pinned one and the open one', () => {
    const tabs = [{ ...A, isPinned: true }, B, C];
    expect(sweep(tabs, seenAt, now, { active: 'b' }).idle).toEqual([]);
  });

  it('counts the one on screen, and one never seen, from now', () => {
    const { seen, idle } = sweep([A, B], { a: 0 }, now, { inView: 'a' });
    expect(seen).toEqual({ a: now, b: now });
    expect(idle).toEqual([]);
  });
});

describe('isBlankStart', () => {
  it('is a start tab with nothing opened in it', () => {
    expect(isBlankStart(tab('s', '', { type: 'home' }))).toBe(true);
    expect(isBlankStart(tab('s', B.url, { type: 'home' }))).toBe(false);
    expect(isBlankStart(undefined)).toBe(false);
  });
});
