import { useLayoutEffect, useRef, useState } from 'react';

import type { IElement } from '@onekeyhq/components';

// Keep at least this much room between the navigation and the right actions.
const MIN_GAP_TO_NAVIGATION = 24;
// Bringing the field back needs a little more, so sub-pixel layout rounding
// cannot flip it back and forth.
const EXPAND_HYSTERESIS = 8;

const NAVIGATION_SELECTOR = '[data-testid="Header-Navigation"]';

/**
 * Whether the search field fits between the header navigation and the right
 * actions. While the icon is showing, the field would push the actions left by
 * the difference in width, so that growth must fit too; measuring it that way
 * keeps the result stable after each switch.
 */
export function getSearchFieldFits({
  navigationRight,
  actionsLeft,
  entryWidth,
  fieldWidth,
  showingField,
}: {
  navigationRight: number;
  actionsLeft: number;
  entryWidth: number;
  fieldWidth: number;
  showingField: boolean;
}) {
  if (showingField) {
    return actionsLeft - navigationRight >= MIN_GAP_TO_NAVIGATION;
  }
  const growth = fieldWidth - entryWidth;
  return (
    actionsLeft - growth - navigationRight >=
    MIN_GAP_TO_NAVIGATION + EXPAND_HYSTERESIS
  );
}

/**
 * The header's left and right slots are not width-bound, so long navigation
 * labels (some locales) and a wide connected account (Perps balance, deposit)
 * can meet in the middle. This measures the real room on web and reports
 * whether the field fits; the caller falls back to the icon when it does not.
 */
export function useDappHeaderSearchFit({
  enabled,
  fieldWidth,
}: {
  enabled: boolean;
  fieldWidth: number;
}) {
  const entryRef = useRef<IElement | null>(null);
  const [fits, setFits] = useState(true);
  const showingField = enabled && fits;

  useLayoutEffect(() => {
    const entry = entryRef.current;
    if (
      !enabled ||
      typeof HTMLElement === 'undefined' ||
      !(entry instanceof HTMLElement) ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    const actions = entry.parentElement;
    // The nearest ancestor holding a navigation is this header's own row;
    // every tab keeps a header of its own.
    let header: HTMLElement | null = actions;
    let navigation: Element | null = null;
    while (header && !navigation) {
      navigation = header.querySelector(NAVIGATION_SELECTOR);
      if (!navigation) {
        header = header.parentElement;
      }
    }
    if (!actions || !header || !navigation) {
      return;
    }
    const headerElement = header;
    const navigationElement = navigation;

    const measure = () => {
      // A hidden tab's header measures zero; it is measured again on showing.
      if (!headerElement.offsetWidth) {
        return;
      }
      setFits(
        getSearchFieldFits({
          navigationRight: navigationElement.getBoundingClientRect().right,
          actionsLeft: actions.getBoundingClientRect().left,
          entryWidth: entry.getBoundingClientRect().width,
          fieldWidth,
          showingField,
        }),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(headerElement);
    observer.observe(navigationElement);
    observer.observe(actions);
    return () => observer.disconnect();
  }, [enabled, fieldWidth, showingField]);

  return { entryRef, showField: showingField };
}
