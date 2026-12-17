import { useLayoutEffect, useRef, useState } from 'react';

import type { IElement } from '@onekeyhq/components';

// Keep at least this much room between the navigation and the right actions.
const MIN_GAP_TO_NAVIGATION = 24;
// Extra room the field needs to come back, against sub-pixel rounding.
const EXPAND_HYSTERESIS = 8;
const NAVIGATION_SELECTOR = '[data-testid="Header-Navigation"]';

export function getSearchFieldFits(layout: {
  navigationRight: number;
  actionsLeft: number;
  entryWidth: number;
  fieldWidth: number;
  showingField: boolean;
}) {
  // While the icon shows, the field would also push the actions left by its
  // extra width.
  const growth = layout.showingField
    ? 0
    : layout.fieldWidth - layout.entryWidth + EXPAND_HYSTERESIS;
  return (
    layout.actionsLeft - growth - layout.navigationRight >=
    MIN_GAP_TO_NAVIGATION
  );
}

/**
 * The header's left and right slots are not width-bound, so long navigation
 * labels and a wide connected account can meet in the middle. This measures
 * the real room on web; the caller shows the icon when the field won't fit.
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
      typeof ResizeObserver === 'undefined' ||
      typeof HTMLElement === 'undefined' ||
      !(entry instanceof HTMLElement) ||
      !entry.parentElement
    ) {
      return;
    }
    const actions = entry.parentElement;
    // The nearest ancestor holding a navigation is this tab's own header.
    let header: HTMLElement | null = actions;
    while (header && !header.querySelector(NAVIGATION_SELECTOR)) {
      header = header.parentElement;
    }
    const navigation = header?.querySelector(NAVIGATION_SELECTOR);
    if (!header || !navigation) {
      return;
    }
    const headerElement = header;
    const measure = () => {
      // A hidden tab's header measures zero; it is measured again on showing.
      if (headerElement.offsetWidth) {
        setFits(
          getSearchFieldFits({
            navigationRight: navigation.getBoundingClientRect().right,
            actionsLeft: actions.getBoundingClientRect().left,
            entryWidth: entry.getBoundingClientRect().width,
            fieldWidth,
            showingField,
          }),
        );
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    [headerElement, navigation, actions].forEach((element) =>
      observer.observe(element),
    );
    return () => observer.disconnect();
  }, [enabled, fieldWidth, showingField]);

  return { entryRef, showField: showingField };
}
