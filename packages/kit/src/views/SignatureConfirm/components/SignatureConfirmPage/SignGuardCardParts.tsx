import { useContext, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { YStack } from '@onekeyhq/components';
import type { IYStackProps } from '@onekeyhq/components';

import {
  SIGN_GUARD_CARD_FROM,
  SIGN_GUARD_CARD_PAD,
  SIGN_GUARD_CARD_RADIUS,
  SIGN_GUARD_GROW,
  SignGuardFooterSettledContext,
  getSignGuardPlainFooter,
} from './signGuardCard';
import { SIGN_GUARD_FOCUS_RING } from './SignGuardWords';

// The card on desktop, the extension and the web (SignGuardCardParts.native on the phone): frosted glass, its growth
// played by the browser.

const { ms, curve, skinMs, bandMs, partDelayMs, partMs, partShift, reducedMs } =
  SIGN_GUARD_GROW;
const MOVE = `${ms}ms cubic-bezier(${curve.join(', ')}) backwards`;
const PAD = SIGN_GUARD_CARD_PAD;
const { wide: WIDE_FROM, narrow: NARROW_FROM } = SIGN_GUARD_CARD_FROM;

// The surface's box is laid out anew on each frame: it is an empty layer out of the flow, and scaling it would bend its
// corners, while a clip would cut off its edge and shadow. The content is cut to the same shape on the way.
const CARD_CSS = `
@keyframes sg-card-grow {
  from {
    top: calc(100% - var(--sg-from-h));
    left: var(--sg-from-left);
    right: 0;
    bottom: 0;
    border-radius: calc(var(--sg-from-h) / 2);
  }
}
@keyframes sg-card-clip-wide {
  from { clip-path: inset(calc(100% - ${WIDE_FROM.h}px) 0px 0px calc(100% - ${WIDE_FROM.w}px) round ${WIDE_FROM.h / 2}px); }
  to { clip-path: inset(-${PAD}px round ${SIGN_GUARD_CARD_RADIUS.wide}px); }
}
@keyframes sg-card-clip-narrow {
  from { clip-path: inset(calc(100% - ${NARROW_FROM.h}px) 0px 0px 0px round ${NARROW_FROM.h / 2}px); }
  to { clip-path: inset(-${PAD}px round ${SIGN_GUARD_CARD_RADIUS.narrow}px); }
}
@keyframes sg-card-part { from { opacity: 0; transform: translateY(${partShift}px); } }
@keyframes sg-card-in { from { opacity: 0; } }
@keyframes sg-card-out { from { opacity: 1; } }
.sg-card-grow { animation: sg-card-grow ${MOVE}; }
.sg-card-clip-wide { animation: sg-card-clip-wide ${MOVE}; }
.sg-card-clip-narrow { animation: sg-card-clip-narrow ${MOVE}; }
.sg-card-part { animation: sg-card-part ${partMs}ms ease-out ${partDelayMs}ms backwards; }
.sg-card-skin { opacity: 0; animation: sg-card-out ${skinMs}ms ease-out backwards; }
.sg-card-band { opacity: 0; animation: sg-card-out ${bandMs}ms ease-out backwards; }
@media (prefers-reduced-motion: reduce) {
  .sg-card-grow, .sg-card-part { animation: sg-card-in ${reducedMs}ms ease-out backwards; }
  .sg-card-clip-wide, .sg-card-clip-narrow, .sg-card-skin { animation: none; }
}
.sg-card-glass {
  -webkit-backdrop-filter: blur(16px);
  backdrop-filter: blur(16px);
  background: var(--bg);
  background: color-mix(in srgb, var(--bg) 80%, transparent);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .sg-card-glass { background: var(--bg); }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  .sg-card-glass { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--bg); }
}
@media (forced-colors: active) {
  .sg-card-glass { border: 1px solid CanvasText; }
}
.sg-card-glass.sg-card-unsettled { -webkit-backdrop-filter: none; backdrop-filter: none; }
.sg-card-findings {
  overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable;
  /* A line's hover reaches a little past its words, which the box would cut off at its left edge. */
  margin-left: -4px; padding-left: 4px;
}
.sg-card-findings::-webkit-scrollbar { width: 4px; }
.sg-card-findings::-webkit-scrollbar-track { margin: ${PAD}px 0; background: transparent; }
.sg-card-findings::-webkit-scrollbar-thumb { border-radius: 2px; background: var(--borderStrong); }
.sg-card-leaving .sg-card-glass, .sg-card-leaving .sg-card-findings, .sg-card-leaving .sg-card-findings + div {
  opacity: 0; transition: opacity 160ms ease-out;
}
`;

// Injected once at import: this module only ever loads in web bundles, and the guard covers node-side renders.
if (typeof document !== 'undefined') {
  const tag = document.createElement('style');
  tag.textContent = CARD_CSS;
  document.head.appendChild(tag);
}

// The card is half of the page at most, its own padding with it. The page is the window on a small screen; in the modal,
// 640 high or 90 % of the window.
const MAX_HEIGHT = {
  wide: `calc(min(640px, 90vh) / 2 - ${2 * PAD}px)`,
  narrow: `calc(50dvh - ${2 * PAD}px)`,
};

const LAYER: CSSProperties = {
  position: 'absolute',
  pointerEvents: 'none',
};

// The card's surface, behind its content: a blur of the page under it, under a veil of $bg thick enough for its words to
// keep 4.5:1 over anything, which is the page's own white in the light and a step up from the page in the dark, where no
// shadow shows. A crisp grey edge, a red card's too: only its mark and title say how bad it is. Its tight shadow falls
// below, lit from above as every raised card is, and its soft one rises onto the page scrolling in under it. Behind it
// the page's background covers the footer's lower part, where words scrolled past the card would only show cut off in
// the gap at its foot.
export function SignGuardCardSurface({
  isWide,
  isGrowing,
}: {
  isWide: boolean;
  isGrowing: boolean;
}) {
  const isSettled = useContext(SignGuardFooterSettledContext);
  const { pad, padTop, height } = getSignGuardPlainFooter(isWide);
  const band: CSSProperties = {
    ...LAYER,
    left: -pad,
    right: -pad,
    bottom: -pad,
    zIndex: -2,
    background: 'var(--bgApp)',
  };
  const from = isWide ? WIDE_FROM : NARROW_FROM;
  const surface = {
    ...LAYER,
    '--sg-from-h': `${from.h}px`,
    '--sg-from-left': isWide ? `calc(100% - ${WIDE_FROM.w}px)` : '0px',
    inset: -PAD,
    zIndex: -1,
    borderRadius: SIGN_GUARD_CARD_RADIUS[isWide ? 'wide' : 'narrow'],
    boxShadow:
      '0 0 0 0.5px var(--borderSubdued), 0 2px 3px -2px rgba(0, 0, 0, 0.08), 0 -10px 18px -12px rgba(0, 0, 0, 0.14)',
  } as CSSProperties;
  return (
    <>
      {isGrowing ? (
        <div aria-hidden className="sg-card-band" style={{ ...band, height }} />
      ) : null}
      <div
        aria-hidden
        style={{
          ...band,
          height: `min(calc(50% + ${(pad + padTop) / 2}px), ${height}px)`,
        }}
      />
      <div
        aria-hidden
        className={`sg-card-glass${isGrowing ? ' sg-card-grow' : ''}${
          isSettled ? '' : ' sg-card-unsettled'
        }`}
        style={surface}
      >
        {isGrowing ? (
          <div
            className="sg-card-skin"
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: 'inherit',
              background:
                'linear-gradient(var(--bgStrong), var(--bgStrong)), var(--bgApp)',
            }}
          />
        ) : null}
      </div>
    </>
  );
}

