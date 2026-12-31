// cspell:ignore cmdk
// The keyboard, which stays in the search: up and down a column, between the two, Home and End, folding a wallet, and
// copying the address of the account in hand.
import { useEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent, RefObject } from 'react';

import { shutKey } from './People';
import { isNone } from './useHand';
import { isDragging } from './useReorder';

import type { IHome } from './types';
import type { IFold } from './useFold';
import type { IHand } from './useHand';
import type { IPlace } from './usePlace';

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

export function useKeyboard({
  root,
  hand,
  fold,
  place,
  home,
  homeIds,
  query,
  show,
}: {
  root: RefObject<HTMLDivElement | null>;
  hand: IHand;
  fold: IFold;
  place: IPlace;
  // The one on show.
  home?: IHome;
  // The places on the left, in the order they are in.
  homeIds: string[];
  query: string;
  show: (homeId: string) => void;
}) {
  const { side, setSide, at, free, take, put } = hand;
  const { groups } = place;

  // The search keeps the keyboard, so it says to a screen reader where that is. The list's own field is one row behind when it
  // is told which one it is on, and knows nothing of the wallets.
  const homeId = home?.id;
  useEffect(() => {
    const later = requestAnimationFrame(() => {
      const field = root.current?.querySelector('input');
      const isOnLeft = side === 'wallets' && !query;
      const list = root.current?.querySelector(
        isOnLeft ? '[data-wallets]' : '[data-people]',
      );
      const row = list?.querySelector(
        isOnLeft
          ? '[data-wallet][aria-selected="true"]'
          : `[cmdk-item][data-value="${at}"]`,
      );
      field?.setAttribute('aria-controls', list?.id ?? '');
      field?.setAttribute('aria-activedescendant', row?.id ?? '');
    });
    return () => cancelAnimationFrame(later);
  }, [root, at, side, query, homeId]);

  const byKeys = useRef(false);
  // By the arrows the list scrolls to the row that was in hand before, one behind.
  useEffect(() => {
    if (!byKeys.current) return;
    root.current
      ?.querySelector(`[cmdk-item][data-value="${at}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [root, at]);

  // Where it is, is shown once it is used to go somewhere (accountCss.ts); typing is not that.
  const showWhere = (event: KeyboardEvent) => {
    const { key } = event;
    if (event.metaKey || event.ctrlKey) return;
    if (
      /^Arrow(Up|Down)$/.test(key) ||
      (!query && /^(Arrow|Home|End)/.test(key))
    )
      root.current?.setAttribute('data-keys', '');
    else if (key.length === 1 || key === 'Backspace')
      root.current?.removeAttribute('data-keys');
  };

  const copyAddress = (event: KeyboardEvent) => {
    const field = event.target as HTMLInputElement;
    const isCopy =
      event.key.toLowerCase() === 'c' &&
      field.selectionStart === field.selectionEnd;
    if (!isCopy || (side === 'wallets' && !query)) return;
    const group = groups?.find(({ people }) =>
      people.some(({ key }) => key === at),
    );
    const person = group?.people.find(({ key }) => key === at);
    if (!group || !person) return;
    event.preventDefault();
    event.stopPropagation();
    place.ask({ group, person });
  };

  const onLeft = (event: KeyboardEvent, first: string) => {
    const step = STEPS[event.key];
    if (step) {
      event.preventDefault();
      const next = homeIds[homeIds.indexOf(homeId ?? '') + step];
      if (next) show(next);
    } else if (['ArrowRight', 'Enter'].includes(event.key) && first) {
      event.preventDefault();
      put(first);
    }
  };

  // → opens the wallet in hand, ← closes it, or leaves for its place on the left.
  const onRight = (event: KeyboardEvent, first: string) => {
    const { key } = event;
    const line = groups?.find((group) => shutKey(group) === at);
    if (STEPS[key] && isNone(at)) {
      event.preventDefault();
      if (first) put(first);
    } else if (
      line &&
      ((key === 'ArrowRight' && !fold.isOpen(line)) ||
        (key === 'ArrowLeft' && fold.isOpen(line)))
    ) {
      event.preventDefault();
      fold.turn(line);
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      setSide('wallets');
      free();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    byKeys.current = true;
    showWhere(event);
    if (event.metaKey || event.ctrlKey) {
      copyAddress(event);
      return;
    }
    event.stopPropagation();
    // What is found is the list's own to go through.
    if (query || !home) return;
    const people = home.wallets
      .filter((group) => !home.isDevice || fold.isOpen(group))
      .flatMap((group) => group.people);
    const end = { Home: people[0], End: people.at(-1) }[event.key];
    if (end) {
      event.preventDefault();
      put(end.key);
      return;
    }
    // Where it starts: the account in use, else the first there is, else a hidden wallet's line.
    const first =
      (people.find((person) => person.current) ?? people[0])?.key ??
      (home.wallets[0] ? shutKey(home.wallets[0]) : '');
    if (side === 'wallets') onLeft(event, first);
    else onRight(event, first);
  };

  // The list comes up, or is moved by the arrows, under a pointer at rest, which has not taken anything.
  const onPointerMoveCapture = (event: PointerEvent) => {
    // One being carried is not over the others.
    if (isDragging()) {
      event.stopPropagation();
      return;
    }
    if (event.movementX || event.movementY) {
      if ((event.target as Element).closest('[cmdk-item]')) take();
      byKeys.current = false;
      root.current?.removeAttribute('data-keys');
    } else if (byKeys.current) event.stopPropagation();
  };
  return { onKeyDown, onPointerMoveCapture };
}
