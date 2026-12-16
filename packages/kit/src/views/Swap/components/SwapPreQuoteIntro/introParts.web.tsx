// Parts shared by the pre-quote intro cards: the demo's runs, the product
// features and their cells, and the replay control.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, XStack, YStack } from '@onekeyhq/components';
import type {
  ColorTokens,
  IKeyOfIcons,
  IStackProps,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';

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

// The demo's runs and the features under it. The demo plays by itself when
// the user comes to the card: as it opens (`playsFirst`), and on each return
// from another page. Then it rests on its last moment, and plays again
// whenever the page is left alone for REPEAT_AFTER_MS. It does not start under
// a dialog, in a window without the focus, or while the pointer holds it at a
// feature. With reduced motion it never plays. The replay button plays it at
// once.
//
// A feature pointed at holds the demo at its moment. When the pointer leaves
// it, a run it stopped starts again from its start, while after a run has
// ended the demo goes back to its last moment.
export function useIntroRuns(playsFirst: boolean) {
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
  useReturnToSwap(playAgain);
  useIdleCall(
    inFront && !reduced && !playing && hoveredFeature === undefined,
    playAgain,
  );
  return {
    autoPlay,
    replay,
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
        id: ETranslations.swap_twap_intro_step_pace__title,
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

// The row under the demo: a cell per feature, in the order the demo tells them.
// The one it is at lights up, and pointing at one holds the demo there. Inside
// the card's frame they take the light fill the form's fields have, as the
// stage does.
export function FeatureCells({
  features,
  activeFeature,
  onHoverFeature,
}: {
  features: IIntroFeature[];
  activeFeature: number;
  onHoverFeature: (index: number | undefined) => void;
}) {
  return (
    <XStack gap="$2">
      {features.map((feature, index) => {
        const active = activeFeature === index;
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
              gap="$1.5"
              testID={`swap-intro-feature-${index}`}
            >
              <FeatureMark icon={feature.icon} active={active} />
              <YStack>
                {/* The lines that the narrowest windows need in some
                    languages. */}
                <SizableText size="$bodyMdMedium" numberOfLines={2}>
                  {feature.title}
                </SizableText>
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={4}
                >
                  {feature.desc}
                </SizableText>
              </YStack>
            </YStack>
          </YStack>
        );
      })}
    </XStack>
  );
}