// Under the button the card grows out of, whose grey lets through what is under it: the page's background it stood on,
// thinning out with the card's own grey, so the two never add up.
export function SignGuardButtonBacking() {
  return (
    <div
      aria-hidden
      className="sg-card-skin"
      style={{
        ...LAYER,
        inset: 0,
        borderRadius: 9999,
        background: 'var(--bgApp)',
      }}
    />
  );
}

// The footer's content, the card's once there is one: cut to the growing card's shape on the way, and no taller than half
// the page.
export function SignGuardCardContent({
  isCard,
  isWide,
  isGrowing,
  children,
}: {
  isCard: boolean;
  isWide: boolean;
  isGrowing: boolean;
  children: ReactNode;
}) {
  const size = isWide ? 'wide' : 'narrow';
  return (
    <YStack
      gap="$3"
      className={isGrowing ? `sg-card-clip-${size}` : undefined}
      maxHeight={isCard ? (MAX_HEIGHT[size] as never) : undefined}
    >
      {children}
    </YStack>
  );
}

// What joins the button as the card grows comes up once the card has reached it.
export function SignGuardCardPart({
  isGrowing,
  ...props
}: IYStackProps & { isGrowing: boolean }) {
  return (
    <YStack {...props} className={isGrowing ? 'sg-card-part' : undefined} />
  );
}

// Inside the box, whose outside is the card's own edge.
const BOX_FOCUS_RING = { ...SIGN_GUARD_FOCUS_RING, outlineOffset: -2 };

// The findings, scrolling where there are more than fit. The box reaches the card's edge and the line under it, so only
// they cut the words off; its bar stands in the card's padding, so the words keep their width.
export function SignGuardFindingsBox({
  id,
  isGrowing,
  children,
}: {
  id: string;
  isGrowing: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  // Scrolled from the keyboard too, where there is more than fits.
  const [isScrollable, setIsScrollable] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) {
      return undefined;
    }
    const check = () =>
      setIsScrollable(box.scrollHeight > box.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(box);
    return () => observer.disconnect();
  }, [children]);
  return (
    <YStack
      ref={ref as never}
      id={id}
      gap="$2.5"
      className={`sg-card-findings${isGrowing ? ' sg-card-part' : ''}`}
      mt={-PAD}
      mb={-PAD}
      mr={-8}
      pt={PAD}
      pb={PAD}
      pr={4}
      flexShrink={1}
      minHeight={0}
      role={isScrollable ? 'group' : undefined}
      tabIndex={isScrollable ? 0 : undefined}
      focusVisibleStyle={BOX_FOCUS_RING}
    >
      {children}
    </YStack>
  );
}

const UNSEEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};

// A screen reader hears the finding as the card lands: a red one at once, another when it's done with what it is saying.
// Both regions are there from the start, since one that arrives with its words may not be read.
export function SignGuardHeard({
  words,
  isRed,
}: {
  words: string[];
  isRed: boolean;
}) {
  const lines = words.map((line) => <p key={line}>{line}</p>);
  return (
    <>
      <div role="status" style={UNSEEN}>
        {isRed ? null : lines}
      </div>
      <div role="alert" style={UNSEEN}>
        {isRed ? lines : null}
      </div>
    </>
  );
}
