// Parts shared by the pre-quote intro cards: the card's hover state and
// header, the feature and step cells, the replay control, fading text, and
// the ring that points at a field of the form on the left.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  IconButton,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  ColorTokens,
  IElement,
  IKeyOfIcons,
  IStackProps,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import { formatTwapDuration } from '../../twap/utils/twapDisplayUtils';

import { IntroTitle } from './introStage.web';

// The web animation driver writes animateOnly keys into the CSS `transition`
// property as they are, so color keys must be CSS property names.
// None fades background-color: Chrome runs that transition on the
// compositor, which can paint its start color again for a frame as it ends,
// a flash. A fill fades through a layer's opacity instead (FadeFill).
const ANIMATE_COLOR = ['color'];

function prefersReducedMotion() {
  if (typeof globalThis.matchMedia !== 'function') {
    return false;
  }
  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function usePrefersReducedMotion() {
  return useMemo(() => prefersReducedMotion(), []);
}

// Follows a hovered item only once the pointer rests on it, so passing over
// the steps on the way elsewhere does not flick the demo through each one.
// onSettle runs in the same update as the new value.
export function useSettledValue<T>(
  value: T,
  delayMs = 100,
  onSettle?: (next: T) => void,
) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(value, settled)) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setSettled(value);
      onSettle?.(value);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [value, settled, delayMs, onSettle]);
  return settled;
}

// Whether the user left the TWAP card expanded. It outlasts page switches and
// reloads. Desktop reads sync storage over blocking IPC, so it is read once
// per JS runtime and kept here.
let introExpanded: boolean | undefined;
const introExpandedListeners = new Set<() => void>();

function readIntroExpanded() {
  if (introExpanded === undefined) {
    try {
      introExpanded =
        appStorage.syncStorage.getBoolean(
          EAppSyncStorageKeys.onekey_swap_pre_quote_intro_expanded,
        ) === true;
    } catch {
      introExpanded = false;
    }
  }
  return introExpanded;
}

function subscribeIntroExpanded(listener: () => void) {
  introExpandedListeners.add(listener);
  return () => {
    introExpandedListeners.delete(listener);
  };
}

// Lets a test read the state from storage again, as a reload would.
export function forgetIntroExpandedForTest() {
  introExpanded = undefined;
}

function toggleIntroExpanded() {
  introExpanded = !readIntroExpanded();
  introExpandedListeners.forEach((listener) => listener());
  try {
    void Promise.resolve(
      appStorage.syncStorage.set(
        EAppSyncStorageKeys.onekey_swap_pre_quote_intro_expanded,
        introExpanded,
      ),
    ).catch(() => undefined);
  } catch {
    // The card still opens and closes without remembering it.
  }
}

// How long the demo stays on its last moment, untouched, before it plays
// again by itself.
export const REPEAT_AFTER_MS = 12_000;
// What counts as using the page. Focus moves are in it, so typing, pressing
// and coming back to the window all start the wait over.
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'focus', 'blur'] as const;

// Calls onIdle once the page has been left alone for a while. Waits only
// while the window has the focus.
function useIdleCall(enabled: boolean, onIdle: () => void) {
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const restart = () => {
      clearTimeout(timer);
      timer = document.hasFocus()
        ? setTimeout(onIdle, REPEAT_AFTER_MS)
        : undefined;
    };
    restart();
    ACTIVITY_EVENTS.forEach((name) =>
      globalThis.addEventListener(name, restart, true),
    );
    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((name) =>
        globalThis.removeEventListener(name, restart, true),
      );
    };
  }, [enabled, onIdle]);
}

// Calls onReturn when the user comes back to the Swap page from another one.
// A dialog over the page is no such return.
function useReturnToSwap(onReturn: () => void) {
  const away = useRef(false);
  useListenTabFocusState(ETabRoutes.Swap, (isFocus) => {
    if (isFocus && away.current) {
      onReturn();
    }
    away.current = !isFocus;
  });
}

