// PROTO(wide-sidebar) — something to scroll under the top bar while it is being settled (12-22). Plain numbered blocks, on
// purpose nothing like the app: no circles and lines, which read as loading, and no words or amounts, which read as real.
// The numbers say how far the page has moved. Pages.tsx draws the pages themselves (SHOW_CONTENT).
import type { UIEvent } from 'react';

import { SizableText } from '@onekeyhq/components';

import { Glyph } from './Glyph';

// One group: a tall block, a pair, three low ones. Three groups are about two windows.
const GROUP = ['tall', 'half', 'half', 'low', 'low', 'low'] as const;
const BLOCKS = [...GROUP, ...GROUP, ...GROUP].map((size, index) => ({
  size,
  number: index + 1,
}));

// The bar shows its line once the page has moved. An attribute, so scrolling never re-renders.
const onScroll = ({ currentTarget: el }: UIEvent<HTMLDivElement>) => {
  el.parentElement?.toggleAttribute('data-scrolled', el.scrollTop > 0);
};

export function Placeholder({
  link,
}: {
  // The one thing here that works: it opens a page one level in, to see the bar there.
  link?: { label: string; onPress: () => void };
}) {
  return (
    <div className="ws-scroll" onScroll={onScroll}>
      <div className="ws-blocks">
        {link ? (
          <button type="button" onClick={link.onPress}>
            <SizableText size="$bodyMdMedium" color="$text" userSelect="none">
              {link.label}
            </SizableText>
            <Glyph name="chevronRight" />
          </button>
        ) : null}
        {BLOCKS.map(({ size, number }) => (
          <div key={number} data-size={size} aria-hidden>
            <SizableText size="$bodySm" color="$textDisabled">
              {number}
            </SizableText>
          </div>
        ))}
      </div>
    </div>
  );
}
