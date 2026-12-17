import { useEffect, useState } from 'react';

import { Image } from 'react-native';

import { useIsTabletWindow } from '@onekeyhq/components';

const FRAME_WIDTH = 360;
const DEFAULT_RATIO = 3;
// Bounds for images uploaded in an unusual shape.
const MIN_RATIO = 16 / 9;
const MAX_RATIO = 3;

const measuredRatios = new Map<string, number>();

function measureRatio(src: string) {
  return new Promise<number>((resolve) => {
    const known = measuredRatios.get(src);
    if (known !== undefined) {
      resolve(known);
      return;
    }
    Image.getSize(
      src,
      (width, height) => {
        const ratio = width > 0 && height > 0 ? width / height : DEFAULT_RATIO;
        measuredRatios.set(src, ratio);
        resolve(ratio);
      },
      () => resolve(DEFAULT_RATIO),
    );
  });
}

function getFrame(ratios: number[]) {
  // One height for every slide, or the page below would jump on each turn.
  const tallest = ratios.length ? Math.min(...ratios) : DEFAULT_RATIO;
  const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, tallest));
  return { width: FRAME_WIDTH, height: Math.round(FRAME_WIDTH / ratio) };
}

/**
 * Size of the Discovery banner on a tablet, where the breakpoints stretched it
 * across the page and cropped the images. Other windows get no frame and keep
 * their own sizing.
 */
export function useBannerFrame(urls: string[]) {
  const isTabletWindow = useIsTabletWindow();
  const key = urls.join('\n');
  const [measured, setMeasured] = useState<{ key: string; ratios: number[] }>();

  const knownRatios = urls
    .map((src) => measuredRatios.get(src))
    .filter((ratio) => ratio !== undefined);
  const areAllKnown = knownRatios.length === urls.length;

  useEffect(() => {
    if (!isTabletWindow || areAllKnown) return undefined;
    let isActive = true;
    void Promise.all(key.split('\n').map(measureRatio)).then((ratios) => {
      if (isActive) setMeasured({ key, ratios });
    });
    return () => {
      isActive = false;
    };
  }, [areAllKnown, isTabletWindow, key]);

  if (!isTabletWindow) return { isMeasuring: false, frame: undefined };
  if (areAllKnown) return { isMeasuring: false, frame: getFrame(knownRatios) };
  if (measured?.key === key) {
    return { isMeasuring: false, frame: getFrame(measured.ratios) };
  }
  return { isMeasuring: true, frame: getFrame([]) };
}
