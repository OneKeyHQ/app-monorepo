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
  useState,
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
  useThemeName,
} from '@onekeyhq/components';
import type {
  ColorTokens,
  IKeyOfIcons,
  IStackProps,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { useCardEdgeProps } from '@onekeyhq/kit/src/hooks/useCardSurface';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatTwapDuration } from '../../twap/utils/twapDisplayUtils';

import { IntroTitle } from './introStage.web';

// The web animation driver writes animateOnly keys into the CSS `transition`
// property as they are, so color keys must be CSS property names.
const ANIMATE_BG = ['background-color'];
const ANIMATE_COLOR = ['color'];
const ANIMATE_BG_OPACITY = ['background-color', 'opacity'];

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

// The demo's runs and the steps under it. The first run plays by itself, and
// the replay button plays it again from its start. A run always plays
// through: until it ends, the stage does not answer the pointer, so the demo
// calls its stage hover off while `playing`. The steps may stop a run; when
// the pointer leaves them, a stopped run starts again from its start, while
// after a run has ended the demo goes back to its last moment.
//
// Collapsed, the card shows its demo alone: the demo goes on from where it
// is, does not answer the pointer, has no replay, and its captions go. The
// panel around the card hears of it, to drop its minimum height so the card
// shrinks to what it shows.
export function useIntroRuns(onCollapsedChange?: (collapsed: boolean) => void) {
  const reduced = usePrefersReducedMotion();
  const [replay, setReplay] = useState(0);
  // The last run that played to its end, as the stage loop reports it.
  const [endedRun, setEndedRun] = useState(-1);
  const playing = !reduced && endedRun !== replay;
  const playAgain = useCallback(
    () => setReplay((previous) => previous + 1),
    [],
  );
  const [collapsed, setCollapsed] = useState(false);
  const toggleCollapsed = useCallback(
    () => setCollapsed((previous) => !previous),
    [],
  );
  // Before paint, so the panel shrinks in the frame the captions go. A card
  // that goes leaves its panel expanded, ready for when it comes back.
  useLayoutEffect(() => {
    onCollapsedChange?.(collapsed);
    return () => onCollapsedChange?.(false);
  }, [collapsed, onCollapsedChange]);
  const [hoveredStep, setHoveredStep] = useState<number | undefined>();
  // In the same update that lets the step go, so the stage goes straight
  // to the start instead of first going on from the step's moment.
  const replayOnLeave = useCallback(
    (step: number | undefined) => {
      if (step === undefined && playing) {
        playAgain();
      }
    },
    [playAgain, playing],
  );
  const settledStep = useSettledValue(hoveredStep, 100, replayOnLeave);
  return {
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
const PAIR_FIELDS: IFormField[] = [
  { testID: 'swap-from-token-selector' },
  { testID: 'swap-to-token-selector' },
];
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

export function useSwapIntroSteps(): IIntroStep[] {
  const intl = useIntl();
  return [
    {
      title: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_pair__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_pair__desc,
      }),
      fields: PAIR_FIELDS,
    },
    {
      title: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_amount__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_amount__desc,
      }),
      fields: AMOUNT_FIELDS,
      focusTestID: AMOUNT_TEST_ID,
    },
    {
      title: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_quote__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_intro_step_quote__desc,
      }),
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