// The demo's runs and the steps under it. The demo plays by itself when the
// user comes to the card: as it opens (`autoPlay`), and on each return from
// another page. Then it rests on its last moment, and plays again whenever
// the page is left alone for REPEAT_AFTER_MS. It does not start under a
// dialog, in a window without the focus, or while the pointer holds it at a
// moment (`held`, or a step). With reduced motion it never plays. The replay
// button plays it at once.
//
// A run always plays through: until it ends, the stage does not answer the
// pointer, so the demo calls its stage hover off while `playing`. The steps
// may stop a run; when the pointer leaves them, a stopped run starts again
// from its start, while after a run has ended the demo goes back to its last
// moment.
//
// Collapsed, the card shows its demo alone: the demo goes on from where it
// is, does not answer the pointer, and has no replay. Its caption, the notes
// on the stage and the cells' details fold or fade away (useCollapseLayout).
// The card starts collapsed, and then opens as the user last left it. A card
// that is not collapsible is always the whole card.
export function useIntroRuns({
  autoPlay: playsFirst,
  collapsible = true,
  held = false,
}: {
  autoPlay: boolean;
  collapsible?: boolean;
  held?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const inFront = useRouteIsFocused();
  // Read as the card mounts; later runs go through `replay`.
  const [autoPlay] = useState(playsFirst);
  const [replay, setReplay] = useState(0);
  // The last run that played to its end, as the stage loop reports it. A
  // first run that does not play counts as ended.
  const [endedRun, setEndedRun] = useState(autoPlay ? -1 : 0);
  const playing = !reduced && endedRun !== replay;
  const playAgain = useCallback(
    () => setReplay((previous) => previous + 1),
    [],
  );
  const expanded = useSyncExternalStore(
    subscribeIntroExpanded,
    readIntroExpanded,
  );
  const collapsed = collapsible && !expanded;
  const [hoveredStep, setHoveredStep] = useState<number | undefined>();
  // In the same update that lets the step go, so the stage goes straight
  // to the start instead of first going on from the step's moment. Not while
  // collapsed: the demo then goes on from where it is.
  const replayOnLeave = useCallback(
    (step: number | undefined) => {
      if (step === undefined && playing && !collapsed) {
        playAgain();
      }
    },
    [collapsed, playAgain, playing],
  );
  const settledStep = useSettledValue(hoveredStep, 100, replayOnLeave);
  useReturnToSwap(playAgain);
  useIdleCall(
    inFront &&
      !reduced &&
      !playing &&
      (collapsed || (!held && hoveredStep === undefined)),
    playAgain,
  );
  // Collapsing lets go of the step: the cells stop answering the pointer, so
  // no leave would come once it moves away, e.g. after a toggle from the
  // keyboard while the pointer rests on a step.
  const toggleCollapsed = useCallback(() => {
    if (!collapsed) {
      setHoveredStep(undefined);
    }
    toggleIntroExpanded();
  }, [collapsed]);
  return {
    autoPlay,
    replay,
    playAgain,
    onRunEnd: setEndedRun,
    playing,
    hoveredStep: collapsed ? undefined : hoveredStep,
    setHoveredStep,
    settledStep: collapsed ? undefined : settledStep,
    collapsed,
    toggleCollapsed,
  };
}

// Collapsing and expanding ease the card between its two sizes instead of
// cutting. Its parts fold, fade and grow over COLLAPSE_MS, while an
// animation of the card's minimum height takes it from the height it had to
// the one it has once they are done, so the stage glides to its new place.
// Expanded, the card is at least `expandedMinHeight` tall: as tall as what
// it stands in for, such as the provider list. Collapsed, it is as tall as
// what it holds. Each ease ends at the height the card then has by itself,
// and lets go of it there.
const COLLAPSE_MS = 320;
const COLLAPSE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const COLLAPSE_ANIMATION_ID = 'swap-intro-collapse-height';
export const INTRO_MIN_HEIGHT = 480;

// The card's height once its parts are done changing. A copy of the card
// shows that at once, as a new element starts with no transitions; it is
// laid out at the card's width out of the flow, and dropped before anything
// is painted.
function settledHeight(card: HTMLElement) {
  const copy = card.cloneNode(true);
  if (!(copy instanceof HTMLElement)) {
    return card.getBoundingClientRect().height;
  }
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    width: `${card.getBoundingClientRect().width}px`,
  });
  card.after(copy);
  const { height } = copy.getBoundingClientRect();
  copy.remove();
  return height;
}

