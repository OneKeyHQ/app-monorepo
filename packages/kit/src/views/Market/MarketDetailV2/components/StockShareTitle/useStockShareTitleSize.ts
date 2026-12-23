import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import type { LayoutChangeEvent } from 'react-native';

/**
 * - full: both prices side by side at the title size.
 * - compact: side by side, one size down.
 * - inline: the newest trade on a single line under the close.
 */
export type IStockShareTitleSize = 'full' | 'compact' | 'inline';

type IMeasuredSize = Exclude<IStockShareTitleSize, 'inline'>;
type ITitlePart = 'container' | 'main' | 'latest';
type IColumnWidths = { main: number; latest: number };

// Steps down before the prices touch what is beside them: a measured width
// arrives a few frames after a window drag moves the edge.
const RESIZE_BUFFER = 24;

const TITLE_PARTS: ITitlePart[] = ['container', 'main', 'latest'];

const createWidths = (): Record<IMeasuredSize, IColumnWidths> => ({
  full: { main: 0, latest: 0 },
  compact: { main: 0, latest: 0 },
});

/**
 * Picks the largest layout that keeps two prices on one row.
 *
 * The room a size needs is only known by rendering it, so it is remembered
 * after stepping down and dropped when `textKey` says the figures changed
 * length.
 */
export function useStockShareTitleSize({
  textKey,
  columnGaps,
}: {
  textKey: string;
  columnGaps: Record<IMeasuredSize, number>;
}) {
  const { full: fullGap, compact: compactGap } = columnGaps;
  const [containerWidth, setContainerWidth] = useState(0);
  const [needed, setNeeded] = useState<{
    textKey: string;
    full: number;
    compact?: number;
  }>();
  let size: IStockShareTitleSize = 'full';
  if (needed?.textKey === textKey && containerWidth < needed.full) {
    size =
      needed.compact !== undefined && containerWidth < needed.compact
        ? 'inline'
        : 'compact';
  }
  const containerRef = useRef(0);
  const widthsRef = useRef(createWidths());
  // The text whose widths made the title step down.
  const reducedKeyRef = useRef<string | undefined>(undefined);

  const handleWidth = useCallback(
    (part: ITitlePart, width: number) => {
      if (reducedKeyRef.current && reducedKeyRef.current !== textKey) {
        // Both columns grow back and report again, one after the other. Wait
        // for the pair instead of adding a new width to an old one.
        reducedKeyRef.current = undefined;
        widthsRef.current = createWidths();
      }
      if (part === 'container') {
        containerRef.current = width;
        setContainerWidth(width);
      }
      if (size === 'inline') {
        return;
      }
      const widths = widthsRef.current[size];
      if (part !== 'container') {
        widths[part] = width;
      }
      if (!containerRef.current || !widths.main || !widths.latest) {
        return;
      }
      const room = widths.main + widths.latest + RESIZE_BUFFER;
      if (size === 'compact') {
        const compact = room + compactGap;
        setNeeded((prev) =>
          prev?.textKey === textKey ? { ...prev, compact } : prev,
        );
        return;
      }
      const full = room + fullGap;
      const isOverflowing = full > containerRef.current;
      reducedKeyRef.current = isOverflowing ? textKey : undefined;
      setNeeded((prev) =>
        isOverflowing
          ? {
              textKey,
              full,
              compact: prev?.textKey === textKey ? prev.compact : undefined,
            }
          : undefined,
      );
    },
    [compactGap, fullGap, size, textKey],
  );
  const handleLayout = useCallback(
    (part: ITitlePart, event: LayoutChangeEvent) =>
      handleWidth(part, event.nativeEvent.layout.width),
    [handleWidth],
  );

  // Layout events arrive after the first paint. Where the element can be read
  // directly, settle the size before it so opening the page does not show a
  // larger title first.
  const elementsRef = useRef<Partial<Record<ITitlePart, unknown>>>({});
  const setElement = useCallback((part: ITitlePart, element: unknown) => {
    elementsRef.current[part] = element;
  }, []);
  useLayoutEffect(() => {
    TITLE_PARTS.forEach((part) => {
      const element = elementsRef.current[part] as
        | { getBoundingClientRect?: () => { width: number } }
        | null
        | undefined;
      const width = element?.getBoundingClientRect?.().width;
      if (width) {
        handleWidth(part, width);
      }
    });
  }, [handleWidth]);
  return { size, handleLayout, setElement };
}