export function useSwapFeatures(): IIntroFeature[] {
  const intl = useIntl();
  return [
    {
      icon: 'Shield2CheckSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_mev,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_mev_desc,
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
      icon: 'HandCoinsSolid',
      title: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_liquidity,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_panel_feature_liquidity_desc,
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
// faded along with it.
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
  animateOnly: ANIMATE_BG_OPACITY,
} as const;

// Plays the demo again from its start. Kept faint so it does not compete
// with the demo; it firms up under the pointer. A real button, so Tab
// reaches it and Enter or Space presses it.
export function ReplayButton({ onPress }: { onPress: () => void }) {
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
      onPress={onPress}
      testID="swap-intro-replay"
    >
      <Icon name="RefreshCcwOutline" size="$4" color="$iconSubdued" />
    </Stack>
  );
}

// The card's title, with the toggle across from its first line that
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

function StepNumber({ index, active }: { index: number; active: boolean }) {
  return (
    <Stack
      width="$7"
      height="$7"
      borderRadius="$full"
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      bg={active ? '$bgSuccessStrong' : '$bgSuccess'}
      transition="fast"
      animateOnly={ANIMATE_BG}
    >
      <SizableText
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
// content switches in place at once, with no fade. The card has a fill of its
// own, so cells take the page color to stand out from it.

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

function CellContent({
  lead,
  title,
  desc,
}: {
  lead: ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <YStack gap="$1.5">
      {lead}
      <YStack>
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {title}
        </SizableText>
        {/* Three lines: some translations of the price protection rule
            need them. */}
        <SizableText size="$bodySm" color="$textSubdued" numberOfLines={3}>
          {desc}
        </SizableText>
      </YStack>
    </YStack>
  );
}

function FeatureLead({ icon }: { icon: IKeyOfIcons }) {
  return (
    <Stack
      width="$7"
      height="$7"
      borderRadius="$full"
      alignItems="center"
      justifyContent="center"
      bg="$bgSuccess"
    >
      <Icon name={icon} size="$4" color="$iconSuccess" />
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

// The app's card edge (useCardEdgeProps) at half strength, for the cells
// while the card is collapsed.
const COLLAPSED_CELL_EDGE = {
  light:
    '0 0 0 1px rgba(0, 0, 0, 0.03), 0 1px 3px rgba(0, 0, 0, 0.025), 0 4px 10px -4px rgba(0, 0, 0, 0.03)',
  dark: '0 0 0 1px rgba(255, 255, 255, 0.045)',
} as const;

export function FeaturesOrSteps({
  features,
  steps,
  hoveredStep,
  settledStep,
  onHoverStep,
  collapsed,
}: {
  features: IIntroFeature[];
  steps: IIntroStep[];
  hoveredStep: number | undefined;
  // The step the pointer rests on. Its form fields light up, so sweeping
  // across the row does not flash a ring on each field it passes.
  settledStep: number | undefined;
  onHoverStep: (index: number | undefined) => void;
  // Shows the features only and does not answer the pointer.
  collapsed: boolean;
}) {
  const cardHovered = useContext(IntroCardHoverContext);
  const showSteps = cardHovered && !collapsed;
  useFormFieldSpotlight(
    showSteps && settledStep !== undefined
      ? steps[settledStep]?.fields
      : undefined,
  );
  // A faint shadow stands in for the edge, as on the app's other cards.
  // Collapsed, the cells step back behind the demo with half of it.
  const edgeProps = useCardEdgeProps();
  const themeName = useThemeName();
  const cellEdgeProps = collapsed
    ? {
        style: {
          boxShadow:
            COLLAPSED_CELL_EDGE[
              themeName.startsWith('dark') ? 'dark' : 'light'
            ],
        },
      }
    : edgeProps;
  return (
    <XStack gap="$2">
      {features.map((feature, index) => {
        const step = steps[index];
        const active = showSteps && hoveredStep === index;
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
            {...cellEdgeProps}
            bg={active ? '$bgSuccessSubdued' : '$bgApp'}
            pressStyle={onPress ? { bg: '$bgSuccess' } : undefined}
            transition="fast"
            animateOnly={ANIMATE_BG}
            cursor={onPress ? 'pointer' : 'default'}
            onMouseEnter={collapsed ? undefined : () => onHoverStep(index)}
            onMouseLeave={collapsed ? undefined : () => onHoverStep(undefined)}
            onPress={onPress}
          >
            <div style={{ display: 'grid' }}>
              <CellLayer
                visible={!showSteps}
                testID={`swap-intro-feature-${index}`}
              >
                <CellContent
                  lead={<FeatureLead icon={feature.icon} />}
                  title={feature.title}
                  desc={feature.desc}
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