export function useCollapseLayout(
  collapsed: boolean,
  expandedMinHeight: number,
) {
  const reduced = usePrefersReducedMotion();
  // The section that centers the stage and the caption under it, straight
  // inside the card.
  const middleRef = useRef<IElement | null>(null);
  const shown = useRef(collapsed);
  useLayoutEffect(() => {
    if (shown.current === collapsed) {
      return;
    }
    shown.current = collapsed;
    const middle = middleRef.current;
    const card = middle instanceof HTMLElement ? middle.parentElement : null;
    if (reduced || !(middle instanceof HTMLElement) || !card) {
      return;
    }
    const heightOf = (el: Element) => el.getBoundingClientRect().height;
    const running = card
      .getAnimations()
      .filter((animation) => animation.id === COLLAPSE_ANIMATION_ID);
    let from: number;
    if (running.length > 0) {
      // An ease still under way hands on the height it has reached.
      from = heightOf(card);
      running.forEach((animation) => animation.cancel());
    } else {
      // The minimum the card had, or what it holds where that is more: the
      // card less the room its middle section stretches to fill, with its
      // parts where their transitions start.
      const held = Array.from(middle.children).reduce(
        (sum, child) => sum + heightOf(child),
        0,
      );
      from = Math.max(
        collapsed ? expandedMinHeight : 0,
        heightOf(card) - heightOf(middle) + held,
      );
    }
    card.animate(
      [{ minHeight: `${from}px` }, { minHeight: `${settledHeight(card)}px` }],
      {
        duration: COLLAPSE_MS,
        easing: COLLAPSE_EASE,
        id: COLLAPSE_ANIMATION_ID,
      },
    );
  }, [collapsed, expandedMinHeight, reduced]);
  return {
    middleRef,
    cardProps: { minHeight: collapsed ? 0 : expandedMinHeight },
  };
}

// A part fades out quickly as the card collapses, and back in once it has
// room again as the card expands.
function collapseFade(shown: boolean, ms: number) {
  return shown
    ? `opacity ${(ms * 3) / 5}ms ${COLLAPSE_EASE} ${(ms * 2) / 5}ms`
    : `opacity ${ms / 2}ms ${COLLAPSE_EASE}`;
}

// A part that folds away while the card is collapsed: its row closes as it
// fades out, and opens before it fades back in.
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = usePrefersReducedMotion();
  const ms = reduced ? 0 : COLLAPSE_MS;
  return (
    <div
      aria-hidden={!open || undefined}
      style={{
        display: 'grid',
        gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        transition: `grid-template-rows ${ms}ms ${COLLAPSE_EASE}, ${collapseFade(open, ms)}`,
      }}
    >
      <div style={{ minHeight: 0, overflow: 'hidden' }}>{children}</div>
    </div>
  );
}

// The caption under the stage, which folds away while the card is collapsed.
export function CollapsibleCaption({
  collapsed,
  children,
}: {
  collapsed: boolean;
  children: ReactNode;
}) {
  return (
    <Fold open={!collapsed}>
      {/* Spaced from the stage inside the fold, so the space folds too. */}
      <div style={{ paddingTop: 12 }}>{children}</div>
    </Fold>
  );
}

// A layer over the stage for its notes, which fade away while the card is
// collapsed and leave the drawing alone. It covers the stage, so the notes
// are placed on it as on the stage.
export function StageNotes({
  collapsed,
  children,
}: {
  collapsed: boolean;
  children: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: collapsed ? 0 : 1,
        transition: collapseFade(!collapsed, reduced ? 0 : COLLAPSE_MS),
      }}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Text that fades to a new value instead of jumping to it. Two layers trade
// places: the old text fades out where it is, and the new one rises in a
// beat later so the two do not overlap.

type IFadeSlot = 'a' | 'b';
const FADE_SLOTS: IFadeSlot[] = ['a', 'b'];
const FADE_TEXT_QUICK_MS = 400;
const FADE_TEXT_MAX_LINES = 2;
const FADE_TEXT_IN: IStackProps['transition'] = [
  'smooth',
  { duration: 340, delay: 110 },
];

