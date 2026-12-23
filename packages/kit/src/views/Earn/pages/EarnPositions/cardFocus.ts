import { useCallback, useEffect, useRef, useState } from 'react';

// The gap between the cards ($4): a card scrolled to keeps it above
export const CARD_SCROLL_MARGIN_TOP = 16;
// The card's header lights up a step for about 2.4 s in all (D383): 150 ms
// in, held until here, then 450 ms back (GroupRow's quick and slow eases)
export const HEADER_FLASH_MS = 1950;
// A shut group opens over 250 ms (getListHeightTransition): the scroll to it
// waits for the room its cards take
export const OPEN_FOLD_MS = 260;
// A request from another page waits this long for its cards to load
const FOCUS_REQUEST_TTL_MS = 10_000;

const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * The headers My portfolio lights (D383, D173), shared by the web and the
 * apps' ways to a card. One way runs at a time: starting one stops the last
 * and darkens its headers, as leaving the page does
 */
export function useCardFlash() {
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(NO_KEYS);
  const stopRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopRef.current?.(), []);
  const beginRun = useCallback(() => {
    stopRef.current?.();
    stopRef.current = undefined;
    setFlashKeys(NO_KEYS);
  }, []);
  // What stops the way just started
  const setRunStop = useCallback((stop: () => void) => {
    stopRef.current = stop;
  }, []);
  // Lit for HEADER_FLASH_MS; the returned stop clears the timer
  const lightCards = useCallback((keys: string[]) => {
    setFlashKeys(new Set(keys));
    const timer = setTimeout(() => setFlashKeys(NO_KEYS), HEADER_FLASH_MS);
    return () => clearTimeout(timer);
  }, []);
  // A card that has just come in (a first deposit landing, D173): its header
  // lights up once where it is, the page left where the user has it
  const flashCards = useCallback(
    (keys: string[]) => {
      if (!keys.length) {
        return false;
      }
      beginRun();
      let stopLight: (() => void) | undefined;
      // A frame after the card is drawn, so its header eases in from its own
      // color rather than showing up lit
      const frame = requestAnimationFrame(() => {
        stopLight = lightCards(keys);
      });
      setRunStop(() => {
        cancelAnimationFrame(frame);
        stopLight?.();
      });
      return true;
    },
    [beginRun, lightCards, setRunStop],
  );
  return { flashKeys, beginRun, setRunStop, lightCards, flashCards };
}

/**
 * Runs a request another page made (the home's split, a Your loans card)
 * once its cards are in: `run` says whether it found them. A request older
 * than its time is dropped, and each runs once
 */
export function useFocusRequestOnce<T extends { at: number }>(
  request: T | undefined,
  run: (request: T) => boolean,
) {
  const doneAtRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !request ||
      doneAtRef.current === request.at ||
      Date.now() - request.at > FOCUS_REQUEST_TTL_MS
    ) {
      return;
    }
    if (run(request)) {
      doneAtRef.current = request.at;
    }
  }, [request, run]);
}
