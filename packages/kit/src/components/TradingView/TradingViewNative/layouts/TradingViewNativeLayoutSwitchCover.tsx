import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { pick } from 'lodash';

import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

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

// A chart marks the canvases it draws beside its plot, e.g. the price scales
// of compared symbols. Any other canvas is a chart's plot.
const BESIDE_PLOT_SELECTOR = '[data-chart-axis]';

/**
 * Copies the charts in `charts` as they are drawn now, canvases included, or
 * returns null where no chart's plot is there to copy.
 */
export function copyTradingViewNativeChartsPicture(
  charts: HTMLElement | null,
): ITradingViewNativeChartsPicture | null {
  if (!charts) return null;
  const canvases = charts.querySelectorAll('canvas');
  // Nothing drawn in here, e.g. the chart sits in its fullscreen layer.
  if (!canvases.length) return null;
  const copy = charts.cloneNode(true) as HTMLElement;
  // A canvas that cannot be read, or has no memory for its copy, stays blank
  // in the picture.
  let blankCount = 0;
  let plotCount = 0;
  let copyError: unknown;
  copy.querySelectorAll('canvas').forEach((canvas, index) => {
    const source = canvases[index];
    if (!source.width || !source.height) return;
    try {
      const context = canvas.getContext('2d');
      context?.drawImage(source, 0, 0);
      if (context) {
        // A plot the page hides stays hidden in the picture, e.g. a split
        // panel behind a maximized one.
        if (
          !source.matches(BESIDE_PLOT_SELECTOR) &&
          getComputedStyle(source).visibility !== 'hidden'
        ) {
          plotCount += 1;
        }
        return;
      }
    } catch (error) {
      copyError = error;
    }
    blankCount += 1;
  });
  if (blankCount) {
    // Once for the picture, with the kind of error and not its text.
    defaultLogger.app.error.log(
      `[TradingViewNativeLayouts] charts picture incomplete: ${stringUtils.stableStringify(
        {
          blankCount,
          canvasCount: canvases.length,
          error:
            copyError &&
            pick(toPlainErrorObject(copyError), ['name', 'className', 'code']),
        },
      )}`,
    );
  }
  // No plot in the picture, e.g. none could be copied or none has a size
  // yet: it would be empty charts under controls that do nothing, where the
  // loading state says what the page does.
  if (!plotCount) return null;
  // A clone starts at its scroll origin, e.g. a controls row scrolled to its
  // end.
  const scrolled: [index: number, left: number, top: number][] = [];
  charts.querySelectorAll('*').forEach((element, index) => {
    if (element.scrollLeft || element.scrollTop) {
      scrolled.push([index, element.scrollLeft, element.scrollTop]);
    }
  });
  // An icon drawn from another file shows in a clone a frame or two late,
  // once the file is looked up again. The page's own node shows at once, and
  // is free to take once the charts have left the page.
  const icons: [copied: Element, own: Element][] = [];
  const ownIcons = charts.querySelectorAll('svg');
  copy.querySelectorAll('svg').forEach((icon, index) => {
    if (icon.querySelector('use:not([href^="#"])')) {
      icons.push([icon, ownIcons[index]]);
    }
  });
  // Tests and tools address the page's own elements, never their picture.
  const dropTestIds = (root: Element) => {
    root.removeAttribute('data-testid');
    root.querySelectorAll('[data-testid]').forEach((element) => {
      element.removeAttribute('data-testid');
    });
  };
  dropTestIds(copy);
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
      for (const [copied, own] of icons) {
        // Only from charts that are gone, and once: a page still showing the
        // icon keeps it.
        if (copied.isConnected && !own.isConnected) {
          dropTestIds(own);
          copied.replaceWith(own);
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
 * and a loading state over it once the switch takes long. Without a picture,
 * or once it is taken away, the loading state shows at once. It takes every
 * press, so none reaches a chart under it that has yet to draw.
 */
export function TradingViewNativeLayoutSwitchCover({
  onChartsBack,
  picture,
}: {
  /**
   * Called in the commit that brings back the charts under the cover, once
   * they are mounted. A busy page can commit them frames after it was asked.
   */
  onChartsBack?: () => void;
  picture: ITradingViewNativeChartsPicture | null;
}) {
  const pictureRef = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  useLayoutEffect(() => {
    onChartsBack?.();
  }, [onChartsBack]);
  useLayoutEffect(() => {
    const host = pictureRef.current;
    if (host && picture) return picture.show(host);
  }, [picture]);
  useEffect(() => {
    if (!picture) return;
    const timer = setTimeout(() => setIsLong(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [picture]);
  const isLoading = isLong || !picture;
  let loadingOpacity = 0;
  if (isLoading) loadingOpacity = picture ? LOADING_OPACITY : 1;
  return (
    <div style={COVER_STYLE} data-testid="trading-view-native-layout-switch">
      {picture ? <div ref={pictureRef} style={PICTURE_STYLE} /> : null}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: loadingOpacity,
          // Only over a picture: without one nothing else is on screen.
          transition: picture ? `opacity ${LOADING_FADE_MS}ms ease` : undefined,
        }}
      >
        {isLoading ? (
          <TradingViewChartLoadingMask testID="trading-view-native-layout-loading" />
        ) : null}
      </div>
    </div>
  );
}
