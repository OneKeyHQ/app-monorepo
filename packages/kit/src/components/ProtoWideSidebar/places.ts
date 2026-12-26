// PROTO(wide-sidebar) — which sidebar row a page belongs to (12-22): an opened page belongs to the row it was opened
// from, whatever tab the app keeps it in. That row stays lit, back returns there, and so does pressing the row later;
// pressing the lit row goes to its first page. The app files token pages under Market, so today one opened from Wallet
// lights Market and backs out into it.
import { useCallback, useLayoutEffect, useState } from 'react';

import { StackActions } from '@react-navigation/native';

import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

type IProps = Pick<BottomTabBarProps, 'state' | 'navigation'>;
export type IPlaceRoute = IProps['state']['routes'][number];

// The page opened on top of a tab's first page, if any.
export const openedOn = (route?: IPlaceRoute) => {
  const nested = route?.state;
  const index = nested?.index ?? (nested ? nested.routes.length - 1 : 0);
  return index > 0 ? nested?.routes[index] : undefined;
};

type IPlace = {
  tab: string;
  opened?: string;
  // The row this page belongs to.
  owner: string;
  // Opened pages by route key, and the tab each row was last seen in.
  owners: Record<string, string>;
  lastTab: Record<string, string>;
  // The next tab change is a row being pressed, not a page being opened.
  pressed?: boolean;
  // Some entries switch the tab first and open the page a moment later.
  cameFrom?: { owner: string; at: number };
  // The page was left with back: where to return.
  leaveTo?: string;
};
const SWITCH_THEN_OPEN_MS = 1000;

function follow(last: IPlace, tab: string, opened?: string): IPlace {
  const moved = last.tab !== tab;
  const owners = { ...last.owners };
  let owner = tab;
  let cameFrom: IPlace['cameFrom'];
  let leaveTo: string | undefined;
  if (opened) {
    if (moved && !last.pressed) {
      owner = last.owner;
    } else if (owners[opened]) {
      owner = owners[opened];
    } else if (!moved) {
      const from = last.cameFrom;
      const recent = from && performance.now() - from.at < SWITCH_THEN_OPEN_MS;
      owner = recent ? from.owner : last.owner;
    }
    owners[opened] = owner;
  } else if (moved) {
    cameFrom = last.pressed
      ? undefined
      : { owner: last.owner, at: performance.now() };
  } else if (last.opened && last.owner !== tab) {
    leaveTo = last.owner;
    owner = last.owner;
  }
  return {
    tab,
    opened,
    owner,
    owners,
    lastTab: { ...last.lastTab, [owner]: tab },
    cameFrom,
    leaveTo,
  };
}

export function usePlaces({ state, navigation }: IProps) {
  const route = state.routes[state.index];
  const tab = route.name;
  const opened = openedOn(route)?.key;
  const [saved, setPlace] = useState<IPlace>(() => ({
    tab,
    opened,
    owner: tab,
    owners: opened ? { [opened]: tab } : {},
    lastTab: { [tab]: tab },
  }));
  let place = saved;
  if (saved.tab !== tab || saved.opened !== opened) {
    place = follow(saved, tab, opened);
    setPlace(place);
  }

  const go = useCallback(
    (name: string) => {
      setPlace((last) =>
        last.tab === name ? last : { ...last, pressed: true },
      );
      navigation.navigate(name);
    },
    [navigation],
  );
  // Before paint, so the tab the page was kept in never shows.
  useLayoutEffect(() => {
    if (place.leaveTo) go(place.leaveTo);
  }, [go, place.leaveTo]);

  const toFirstPage = useCallback(
    (name: string) => {
      const target = state.routes.find((item) => item.name === name);
      if (!target?.state?.key || !openedOn(target)) return;
      navigation.dispatch({
        ...StackActions.popToTop(),
        target: target.state.key,
      });
    },
    [navigation, state.routes],
  );

  // Pressing a row. Returns whether the app still has to switch to that row's tab.
  const press = useCallback(
    (name: string) => {
      if (place.owner === name) {
        toFirstPage(name);
        if (tab !== name) toFirstPage(tab);
        document.querySelector('.ws-scroll')?.scrollTo({ top: 0 });
        return false;
      }
      const keptIn = place.lastTab[name];
      const keyIn = (tabName: string) =>
        openedOn(state.routes.find((item) => item.name === tabName))?.key;
      const kept = keptIn && keptIn !== name ? keyIn(keptIn) : undefined;
      if (kept && place.owners[kept] === name) {
        go(keptIn);
        return false;
      }
      // Someone else's page is open in this row's tab: this row starts at its own first page.
      const own = keyIn(name);
      const borrowed = own && (place.owners[own] ?? name) !== name;
      setPlace((last) => ({
        ...last,
        ...(borrowed
          ? { owner: name, owners: { ...last.owners, [own]: name } }
          : undefined),
        pressed: last.tab !== name,
      }));
      if (borrowed) toFirstPage(name);
      return tab !== name;
    },
    [go, place, state.routes, tab, toFirstPage],
  );
  return { owner: place.owner, press };
}
