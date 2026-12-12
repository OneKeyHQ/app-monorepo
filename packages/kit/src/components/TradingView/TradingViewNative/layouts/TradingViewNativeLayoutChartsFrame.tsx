import type { CSSProperties, ReactNode, RefObject } from 'react';

// Fills the place the page gives its charts, as the charts do.
const FRAME_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 0%',
  width: '100%',
  height: '100%',
  minWidth: 0,
  minHeight: 0,
  position: 'relative',
};

// No box of its own: the charts lay out in the frame.
const CHARTS_STYLE: CSSProperties = { display: 'contents' };
// Charts under a cover lay out and draw, but nothing of them shows through
// where the cover is see-through, e.g. between the controls of a picture.
const COVERED_CHARTS_STYLE: CSSProperties = {
  display: 'contents',
  visibility: 'hidden',
};

/**
 * The place of a page's charts: `cover` is drawn in place of them, also
 * while they are away. `chartsRef` is the element that holds only the
 * charts, e.g. to copy their picture from.
 */
export function TradingViewNativeLayoutChartsFrame({
  chartsRef,
  children,
  cover,
}: {
  chartsRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  cover: ReactNode;
}) {
  return (
    <div style={FRAME_STYLE}>
      <div ref={chartsRef} style={cover ? COVERED_CHARTS_STYLE : CHARTS_STYLE}>
        {children}
      </div>
      {cover}
    </div>
  );
}
