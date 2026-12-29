import { memo, useCallback, useEffect, useRef, useState } from 'react';

import { SizableText, Stack, XStack, useMedia } from '@onekeyhq/components';
import type { ISizableTextProps, IXStackProps } from '@onekeyhq/components';
import { LazyTooltip } from '@onekeyhq/components/src/actions/LazyTooltip';
import type { ITooltipRef } from '@onekeyhq/components/src/actions/Tooltip';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const LeverageBadge = memo(
  ({
    leverage,
    compact,
    borderRadius = '$1',
    minWidth,
    textSize = 10,
  }: {
    leverage: number;
    compact?: boolean;
    borderRadius?: IXStackProps['borderRadius'];
    minWidth?: IXStackProps['minWidth'];
    textSize?: 9 | 10;
  }) => (
    <XStack
      borderRadius={borderRadius}
      minWidth={minWidth}
      bg="$bgInfo"
      justifyContent="center"
      alignItems="center"
      px={compact ? '$1' : '$1.5'}
    >
      <SizableText
        fontSize={textSize}
        color="$textInfo"
        lineHeight={textSize === 9 ? 14 : 16}
      >
        {leverage}x
      </SizableText>
    </XStack>
  ),
);
LeverageBadge.displayName = 'LeverageBadge';

/**
 * Unified subtitle size across every Market/Perps list and selector row: 11px
 * on desktop, 12px on mobile. Text that sits beside the localized name (a
 * volume, for one) reads it from here so the pair never diverges.
 */
function getSubtitleTextSize(gtMd: boolean): ISizableTextProps['size'] {
  return gtMd ? '$bodyXs' : '$bodySm';
}

// Localized name rendered as plain subdued text (no badge background).
// Used in Market/Perps list rows: placed under the symbol on desktop and
// before the volume on mobile.
const SubtitleText = memo(
  ({
    subtitle,
    maxWidth,
    size: sizeOverride,
  }: {
    subtitle: string;
    /**
     * Caps the name so it can ellipsize, as the selector rows do; only a capped
     * name gets the full-name hover tooltip. Uncapped, the name fills its row
     * and already reads in full.
     */
    maxWidth?: number;
    /** Opt out of the shared size where a surface has its own scale — the
     *  Market list tables run their subtitle at the row's own secondary size. */
    size?: ISizableTextProps['size'];
  }) => {
    const { gtMd } = useMedia();
    const size = sizeOverride ?? getSubtitleTextSize(gtMd);
    // The uncapped list rows also skip the layout-driven measurement: it could
    // record "truncated" mid-layout and never re-measure, popping the tooltip
    // over a name that fits.
    const hasTruncationTooltip =
      !platformEnv.isNative && maxWidth !== undefined;
    const textRef = useRef<HTMLElement | null>(null);
    const tooltipRef = useRef<ITooltipRef>({
      closeTooltip: () => Promise.resolve(),
      openTooltip: () => Promise.resolve(),
    });
    const wasTruncatedRef = useRef(false);
    const [isTruncated, setIsTruncated] = useState(false);

    useEffect(() => {
      if (wasTruncatedRef.current && !isTruncated) {
        void tooltipRef.current.closeTooltip();
      }
      wasTruncatedRef.current = isTruncated;
    }, [isTruncated]);

    // On web the name is clipped via CSS ellipsis, so detect truncation by
    // comparing the full content width against the clamped layout width.
    const measureTruncation = useCallback(() => {
      const el = textRef.current;
      if (el && typeof el.scrollWidth === 'number') {
        const nextIsTruncated = el.scrollWidth > el.clientWidth + 1;
        setIsTruncated((prev) =>
          prev === nextIsTruncated ? prev : nextIsTruncated,
        );
      }
    }, []);

    // The View wrapper carries onLayout (not exposed on SizableText) so we can
    // re-measure truncation whenever the row is laid out or resized.
    const textElement = (
      <Stack
        minWidth={0}
        flexShrink={1}
        onLayout={hasTruncationTooltip ? measureTruncation : undefined}
      >
        <SizableText
          // SizableText forwards its ref to the underlying DOM node on web, but
          // the public prop types don't expose `ref`; attach it via spread so
          // we can read scrollWidth/clientWidth for truncation detection.
          {...({ ref: textRef } as object)}
          size={size}
          color="$textSubdued"
          numberOfLines={1}
          ellipsizeMode="tail"
          minWidth={0}
          maxWidth={maxWidth}
          userSelect="none"
        >
          {subtitle}
        </SizableText>
      </Stack>
    );

    if (!hasTruncationTooltip) {
      return textElement;
    }

    return (
      <LazyTooltip
        ref={tooltipRef}
        disabled={!isTruncated}
        placement="top"
        renderContent={subtitle}
        renderTrigger={textElement}
        triggerAsChild
      />
    );
  },
);
SubtitleText.displayName = 'SubtitleText';

export { getSubtitleTextSize, LeverageBadge, SubtitleText };
export { PerpDexBadge } from '@onekeyhq/kit/src/components/PerpDexBadge';
