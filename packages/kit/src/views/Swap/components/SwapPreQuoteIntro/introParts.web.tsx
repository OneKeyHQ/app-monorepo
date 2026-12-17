// Parts shared by the pre-quote intro cards: the demo's runs, the product
// features and their cells, and the replay control.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, XStack, YStack } from '@onekeyhq/components';
import type {
  ColorTokens,
  IKeyOfIcons,
  IStackProps,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';

import { ENTER_PAUSE_MS } from './introStage.web';

function prefersReducedMotion() {
  if (typeof globalThis.matchMedia !== 'function') {
    return false;
  }
  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function usePrefersReducedMotion() {
  return useMemo(() => prefersReducedMotion(), []);
}

// The demo follows a feature only once the pointer rests on it, so passing over
// the cells on the way elsewhere does not flick it through each one.
export const FEATURE_SETTLE_MS = 100;
// It stays with the feature for a while after the pointer has left all of them:
// the pointer covers the text it points at, so people move it away to read.
export const FEATURE_LINGER_MS = 1200;

// Whether the user has left the app's trade tab for another one, and a call as
// they do. A dialog over the page is no such leave.
function useAwayFromSwap(onLeave: () => void) {
  const [away, setAway] = useState(false);
  // Read by the listener, which can run again before the state has rendered.
  const awayNow = useRef(false);
  useListenTabFocusState(ETabRoutes.Swap, (isFocus) => {
    if (isFocus === awayNow.current) {
      awayNow.current = !isFocus;
      setAway(!isFocus);
      if (!isFocus) {
        onLeave();
      }
    }
  });
  return away;
}

// The cards whose demo has played since the app started. A card is gone while
// another tab inside the trade page is open, so it cannot remember this itself.
const playedCards = new Set<string>();

// The demo's runs and the features under it. The demo plays by itself the
// first time its card opens (`playsFirst`), and on each return from another of
// the app's tabs. Then it rests on its last moment: switching the tabs inside
// the trade page does not play it again. With reduced motion it never plays.
// The replay button plays it at once.
//
// A run that plays as the user comes to the card starts with a pause
// (`entering`). The one for their return is set up as they leave, and waits for
// them (`held`), so they come back to an empty stage and not to the old moment.
//
// A feature pointed at, or reached with the keyboard, holds the demo at its
// moment, and for a while after it is left. Then a run it stopped starts again
// from its start, while after a run has ended the demo goes back to its last
// moment.
export function useIntroRuns(card: 'swap' | 'twap', playsFirst: boolean) {
  const reduced = usePrefersReducedMotion();
  // Read as the card mounts; later runs go through `replay`.
  const [autoPlay] = useState(() => playsFirst && !playedCards.has(card));
  const [{ replay, entering }, setRun] = useState({
    replay: 0,
    entering: true,
  });
  // The last run that played to its end, as the stage loop reports it. A
  // first run that does not play counts as ended.
  const [endedRun, setEndedRun] = useState(autoPlay ? -1 : 0);
  const playing = !reduced && endedRun !== replay;
  // The pointer's and the keyboard's apart, so leaving a feature with one does
  // not let go of the other's. Between two, the one that moved last counts.
  const [{ hovered, focused, byKeyboard }, setPointed] = useState<{
    hovered?: number;
    focused?: number;
    byKeyboard: boolean;
  }>({ byKeyboard: false });
  const pointedFeature = byKeyboard
    ? (focused ?? hovered)
    : (hovered ?? focused);
  const setHoveredFeature = useCallback((index: number | undefined) => {
    setPointed((previous) => ({
      ...previous,
      hovered: index,
      byKeyboard: false,
    }));
  }, []);
  const setFocusedFeature = useCallback((index: number | undefined) => {
    setPointed((previous) => ({
      ...previous,
      focused: index,
      byKeyboard: true,
    }));
  }, []);
  // The feature the demo is held at.
  const [settledFeature, setSettledFeature] = useState<number | undefined>();
  // A new run lets the feature go in the same update, so the stage goes straight
  // to the start instead of first going on from the feature's moment.
  const startRun = useCallback((asEntering: boolean) => {
    setSettledFeature(undefined);
    setRun((previous) => ({
      replay: previous.replay + 1,
      entering: asEntering,
    }));
  }, []);
  const playAgain = useCallback(() => startRun(false), [startRun]);
  useEffect(() => {
    if (pointedFeature === settledFeature) {
      return undefined;
    }
    const leaving = pointedFeature === undefined;
    const timer = setTimeout(
      () => {
        if (leaving && playing) {
          playAgain();
        } else {
          setSettledFeature(pointedFeature);
        }
      },
      leaving ? FEATURE_LINGER_MS : FEATURE_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [pointedFeature, settledFeature, playing, playAgain]);
  const held = useAwayFromSwap(() => startRun(true));
  useEffect(() => {
    if (!playing || held) {
      return undefined;
    }
    // Any run counts, the user's own replay too. One with a pause counts only
    // once that is over, with the user there: a card can come and go before
    // anyone sees it, as the app opens on another tab inside the trade page or
    // loads the trade page ahead of time.
    const timer = setTimeout(
      () => playedCards.add(card),
      entering ? ENTER_PAUSE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [card, entering, held, playing]);
  return {
    autoPlay,
    replay,
    entering,
    held,
    playAgain,
    onRunEnd: setEndedRun,
    playing,
    pointedFeature,
    setHoveredFeature,
    setFocusedFeature,
    settledFeature,
  };
}

// ---------------------------------------------------------------------------
// Product features

export interface IIntroFeature {
  icon: IKeyOfIcons;
  title: string;
  // A full sentence that says what the title means. It takes the title's place,
  // so it has to make sense without it.
  desc: string;
}

// In the order the TWAP demo tells them.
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

// Plays the demo again from its start. Kept faint so it does not compete
// with the demo. It firms up under the pointer, and with its ring for keyboard
// focus, so the ring is not faded along with it. Only the opacity fades; the
// fill under the pointer comes and goes at once, as on the app's other
// buttons. A real button, so Tab reaches it and Enter or Space presses it.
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
      opacity={0.45}
      hoverStyle={{ opacity: 1, bg: '$bgHover' }}
      pressStyle={{ opacity: 1, bg: '$bgActive' }}
      focusVisibleStyle={{
        opacity: 1,
        outlineColor: '$focusRing',
        outlineStyle: 'solid',
        outlineWidth: 2,
      }}
      transition="quick"
      animateOnly={ANIMATE_ONLY_OPACITY}
      focusable
      onPress={onPress}
      testID="swap-intro-replay"
    >
      <Icon name="RefreshCcwOutline" size="$4" color="$iconSubdued" />
    </Stack>
  );
}

// A fill that fades in and out through its opacity, laid over its parent's
// own fill and under content that has a position of its own.
// Not background-color: Chrome runs that transition on the compositor, which
// can paint its start color again for a frame as it ends, a flash.
function FadeFill({
  color,
  shown,
  borderRadius,
  children,
}: {
  color: ColorTokens;
  shown: boolean;
  borderRadius: IStackProps['borderRadius'];
  // What fades along with the fill, at its center.
  children?: ReactNode;
}) {
  return (
    <Stack
      position="absolute"
      top={0}
      right={0}
      bottom={0}
      left={0}
      borderRadius={borderRadius}
      alignItems="center"
      justifyContent="center"
      bg={color}
      opacity={shown ? 1 : 0}
      transition="fast"
      animateOnly={ANIMATE_ONLY_OPACITY}
      pointerEvents="none"
      aria-hidden
    >
      {children}
    </Stack>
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
      <Icon name={icon} size="$4" color="$iconSuccess" />
      {/* Over the icon, with the icon in its other color, so the two colors
          fade into each other. */}
      <FadeFill color="$bgSuccessStrong" shown={active} borderRadius="$full">
        <Icon name={icon} size="$4" color="$iconOnColor" />
      </FadeFill>
    </Stack>
  );
}

// The new text comes in as the last of the old one goes, since two texts over
// each other cannot be read, and glides on for a while after it can be read, as
// the action button's label does.
const TEXT_OUT_MS = 180;
const TEXT_IN_DELAY_MS = 150;
const TEXT_IN_MS = 280;
const TEXT_GLIDE_MS = 420;
const TEXT_GLIDE_EASING = 'cubic-bezier(0.33, 1, 0.68, 1)';

// One of a cell's two texts. They share a grid area, so the cell is always as
// tall as the taller one needs and does not move as they change places.
function CellText({
  id,
  shown,
  hiddenY,
  children,
}: {
  id: string;
  shown: boolean;
  // How far from its place it goes as it leaves, and comes from.
  hiddenY: number;
  children: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const motion = shown
    ? `opacity ${TEXT_IN_MS}ms ease-out ${TEXT_IN_DELAY_MS}ms, transform ${TEXT_GLIDE_MS}ms ${TEXT_GLIDE_EASING} ${TEXT_IN_DELAY_MS}ms`
    : `opacity ${TEXT_OUT_MS}ms ease-in-out, transform ${TEXT_OUT_MS}ms ease-in`;
  return (
    <div
      id={id}
      style={{
        gridArea: '1 / 1',
        minWidth: 0,
        // Makes the text a block, so its own line height counts.
        display: 'flex',
        opacity: shown ? 1 : 0,
        transform: shown || reduced ? undefined : `translateY(${hiddenY}px)`,
        transition: reduced ? undefined : motion,
      }}
    >
      {children}
    </div>
  );
}

// The row under the demo: a cell per feature, in the order the demo tells them.
// The one it is at lights up, and pointing at one, or reaching it with the
// keyboard, holds the demo there. A cell shows only its title until the demo is
// held at it; then its sentence takes the title's place. Inside the card's
// frame they take the light fill the form's fields have, as the stage does.
export function FeatureCells({
  features,
  activeFeature,
  explainedFeature,
  onHoverFeature,
  onFocusFeature,
}: {
  features: IIntroFeature[];
  activeFeature: number;
  explainedFeature: number | undefined;
  onHoverFeature: (index: number | undefined) => void;
  onFocusFeature: (index: number | undefined) => void;
}) {
  const id = useId();
  return (
    <XStack gap="$2">
      {features.map((feature, index) => {
        const active = activeFeature === index;
        const explained = explainedFeature === index;
        const titleId = `${id}title-${index}`;
        const descId = `${id}desc-${index}`;
        return (
          <YStack
            key={feature.icon}
            testID={`swap-intro-cell-${index}`}
            flex={1}
            flexBasis={0}
            p="$2.5"
            borderRadius="$4"
            bg="$bgSubdued"
            cursor="default"
            role="group"
            // A group does not take its name from the text in it.
            aria-labelledby={titleId}
            aria-describedby={descId}
            tabIndex={0}
            focusVisibleStyle={{
              outlineColor: '$focusRing',
              outlineStyle: 'solid',
              outlineWidth: 2,
            }}
            onMouseEnter={() => onHoverFeature(index)}
            onMouseLeave={() => onHoverFeature(undefined)}
            onFocus={(event) => {
              // A click focuses the cell too, and its text would then stay
              // after the pointer has left.
              if (event.currentTarget.matches(':focus-visible')) {
                onFocusFeature(index);
              }
            }}
            onBlur={() => onFocusFeature(undefined)}
          >
            <FadeFill
              color="$bgSuccessSubdued"
              shown={active}
              borderRadius="$4"
            />
            {/* Positioned, so the content paints over the fills. */}
            <YStack
              position="relative"
              flex={1}
              justifyContent="space-between"
              gap="$1.5"
              testID={`swap-intro-feature-${index}`}
            >
              <FeatureMark icon={feature.icon} active={active} />
              {/* As many lines as a narrow window needs in any language: the
                  cell has room for the taller text, and nothing shows what a
                  limit would cut off. */}
              <div style={{ display: 'grid', alignItems: 'end' }}>
                <CellText id={titleId} shown={!explained} hiddenY={-6}>
                  <SizableText size="$bodyMdMedium">
                    {feature.title}
                  </SizableText>
                </CellText>
                <CellText id={descId} shown={explained} hiddenY={8}>
                  <SizableText size="$bodySm">{feature.desc}</SizableText>
                </CellText>
              </div>
            </YStack>
          </YStack>
        );
      })}
    </XStack>
  );
}
