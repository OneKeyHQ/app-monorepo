import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { TradingViewChartLoadingMask } from '../../TradingViewChartLoadingMask';

// A switch that takes longer than this, e.g. while the page loads the
// layout's symbol and candles over a slow connection, says so over the
// picture. Most are done sooner and show no loading state at all.
const LOADING_DELAY_MS = 1000;
// The loading state fades in, so one the charts overtake shows as no flash.
const LOADING_FADE_MS = 300;
// The picture stays readable under the loading state, so the page keeps its
// shape until the charts are back.
const LOADING_OPACITY = 0.8;

/** The charts as they were on screen: a copy that no longer changes. */
export interface ITradingViewNativeChartsPicture {
  /** Shows the picture in `host`; the returned function takes it out. */
  show: (host: HTMLElement) => () => void;
}

/**
 * Copies the charts in `charts` as they are drawn now, canvases included, or
 * returns null where there is nothing drawn to copy.
 */
export function copyTradingViewNativeChartsPicture(
  charts: HTMLElement | null,
): ITradingViewNativeChartsPicture | null {
  if (!charts) return null;
  const canvases = charts.querySelectorAll('canvas');
  // Nothing drawn in here, e.g. the chart sits in its fullscreen layer.
  if (!canvases.length) return null;
  const copy = charts.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('canvas').forEach((canvas, index) => {
    const source = canvases[index];
    if (!source.width || !source.height) return;
    try {
      canvas.getContext('2d')?.drawImage(source, 0, 0);
    } catch {
      // A canvas that cannot be read stays blank in the picture.
    }
  });
  // A clone starts at its scroll origin, e.g. a controls row scrolled to its
  // end.
  const scrolled: [index: number, left: number, top: number][] = [];
  charts.querySelectorAll('*').forEach((element, index) => {
    if (element.scrollLeft || element.scrollTop) {
      scrolled.push([index, element.scrollLeft, element.scrollTop]);
    }
  });
  // Tests and tools address the page's own elements, never their picture.
  copy.querySelectorAll('[data-testid]').forEach((element) => {
    element.removeAttribute('data-testid');
  });
  // Nothing in the picture takes focus or is read out.
  copy.setAttribute('inert', '');
  copy.setAttribute('aria-hidden', 'true');
  return {
    show: (host) => {
      host.appendChild(copy);
      const elements = copy.querySelectorAll('*');
      for (const [index, left, top] of scrolled) {
        const element = elements[index];
        if (element) {
          element.scrollLeft = left;
          element.scrollTop = top;
        }
      }
      return () => copy.remove();
    },
  };
}

// Over the charts' place, above the chart controls drawn on top of the
// charts, e.g. the drawing tools.
const COVER_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 7,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

// Lays the copied charts out as the page did. Their layers stay among
// themselves, so the loading state covers all of them alike.
const PICTURE_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 0%',
  minWidth: 0,
  minHeight: 0,
  isolation: 'isolate',
};

/**
 * Stands in for the page's charts while a layout opens: their last picture,
 * and a loading state over it once the switch takes long. Without a picture
 * the loading state shows at once. It takes every press, so none reaches a
 * chart under it that has yet to draw.
 */
export function TradingViewNativeLayoutSwitchCover({
  picture,
}: {
  picture: ITradingViewNativeChartsPicture | null;
}) {
  const pictureRef = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(!picture);
  useLayoutEffect(() => {
    const host = pictureRef.current;
    if (host && picture) return picture.show(host);
  }, [picture]);
  useEffect(() => {
    if (!picture) return;
    const timer = setTimeout(() => setIsLong(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [picture]);
  let loadingOpacity = 0;
  if (isLong) loadingOpacity = picture ? LOADING_OPACITY : 1;
  return (
    <div style={COVER_STYLE} data-testid="trading-view-native-layout-switch">
      {picture ? <div ref={pictureRef} style={PICTURE_STYLE} /> : null}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: loadingOpacity,
          transition: picture ? `opacity ${LOADING_FADE_MS}ms ease` : undefined,
        }}
      >
        {isLong ? (
          <TradingViewChartLoadingMask testID="trading-view-native-layout-loading" />
        ) : null}
      </div>
    </div>
  );
}