export function FadeSwapText({
  text,
  size,
  color,
  align,
}: {
  text: string;
  size: '$bodySm' | '$headingSm';
  color?: ColorTokens;
  align?: 'left' | 'center' | 'right';
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [slots, setSlots] = useState<
    Record<IFadeSlot, string> & {
      front: IFadeSlot;
      changedAt: number;
    }
  >(() => ({ a: text, b: '', front: 'a', changedAt: 0 }));
  if (slots[slots.front] !== text) {
    const now = Date.now();
    if (now - slots.changedAt < FADE_TEXT_QUICK_MS) {
      // Changes in quick succession, e.g. pointing along the parts, show at
      // once instead of restarting the fade each time.
      setSlots({ ...slots, [slots.front]: text, changedAt: now });
    } else {
      // The new text goes to the hidden layer, which comes to the front.
      const back: IFadeSlot = slots.front === 'a' ? 'b' : 'a';
      setSlots({ ...slots, [back]: text, front: back, changedAt: now });
    }
  }
  return (
    <Stack position="relative" overflow="hidden">
      {/* Holds the height of the current text; the layers sit on top of it.
          Two lines leave room for longer translations. */}
      <SizableText
        size={size}
        numberOfLines={FADE_TEXT_MAX_LINES}
        opacity={0}
        textAlign={align}
        aria-hidden
      >
        {text}
      </SizableText>
      {FADE_SLOTS.map((slot) => {
        const front = slots.front === slot;
        return (
          <Stack
            key={slot}
            position="absolute"
            top={0}
            left={0}
            right={0}
            opacity={front ? 1 : 0}
            transition={front ? FADE_TEXT_IN : 'quick'}
            animateOnly={ANIMATE_ONLY_OPACITY}
            aria-hidden={!front}
          >
            {/* Rises when it comes forward; drops back unseen after its
                fade, ready for the next text. */}
            <Stack
              y={front || reducedMotion ? 0 : 6}
              transition={front ? FADE_TEXT_IN : ['0ms', { delay: 300 }]}
              animateOnly={ANIMATE_ONLY_TRANSFORM}
            >
              <SizableText
                size={size}
                color={color}
                numberOfLines={FADE_TEXT_MAX_LINES}
                textAlign={align}
              >
                {slots[slot]}
              </SizableText>
            </Stack>
          </Stack>
        );
      })}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Form spotlight: a ring around a field of the form on the left, lit while
// the pointer rests on the step about it.

const SPOTLIGHT_ATTR = 'data-swap-intro-spotlight';
const SPOTLIGHT_ANIMATION_ID = 'swap-intro-spotlight';
const SPOTLIGHT_RGB = '47, 189, 92';
const SPOTLIGHT_LAND_MS = 320;
const SPOTLIGHT_FADE_MS = 400;

// A field of the form that a step is about.
export interface IFormField {
  testID: string;
  // The narrowest box that counts, so the field lights the card around it
  // rather than a smaller box inside.
  minWidth?: number;
  // Lights the row that holds the field and its siblings, e.g. Every and
  // Over.
  parent?: boolean;
}

interface ILitBox {
  box: HTMLElement;
  radius: string;
}

// Alpha of a computed CSS color, in the comma or the slash form.
function colorAlpha(color: string) {
  if (color === 'transparent') {
    return 0;
  }
  const inner = /\(([^)]*)\)/.exec(color)?.[1];
  if (!inner) {
    return 1;
  }
  const [, slashAlpha] = inner.split('/');
  if (slashAlpha !== undefined) {
    return Number.parseFloat(slashAlpha);
  }
  const parts = inner.split(',');
  return parts.length === 4 ? Number.parseFloat(parts[3]) : 1;
}

// A box the user can see: rounded, with a fill, a border or a ring. A bare
// input inside a card is not one; the card is.
function isVisibleBox(el: HTMLElement, minWidth: number) {
  const style = getComputedStyle(el);
  if (Number.parseFloat(style.borderTopLeftRadius) < 8) {
    return false;
  }
  if (el.getBoundingClientRect().width < minWidth) {
    return false;
  }
  const hasFill = colorAlpha(style.backgroundColor) > 0;
  const hasBorder =
    style.borderTopStyle !== 'none' &&
    Number.parseFloat(style.borderTopWidth) > 0 &&
    colorAlpha(style.borderTopColor) > 0;
  const ringColor = /^(?:rgba?|color)\([^)]*\)/.exec(style.boxShadow)?.[0];
  const hasRing = ringColor !== undefined && colorAlpha(ringColor) > 0;
  return hasFill || hasBorder || hasRing;
}

function findVisible(testID: string): HTMLElement | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-testid="${testID}"]`),
  );
  return nodes.find((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

// The box to light for a field: the nearest one around it that the user can
// see.
function findFieldBox({
  testID,
  minWidth = 0,
  parent = false,
}: IFormField): ILitBox | undefined {
  const field = findVisible(testID);
  if (!field) {
    return undefined;
  }
  let target: HTMLElement | null = field;
  while (target && target !== document.body) {
    if (isVisibleBox(target, minWidth)) {
      break;
    }
    target = target.parentElement;
  }
  if (!target || target === document.body) {
    target = field;
  }
  const radius = getComputedStyle(target).borderTopLeftRadius;
  const box = parent && target.parentElement ? target.parentElement : target;
  return { box, radius };
}

function ringFrame(radius: string, offset: number, alpha: number): Keyframe {
  return {
    outlineStyle: 'solid',
    outlineWidth: '2px',
    outlineColor: `rgba(${SPOTLIGHT_RGB}, ${alpha})`,
    outlineOffset: `${offset}px`,
    // A row has no corners of its own; the ring takes its cards'.
    borderRadius: radius,
  };
}

// Stops the ring on a box and returns where it was, so the next one starts
// from there instead of jumping.
function stopRing(box: HTMLElement) {
  const running = box
    .getAnimations()
    .filter((animation) => animation.id === SPOTLIGHT_ANIMATION_ID);
  if (running.length === 0) {
    return undefined;
  }
  const style = getComputedStyle(box);
  const ring = {
    offset: Number.parseFloat(style.outlineOffset) || 0,
    alpha: colorAlpha(style.outlineColor),
  };
  running.forEach((animation) => animation.cancel());
  return ring;
}

// Lights up the box around a form field: a ring lands on it and stays until
// it is put out. It is drawn on the box itself, so it keeps the box's
// corners, follows it, and stays under controls that overlap it, such as the
// From/To switch.
function lightFormField(field: IFormField) {
  const lit = findFieldBox(field);
  if (!lit) {
    return undefined;
  }
  const { box, radius } = lit;
  const from = stopRing(box) ?? {
    offset: prefersReducedMotion() ? 2 : 8,
    alpha: 0,
  };
  box.setAttribute(SPOTLIGHT_ATTR, field.testID);
  // Lands with a slight settle.
  box.animate(
    [ringFrame(radius, from.offset, from.alpha), ringFrame(radius, 2, 1)],
    {
      duration: SPOTLIGHT_LAND_MS,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
      fill: 'forwards',
      id: SPOTLIGHT_ANIMATION_ID,
    },
  );
  return lit;
}

// Fades the ring out where it is.
function putOutFormField({ box, radius }: ILitBox) {
  const from = stopRing(box);
  if (!from) {
    box.removeAttribute(SPOTLIGHT_ATTR);
    return;
  }
  box
    .animate(
      [
        ringFrame(radius, from.offset, from.alpha),
        ringFrame(radius, from.offset, 0),
      ],
      {
        duration: SPOTLIGHT_FADE_MS,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        id: SPOTLIGHT_ANIMATION_ID,
      },
    )
    .finished.then(() => box.removeAttribute(SPOTLIGHT_ATTR))
    .catch(() => {
      // Lit again before it was out, which keeps the marker.
    });
}

// Keeps the given fields lit and puts them out when they change or the card
// goes away. The lists are module constants, so a render does not relight
// them.
function useFormFieldSpotlight(fields: IFormField[] | undefined) {
  useEffect(() => {
    if (!fields) {
      return undefined;
    }
    const lit = fields.flatMap((field) => {
      const box = lightFormField(field);
      return box ? [box] : [];
    });
    return () => lit.forEach(putOutFormField);
  }, [fields]);
}

function focusFormField(testID: string) {
  findVisible(testID)?.focus();
}

// ---------------------------------------------------------------------------
// How-to steps and product features

const AMOUNT_TEST_ID = 'swap-from-amount-input';
const AMOUNT_FIELDS: IFormField[] = [{ testID: AMOUNT_TEST_ID, minWidth: 300 }];
const TWAP_PACE_FIELDS: IFormField[] = [
  { testID: 'swap-twap-parts-input', minWidth: 120, parent: true },
];
const TWAP_PROTECTION_FIELDS: IFormField[] = [
  { testID: 'swap-twap-protection-input', minWidth: 300 },
];

export interface IIntroStep {
  title: string;
  desc: string;
  // The form fields the step is about. They light up while the pointer rests
  // on the step.
  fields?: IFormField[];
  // Pressing the step puts the cursor in this field.
  focusTestID?: string;
}

export function useTwapIntroSteps({
  intervalSeconds,
  numberOfParts,
  priceProtectionPercent,
}: {
  intervalSeconds: number;
  numberOfParts: number;
  priceProtectionPercent: number;
}): IIntroStep[] {
  const intl = useIntl();
  const everyText = `${intl.formatMessage({
    id: ETranslations.swap_twap_every__title,
  })} ${formatTwapDuration(intl, intervalSeconds)}`;
  const partsText = `${intl.formatMessage({
    id: ETranslations.swap_twap_over__title,
  })} ${intl.formatNumber(numberOfParts)} ${intl.formatMessage({
    id: ETranslations.swap_twap_parts_unit__title,
  })}`;
  return [
    {
      title: intl.formatMessage({
        id: ETranslations.swap_twap_intro_step_amount__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_step_amount__desc,
      }),
      fields: AMOUNT_FIELDS,
      focusTestID: AMOUNT_TEST_ID,
    },
    {
      title: intl.formatMessage({
        id: ETranslations.swap_twap_intro_step_pace__title,
      }),
      desc: `${everyText} · ${partsText}`,
      fields: TWAP_PACE_FIELDS,
    },
    {
      title: intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      }),
      desc: intl.formatMessage(
        { id: ETranslations.swap_twap_price_protection__desc },
        { percent: priceProtectionPercent },
      ),
      fields: TWAP_PROTECTION_FIELDS,
    },
  ];
}

export interface IIntroFeature {
  icon: IKeyOfIcons;
  title: string;
  desc: string;
}

export function useTwapFeatures(): IIntroFeature[] {
  const intl = useIntl();
  return [
    {
      icon: 'SplitSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_twap_intro_feature_split__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_feature_split__desc,
      }),
    },
    {
      icon: 'ClockTimeHistorySolid',
      title: intl.formatMessage({
        id: ETranslations.swap_twap_intro_feature_schedule__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_feature_schedule__desc,
      }),
    },
    {
      icon: 'ShieldCheckDoneSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_feature_protection__desc,
      }),
    },
  ];
}

// In the order the Swap demo tells them.
export function useSwapFeatures(): IIntroFeature[] {
  const intl = useIntl();
  return [
    {
      icon: 'HandCoinsSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_liquidity,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_liquidity_desc,
      }),
    },
    {
      icon: 'SplitSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_routing,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_routing_desc,
      }),
    },
    {
      icon: 'Shield2CheckSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_mev,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_mev_desc,
      }),
    },
  ];
}

// ---------------------------------------------------------------------------
// The card: the steps show while the pointer is over it, the product features
// otherwise.

const IntroCardHoverContext = createContext(false);

export function IntroCard({ children }: { children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  // Comes in quickly and leaves a moment later, so brushing past the edge
  // does not flick the content back and forth.
  const settled = useSettledValue(hovered, hovered ? 60 : 120);
  return (
    <YStack
      flex={1}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <IntroCardHoverContext.Provider value={settled}>
        {children}
      </IntroCardHoverContext.Provider>
    </YStack>
  );
}

// A control kept faint so it does not compete with the card. It firms up
// under the pointer, and with its ring for keyboard focus, so the ring is not
// faded along with it. Only the opacity fades; the fill under the pointer
// comes and goes at once, as on the app's other buttons.
const FAINT_CONTROL = {
  opacity: 0.45,
  hoverStyle: { opacity: 1, bg: '$bgHover' },
  pressStyle: { opacity: 1, bg: '$bgActive' },
  focusVisibleStyle: {
    opacity: 1,
    outlineColor: '$focusRing',
    outlineStyle: 'solid',
    outlineWidth: 2,
  },
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_OPACITY,
} as const;

// Plays the demo again from its start. Kept faint so it does not compete
// with the demo; it firms up under the pointer. A real button, so Tab
// reaches it and Enter or Space presses it.
// Hidden, it fades out and leaves the pointer and the tab order.
export function ReplayButton({
  onPress,
  hidden = false,
}: {
  onPress: () => void;
  hidden?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_refresh });
  return (
    <Stack
      render={<button type="button" aria-label={label} />}
      role="button"
      aria-label={label}
      bg="$transparent"
      borderWidth={0}
      p="$1"
      borderRadius="$full"
      cursor="pointer"
      {...FAINT_CONTROL}
      opacity={hidden ? 0 : FAINT_CONTROL.opacity}
      pointerEvents={hidden ? 'none' : undefined}
      focusable={!hidden}
      aria-hidden={hidden || undefined}
      onPress={onPress}
      testID="swap-intro-replay"
    >
      <Icon name="RefreshCcwOutline" size="$4" color="$iconSubdued" />
    </Stack>
  );
}

// A collapsible card's title, with the toggle across from its first line that
// collapses the card to its demo and expands it again. Its icon shows what a
// press does: arrows in to collapse, arrows out to expand. It is as faint as
// the replay button.
export function IntroHeader({
  lines,
  collapsed,
  onToggleCollapsed,
}: {
  lines: string[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({
    id: collapsed ? ETranslations.global_expand : ETranslations.global_collapse,
  });
  return (
    <XStack justifyContent="space-between" alignItems="flex-start" gap="$3">
      <IntroTitle lines={lines} />
      {/* As tall as the title's first line, so the toggle centers on it. */}
      <XStack h="$8" flexShrink={0} alignItems="center">
        <IconButton
          variant="tertiary"
          size="small"
          icon={
            collapsed
              ? 'ArrowExpandDiagonalOutline'
              : 'ArrowCollapseDiagonalOutline'
          }
          title={label}
          aria-label={label}
          hotKey
          {...FAINT_CONTROL}
          onPress={onToggleCollapsed}
          testID="swap-intro-collapse"
        />
      </XStack>
    </XStack>
  );
}

// A fill that fades in and out through its opacity, laid over its parent's
// own fill and under content that has a position of its own.
function FadeFill({
  color,
  shown,
  borderRadius,
}: {
  color: ColorTokens;
  shown: boolean;
  borderRadius: IStackProps['borderRadius'];
}) {
  return (
    <Stack
      position="absolute"
      top={0}
      right={0}
      bottom={0}
      left={0}
      borderRadius={borderRadius}
      bg={color}
      opacity={shown ? 1 : 0}
      transition="fast"
      animateOnly={ANIMATE_ONLY_OPACITY}
      pointerEvents="none"
      aria-hidden
    />
  );
}

// The circle fades from one fill to the other.
function StepNumber({ index, active }: { index: number; active: boolean }) {
  return (
    <Stack
      width="$7"
      height="$7"
      borderRadius="$full"
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
    >
      <FadeFill color="$bgSuccess" shown={!active} borderRadius="$full" />
      <FadeFill color="$bgSuccessStrong" shown={active} borderRadius="$full" />
      <SizableText
        position="relative"
        size="$bodyMdMedium"
        color={active ? '$textOnColor' : '$textSuccess'}
        transition="fast"
        animateOnly={ANIMATE_COLOR}
      >
        {index + 1}
      </SizableText>
    </Stack>
  );
}

// The row under the demo: three cells that show the product features, or the
// steps while the pointer is over the card. The cells stay put and their
// content switches in place at once, with no fade. Inside the card's frame
// they take the light fill the form's fields have, as the stage does.
// Collapsed, the cells keep the features' titles alone, a size up.
// A card with no steps keeps the features, and lights the one its demo is at.

// One of a cell's two contents. Both sit in the same grid area, so the
// taller one sets the cell's height whichever shows.
function CellLayer({
  visible,
  testID,
  children,
}: {
  visible: boolean;
  testID: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testID}
      aria-hidden={!visible}
      style={{
        gridArea: '1 / 1',
        opacity: visible ? 1 : 0,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  );
}

// The title grows as the details under it fold away.
const CELL_TITLE_GROWTH = {
  transition: `font-size ${COLLAPSE_MS}ms ${COLLAPSE_EASE}, line-height ${COLLAPSE_MS}ms ${COLLAPSE_EASE}`,
};

function CellContent({
  lead,
  title,
  desc,
  collapsed,
  wrap = false,
}: {
  lead: ReactNode;
  title: string;
  desc: string;
  collapsed: boolean;
  // Gives the title and the description a line more each, which the narrowest
  // windows need in some languages.
  wrap?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  return (
    <YStack gap="$1.5">
      {lead}
      <YStack>
        <SizableText
          size={collapsed ? '$bodyLgMedium' : '$bodyMdMedium'}
          numberOfLines={wrap ? 2 : 1}
          style={reduced ? undefined : CELL_TITLE_GROWTH}
        >
          {title}
        </SizableText>
        <Fold open={!collapsed}>
          {/* Three lines: some translations of the price protection rule
              need them. */}
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            numberOfLines={wrap ? 4 : 3}
          >
            {desc}
          </SizableText>
        </Fold>
      </YStack>
    </YStack>
  );
}

// A feature's icon on its circle, which turns solid while the demo is at the
// feature.
export function FeatureMark({
  icon,
  active = false,
}: {
  icon: IKeyOfIcons;
  active?: boolean;
}) {
  return (
    <Stack
      width="$7"
      height="$7"
      borderRadius="$full"
      alignItems="center"
      justifyContent="center"
      bg="$bgSuccess"
    >
      <FadeFill color="$bgSuccessStrong" shown={active} borderRadius="$full" />
      {/* Positioned, so the icon paints over the fill. */}
      <Stack position="relative">
        <Icon
          name={icon}
          size="$4"
          color={active ? '$iconOnColor' : '$iconSuccess'}
        />
      </Stack>
    </Stack>
  );
}

function StepLead({
  index,
  active,
  pointsAtField,
}: {
  index: number;
  active: boolean;
  pointsAtField: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <XStack alignItems="center" justifyContent="space-between">
      <StepNumber index={index} active={active} />
      {pointsAtField ? (
        <Stack
          x={active && !reducedMotion ? 2 : 0}
          y={active && !reducedMotion ? -2 : 0}
          transition="fast"
          animateOnly={ANIMATE_ONLY_TRANSFORM}
        >
          <Icon
            name="ArrowTopRightOutline"
            size="$4"
            color={active ? '$iconSuccess' : '$iconSubdued'}
          />
        </Stack>
      ) : null}
    </XStack>
  );
}

export function FeaturesOrSteps({
  features,
  steps,
  activeFeature,
  hoveredStep,
  settledStep,
  onHoverStep,
  collapsed,
}: {
  features: IIntroFeature[];
  // Left out when the cells always show the features.
  steps?: IIntroStep[];
  // The feature the demo is at, lit while the features show.
  activeFeature?: number;
  hoveredStep: number | undefined;
  // The step the pointer rests on. Its form fields light up, so sweeping
  // across the row does not flash a ring on each field it passes.
  settledStep: number | undefined;
  onHoverStep: (index: number | undefined) => void;
  // Shows the features' titles alone and does not answer the pointer.
  collapsed: boolean;
}) {
  const cardHovered = useContext(IntroCardHoverContext);
  const showSteps = !!steps && cardHovered && !collapsed;
  useFormFieldSpotlight(
    showSteps && settledStep !== undefined
      ? steps?.[settledStep]?.fields
      : undefined,
  );
  return (
    <XStack gap="$2">
      {features.map((feature, index) => {
        const step = steps?.[index];
        const active = showSteps
          ? hoveredStep === index
          : activeFeature === index;
        const focusTestID = showSteps ? step?.focusTestID : undefined;
        const onPress = focusTestID
          ? () => focusFormField(focusTestID)
          : undefined;
        return (
          <YStack
            key={index}
            testID={`swap-intro-cell-${index}`}
            flex={1}
            flexBasis={0}
            p="$2.5"
            borderRadius="$4"
            // The light fill the form's fields have.
            bg="$bgSubdued"
            pressStyle={onPress ? { bg: '$bgSuccess' } : undefined}
            cursor={onPress ? 'pointer' : 'default'}
            onMouseEnter={collapsed ? undefined : () => onHoverStep(index)}
            onMouseLeave={collapsed ? undefined : () => onHoverStep(undefined)}
            onPress={onPress}
          >
            {/* The tint, while the step or the feature is active. */}
            <FadeFill
              color="$bgSuccessSubdued"
              shown={active}
              borderRadius="$4"
            />
            {/* Positioned, so the content paints over the fills. Its column is
                the cell's width, so a long title is cut short there instead
                of running into the next cell. */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr)',
                position: 'relative',
              }}
            >
              <CellLayer
                visible={!showSteps}
                testID={`swap-intro-feature-${index}`}
              >
                <CellContent
                  lead={
                    <FeatureMark
                      icon={feature.icon}
                      active={!showSteps && active}
                    />
                  }
                  title={feature.title}
                  desc={feature.desc}
                  collapsed={collapsed}
                  // Nothing folds or swaps in a cell without a step, so its
                  // copy can take the lines a narrow window needs.
                  wrap={!steps}
                />
              </CellLayer>
              {step ? (
                <CellLayer
                  visible={showSteps}
                  testID={`swap-intro-step-${index}`}
                >
                  <CellContent
                    lead={
                      <StepLead
                        index={index}
                        active={active}
                        pointsAtField={!!step.fields}
                      />
                    }
                    title={step.title}
                    desc={step.desc}
                    collapsed={collapsed}
                  />
                </CellLayer>
              ) : null}
            </div>
          </YStack>
        );
      })}
    </XStack>
  );
}
