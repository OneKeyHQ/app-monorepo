// Parts shared by the pre-quote intro cards: the demo's runs, the product
// features and their cells, and the replay control.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

// Follows a hovered item only once the pointer rests on it, so passing over
// the cells on the way elsewhere does not flick the demo through each one.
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
// A feature pointed at holds the demo at its moment. When the pointer leaves
// it, a run it stopped starts again from its start, while after a run has
// ended the demo goes back to its last moment.
export function useIntroRuns(card: 'swap' | 'twap', playsFirst: boolean) {
  const reduced = usePrefersReducedMotion();
  // Read as the card mounts; later runs go through `replay`.
  const [autoPlay] = useState(() => playsFirst && !playedCards.has(card));
  useEffect(() => {
    if (!autoPlay) {
      return undefined;
    }
    // Only once its pause is over: as the app opens on another tab inside the
    // trade page, a card can come and go before anyone sees it.
    const timer = setTimeout(() => playedCards.add(card), ENTER_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [autoPlay, card]);
  const [{ replay, entering }, setRun] = useState({
    replay: 0,
    entering: true,
  });
  // The last run that played to its end, as the stage loop reports it. A
  // first run that does not play counts as ended.
  const [endedRun, setEndedRun] = useState(autoPlay ? -1 : 0);
  const playing = !reduced && endedRun !== replay;
  const startRun = useCallback(
    (asEntering: boolean) =>
      setRun((previous) => ({
        replay: previous.replay + 1,
        entering: asEntering,
      })),
    [],
  );
  const playAgain = useCallback(() => startRun(false), [startRun]);
  const [hoveredFeature, setHoveredFeature] = useState<number | undefined>();
  // In the same update that lets the feature go, so the stage goes straight
  // to the start instead of first going on from the feature's moment.
  const replayOnLeave = useCallback(
    (feature: number | undefined) => {
      if (feature === undefined && playing) {
        playAgain();
      }
    },
    [playAgain, playing],
  );
  const settledFeature = useSettledValue(hoveredFeature, 100, replayOnLeave);
  const held = useAwayFromSwap(() => startRun(true));
  return {
    autoPlay,
    replay,
    entering,
    held,
    playAgain,
    onRunEnd: setEndedRun,
    playing,
    hoveredFeature,
    setHoveredFeature,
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

const TEXT_OUT_MS = 80;
const TEXT_IN_MS = 180;

// One of a cell's two texts. They share a grid area, so the cell is always as
// tall as the taller one needs and does not move as they change places. The old
// one is gone before the new one comes in: two texts fading through each other
// cannot be read.
function CellText({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const fade = shown
    ? `opacity ${TEXT_IN_MS}ms ease-out ${TEXT_OUT_MS}ms`
    : `opacity ${TEXT_OUT_MS}ms ease-out`;
  return (
    <div
      style={{
        gridArea: '1 / 1',
        minWidth: 0,
        opacity: shown ? 1 : 0,
        transition: reduced ? undefined : fade,
      }}
    >
      {children}
    </div>
  );
}

// The row under the demo: a cell per feature, in the order the demo tells them.
// The one it is at lights up, and pointing at one holds the demo there. A cell
// shows only its title until the demo is held at it; then its sentence takes
// the title's place. Inside the card's frame they take the light fill the
// form's fields have, as the stage does.
export function FeatureCells({
  features,
  activeFeature,
  explainedFeature,
  onHoverFeature,
}: {
  features: IIntroFeature[];
  activeFeature: number;
  explainedFeature: number | undefined;
  onHoverFeature: (index: number | undefined) => void;
}) {
  return (
    <XStack gap="$2">
      {features.map((feature, index) => {
        const active = activeFeature === index;
        const explained = explainedFeature === index;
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
            onMouseEnter={() => onHoverFeature(index)}
            onMouseLeave={() => onHoverFeature(undefined)}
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
              {/* The lines that the narrowest windows need in some
                  languages. */}
              <div style={{ display: 'grid', alignItems: 'end' }}>
                <CellText shown={!explained}>
                  <SizableText size="$bodyMdMedium" numberOfLines={2}>
                    {feature.title}
                  </SizableText>
                </CellText>
                <CellText shown={explained}>
                  <SizableText size="$bodySm" numberOfLines={4}>
                    {feature.desc}
                  </SizableText>
                </CellText>
              </div>
            </YStack>
          </YStack>
        );
      })}
    </XStack>
  );
}
