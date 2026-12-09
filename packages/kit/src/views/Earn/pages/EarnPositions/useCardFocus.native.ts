import { useCallback, useRef } from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import { useScrollView } from '@onekeyhq/components';

import {
  CARD_SCROLL_MARGIN_TOP,
  OPEN_FOLD_MS,
  useCardFlash,
} from './cardFocus';

import type { ViewInstance } from 'react-native';

export { HEADER_FLASH_MS, useFocusRequestOnce } from './cardFocus';

// An animated scrollTo brings the card up in about this long; its header
// lights once it is there
const SCROLL_SETTLE_MS = 450;

/**
 * My portfolio's way to a card on the apps (P152, P160; acceptance 9): the
 * web hook's contract without the DOM. Opens the cards, scrolls the page's
 * ScrollView so the first sits at the top with the cards' gap above it, and
 * lights its header once the scroll has played; at once under reduced
 * motion. A card that can't be measured still flashes where it is
 */
export function useCardFocus({
  isOpen,
  open,
}: {
  isOpen: (key: string) => boolean;
  open: (key: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  // The page's ScrollView, which the groups sit in
  const { scrollViewRef } = useScrollView();
  const anchorsRef = useRef(new Map<string, ViewInstance>());
  const { flashKeys, beginRun, setRunStop, lightCards, flashCards } =
    useCardFlash();

  const registerAnchor = useCallback(
    (key: string, node: HTMLElement | null) => {
      // GroupRow hands its view over under the web hook's type
      const view = node as unknown as ViewInstance | null;
      if (view) {
        anchorsRef.current.set(key, view);
      } else {
        anchorsRef.current.delete(key);
      }
    },
    [],
  );

  const scrollToCards = useCallback(
    (keys: string[]) => {
      const anchor = keys.length ? anchorsRef.current.get(keys[0]) : undefined;
      const scroller = scrollViewRef.current;
      const scrollHost = scroller?.getNativeScrollRef?.();
      if (!anchor || !scroller || !scrollHost) {
        return false;
      }
      beginRun();
      // A shut card opens first: its own cards are the room the page needs
      // to bring it to the top
      const waitsForFold = !reduceMotion && keys.some((key) => !isOpen(key));
      keys.forEach((key) => open(key));
      let isStopped = false;
      let settleTimer: ReturnType<typeof setTimeout> | undefined;
      let stopLight: (() => void) | undefined;
      const light = () => {
        if (!isStopped) {
          stopLight = lightCards(keys);
        }
      };
      const scroll = () => {
        // The card as it is now: opening the cards can mount it again
        const target = anchorsRef.current.get(keys[0]);
        if (!target) {
          light();
          return;
        }
        // Fabric measures against the ScrollView's content, its scroll left
        // out, so y is already the offset to scroll to
        target.measureLayout(
          scrollHost,
          (_x, y) => {
            if (isStopped) {
              return;
            }
            scroller.scrollTo({
              y: Math.max(y - CARD_SCROLL_MARGIN_TOP, 0),
              animated: !reduceMotion,
            });
            settleTimer = setTimeout(
              light,
              reduceMotion ? 0 : SCROLL_SETTLE_MS,
            );
          },
          light,
        );
      };
      const foldTimer = waitsForFold
        ? setTimeout(scroll, OPEN_FOLD_MS)
        : undefined;
      if (!waitsForFold) {
        scroll();
      }
      setRunStop(() => {
        isStopped = true;
        clearTimeout(foldTimer);
        clearTimeout(settleTimer);
        stopLight?.();
      });
      return true;
    },
    [
      beginRun,
      isOpen,
      lightCards,
      open,
      reduceMotion,
      scrollViewRef,
      setRunStop,
    ],
  );

  return { flashKeys, registerAnchor, scrollToCards, flashCards };
}
