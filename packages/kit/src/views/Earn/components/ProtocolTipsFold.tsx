import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { HeightTransition, YStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import type { LayoutChangeEvent } from 'react-native';

export type IProtocolTipItem = NonNullable<
  IStakeEarnDetail['protocolTips']
>['tips'][number];

// A link inside a tip is reached and opened by keyboard on web
export const PROTOCOL_TIP_WEB_LINK_PROPS: ISizableTextProps = {
  role: 'link',
  tabIndex: 0,
  focusVisibleStyle: {
    outlineColor: '$focusRing',
    outlineWidth: 2,
    outlineStyle: 'solid',
    outlineOffset: 2,
  },
  onKeyDown: (event) => {
    if (
      (event.key === 'Enter' || event.key === ' ') &&
      event.target === event.currentTarget
    ) {
      event.preventDefault();
      event.currentTarget.click();
    }
  },
};

/** The tips that say something: a title with its text */
export function getProtocolTips(
  protocolTips?: IStakeEarnDetail['protocolTips'],
): IProtocolTipItem[] {
  return (protocolTips?.tips ?? []).filter(
    (tip) => tip.title?.text && tip.description?.text,
  );
}

// Inline-tip selection (OK-58972): a single tip is shown as-is; with several,
// the first one flagged showDefault wins, falling back to the first entry when
// none is flagged.
export function pickLeadProtocolTip(
  tips: IProtocolTipItem[],
): IProtocolTipItem | undefined {
  return tips.find((tip) => tip.showDefault) ?? tips[0];
}

const getTipsKey = (tips: IProtocolTipItem[]) =>
  JSON.stringify(tips.map((tip) => [tip.title?.text, tip.description?.text]));

/** Shut for every new set of tips; a press opens them, the next shuts them */
export function useProtocolTipsExpansion(tips: IProtocolTipItem[]) {
  const contentKey = getTipsKey(tips);
  const [expansion, setExpansion] = useState({ key: contentKey, open: false });
  if (expansion.key !== contentKey) {
    setExpansion({ key: contentKey, open: false });
  }
  const isExpanded = expansion.key === contentKey && expansion.open;
  const toggle = useCallback(() => {
    setExpansion((current) => ({
      key: contentKey,
      open: current.key !== contentKey || !current.open,
    }));
  }, [contentKey]);
  return { isExpanded, toggle };
}

// How long the fold moves, and how long after it a shut tip is cut: once
// its edge is back up, and not a frame before
export const PROTOCOL_TIPS_FOLD_MS = 220;
const FOLD_SETTLE_MS = PROTOCOL_TIPS_FOLD_MS + 40;

type IShownTips = { key: string; tips: IProtocolTipItem[]; isWhole: boolean };

/**
 * The tips' one motion, wherever they stand (the vault page, the deposit
 * card): shut, the lead tip cut short; opened, every tip whole, in place.
 * The edge moves and the words stay where they are: opening, the cut text is
 * whole at once and the edge comes down over it; shutting, the text stays
 * whole until the edge is back up, and is cut then. With no tip left, the
 * zone shuts over the last ones it showed. What is drawn is the caller's.
 */
export function ProtocolTipsFold({
  tips,
  isExpanded,
  children,
}: {
  tips: IProtocolTipItem[];
  isExpanded: boolean;
  children: (shown: {
    tips: IProtocolTipItem[];
    isWhole: boolean;
  }) => ReactNode;
}) {
  const key = getTipsKey(tips);
  const hasTips = tips.length > 0;
  const [held, setHeld] = useState<IShownTips>({
    key,
    tips,
    isWhole: isExpanded,
  });
  // How high these tips stand shut, as last laid out: where a fold ends
  const [cut, setCut] = useState<{ key: string; height: number }>();
  let shown = held;
  if (hasTips) {
    // Whole while opened, and after it for as long as the fold takes, where
    // its end is known; other tips start cut
    const isWhole =
      isExpanded ||
      (held.key === key && held.isWhole && cut?.key === key && cut.height > 0);
    if (held.key !== key || held.isWhole !== isWhole) {
      shown = { key, tips, isWhole };
      setHeld(shown);
    }
  }
  const isFolding = hasTips && shown.isWhole && !isExpanded;
  const isLeaving = !hasTips && shown.tips.length > 0;
  useEffect(() => {
    if (!isFolding && !isLeaving) return undefined;
    const timer = setTimeout(() => {
      setHeld((current) =>
        isLeaving
          ? { key, tips: [], isWhole: false }
          : { ...current, isWhole: false },
      );
    }, FOLD_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [isFolding, isLeaving, key]);

  const isCut = hasTips && !shown.isWhole;
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (!isCut) return;
      const { height } = event.nativeEvent.layout;
      setCut((current) =>
        current?.key === key && current.height === height
          ? current
          : { key, height },
      );
    },
    [isCut, key],
  );
  // There as it mounts, the tips show at once (decided once: the height
  // transition lays its content out by it)
  const [hadTipsAtFirst] = useState(hasTips);
  return (
    <HeightTransition
      hide={!hasTips}
      duration={PROTOCOL_TIPS_FOLD_MS}
      skipInitialAnimation={hadTipsAtFirst}
    >
      {shown.tips.length ? (
        // Folding, it is laid out as high as it will be shut, and its words
        // run on past it, under the edge that comes up over them
        <YStack
          height={isFolding ? cut?.height : undefined}
          onLayout={handleLayout}
        >
          {children({ tips: shown.tips, isWhole: shown.isWhole })}
        </YStack>
      ) : null}
    </HeightTransition>
  );
}
