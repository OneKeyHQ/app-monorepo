import { createContext, createRef } from 'react';

import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

const DURATION = 600;

function animateFromCard(ring: HTMLDivElement, edge: HTMLDivElement) {
  // Keep the whole card visible while the brighter top edge moves to the
  // token selector. Both layers settle together, without moving the input.
  const outline = ring.animate(
    [
      { offset: 0, opacity: 0.08, easing: 'ease-out' },
      { offset: 0.15, opacity: 0.53 },
      { offset: 0.43, opacity: 0.47, easing: 'cubic-bezier(.28,0,.41,1)' },
      { offset: 1, opacity: 0 },
    ],
    { duration: DURATION },
  );
  const sweep = edge.animate(
    [
      {
        offset: 0,
        maskPosition: '-162% 50%',
        opacity: 0.15,
        easing: 'ease-out',
      },
      {
        offset: 0.12,
        maskPosition: '-116% 50%',
        opacity: 0.84,
        easing: 'cubic-bezier(.28,.06,.19,1)',
      },
      { offset: 0.54, maskPosition: '221% 50%', opacity: 0.88 },
      {
        offset: 0.65,
        maskPosition: '221% 50%',
        opacity: 0.8,
        easing: 'ease-out',
      },
      { offset: 1, maskPosition: '221% 50%', opacity: 0 },
    ],
    { duration: DURATION },
  );
  return () => {
    outline.cancel();
    sweep.cancel();
  };
}

// One per row handoff, outside the form so remounting the input cannot replay it.
export function createSwapFromTokenHighlight(target: ISwapToken) {
  let firstMatch: WeakSet<HTMLDivElement> | undefined;
  const edgeRef = createRef<HTMLDivElement>();
  const attach = (node: HTMLDivElement | null) => {
    // Strict Mode may reattach the same node. A different node after a
    // pair reversal must not restart even a still-pending highlight.
    if (!node || (firstMatch && !firstMatch.has(node))) return;
    firstMatch ??= new WeakSet([node]);
    // Coalesce fast row changes before showing the outline.
    let cancel: (() => void) | undefined;
    let timer = setTimeout(() => {
      firstMatch?.delete(node);
      const edge = edgeRef.current;
      const reduced = globalThis.matchMedia?.(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      if (
        reduced ||
        !node.animate ||
        !edge?.animate ||
        !('maskPosition' in edge.style)
      ) {
        node.style.opacity = '0.8';
        timer = setTimeout(() => {
          node.style.opacity = '0';
        }, DURATION);
        return;
      }
      cancel = animateFromCard(node, edge);
    }, 130);
    return () => {
      clearTimeout(timer);
      cancel?.();
      node.style.opacity = '0';
    };
  };

  const matches = (token?: ISwapToken) =>
    Boolean(token?.isNative) === Boolean(target.isNative) &&
    equalTokenNoCaseSensitive({ token1: target, token2: token });

  return (selected?: ISwapToken, displayed?: ISwapToken, dark = false) => {
    if (!displayed?.symbol || !matches(selected) || !matches(displayed))
      return null;
    const ringColor = `color-mix(in srgb, var(--borderActive) ${dark ? 44 : 56}%, transparent)`;
    const edgeColor = `color-mix(in srgb, var(--borderActive) ${dark ? 67 : 76}%, transparent)`;
    return (
      <>
        <div
          ref={attach}
          aria-hidden
          data-testid="swap-from-token-highlight"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            boxShadow: `0 0 0 2px ${ringColor}`,
            pointerEvents: 'none',
            opacity: 0,
          }}
        />
        <div
          ref={edgeRef}
          aria-hidden
          data-testid="swap-from-token-edge"
          style={{
            position: 'absolute',
            inset: -2,
            // Follow the card's 12px radius on the outside of the ring.
            borderRadius: 14,
            borderWidth: 2,
            borderStyle: 'solid',
            borderColor: `${edgeColor} ${edgeColor} transparent`,
            maskImage:
              'linear-gradient(to right, transparent, rgb(0 0 0 / 30%) 23%, black 44%, black 60%, transparent)',
            maskRepeat: 'no-repeat',
            maskSize: '78% 100%',
            pointerEvents: 'none',
            opacity: 0,
          }}
        />
      </>
    );
  };
}

export const SwapFromTokenHighlightContext = createContext<
  ReturnType<typeof createSwapFromTokenHighlight> | undefined
>(undefined);
