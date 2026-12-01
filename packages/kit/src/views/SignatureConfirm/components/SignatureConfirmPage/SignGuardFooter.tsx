import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { AccessibilityInfo } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import {
  AndroidHaptics,
  Checkbox,
  Haptics,
  Icon,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps, IKeyOfIcons } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  CONFIRM_HAIRLINE,
  CONFIRM_WIDE_LINE,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { SignGuardBorderBeam } from './SignGuardBorderBeam';
import { MeasuredWords, SignGuardButton } from './SignGuardButton';
import { SIGN_GUARD_CARD_FROM, SIGN_GUARD_GROW } from './signGuardCard';
import {
  SignGuardButtonBacking,
  SignGuardCardContent,
  SignGuardCardPart,
  SignGuardCardSurface,
  SignGuardFindingsBox,
} from './SignGuardCardParts';
import { SIGN_GUARD_EASE_OUT } from './SignGuardWords';

import type {
  ISignGuardLine,
  ISignGuardTone,
  ISignGuardVerdict,
} from './signGuardVerdict';
import type { HostInstance, LayoutChangeEvent } from 'react-native';

const NO_LINES: ISignGuardLine[] = [];
// A card with nothing to tick puts a live Confirm where the checking button was: a press already on its way as the card
// lands would sign before it is read. Nothing shows it, since the button is as it should be once the eye gets there.
const GUARD_MS = 500;

export type ISignGuardFooterState = {
  // The check, or the request itself, runs for the first time: the button holds SignGuard's logo.
  isChecking: boolean;
  // It runs again after that, with what it last said still on screen.
  isWaiting: boolean;
  lines: ISignGuardLine[];
  isCard: boolean;
  isRed: boolean;
  isTickNeeded: boolean;
  isGrowing: boolean;
  isGuarded: boolean;
  // The card is about a row of the page.
  hasFlaggedRow: boolean;
  // What the tick accepts.
  key: string;
  // What a screen reader hears as the card lands.
  heard: string[];
};

function land(tone: ISignGuardTone) {
  // Nothing was found: it lands without a haptic.
  if (tone === 'neutral') {
    return;
  }
  if (platformEnv.isNativeAndroid) {
    // Android's own constant for a finding (A2.1); an older phone the nearest older one.
    Haptics.android(AndroidHaptics.Reject, AndroidHaptics.Long_Press);
  } else if (tone === 'critical') {
    Haptics.error();
  } else {
    Haptics.warning();
  }
}

// What the request's footer is at: checking, then the action, or the card of what was found. Once the request has been
// checked and has loaded, its footer never goes back to checking: what runs again keeps what it last said on screen.
export function useSignGuardFooter({
  verdict,
  isPending,
  isLoading,
  requestKey,
  isInFront,
}: {
  // What SignGuard last said about this request; nothing until it has.
  verdict: ISignGuardVerdict | undefined;
  isPending: boolean;
  isLoading: boolean;
  requestKey: string;
  // No page is open over the request: the card is seen to land.
  isInFront: boolean;
}): ISignGuardFooterState {
  const isRunning = !verdict || isPending || isLoading;
  const [landedKey, setLandedKey] = useState<string>();
  const isLanded = landedKey === requestKey;
  if (!isRunning && !isLanded) {
    setLandedKey(requestKey);
  }
  const landed = isLanded ? verdict : undefined;
  const lines = landed?.lines ?? NO_LINES;
  const isCard = lines.length > 0;
  const isTickNeeded = Boolean(isCard && landed?.isTickNeeded);

  const [seen, setSeen] = useState({
    isCard,
    isGrowing: false,
    isGuarded: false,
  });
  if (seen.isCard !== isCard) {
    const isLanding = isCard && isInFront;
    setSeen({
      isCard,
      isGrowing: isLanding,
      isGuarded: isLanding && !isTickNeeded,
    });
  }
  useEffect(() => {
    if (!seen.isGrowing) {
      return undefined;
    }
    const timer = setTimeout(
      () => setSeen((current) => ({ ...current, isGrowing: false })),
      SIGN_GUARD_GROW.doneMs,
    );
    return () => clearTimeout(timer);
  }, [seen.isGrowing]);
  useEffect(() => {
    if (!seen.isGuarded) {
      return undefined;
    }
    const timer = setTimeout(
      () => setSeen((current) => ({ ...current, isGuarded: false })),
      GUARD_MS,
    );
    return () => clearTimeout(timer);
  }, [seen.isGuarded]);

  const heard = useMemo(
    () =>
      lines.map(({ title, reason }) =>
        [title, reason].filter(Boolean).join('. '),
      ),
    [lines],
  );
  const feltKeyRef = useRef<string | undefined>(undefined);
  const key = landed?.key ?? '';
  const worst = lines[0]?.tone;
  useEffect(() => {
    if (!worst || feltKeyRef.current === key) {
      return;
    }
    feltKeyRef.current = key;
    land(worst);
    if (platformEnv.isNative) {
      AccessibilityInfo.announceForAccessibility(heard.join('. '));
    }
  }, [heard, key, worst]);

  return {
    isChecking: isRunning && !isLanded,
    isWaiting: isRunning && isLanded,
    lines,
    isCard,
    isRed: worst === 'critical',
    isTickNeeded,
    isGrowing: isCard && seen.isGrowing,
    isGuarded: isCard && seen.isGuarded,
    hasFlaggedRow: Boolean(isCard && landed?.hasFlaggedRow),
    key,
    heard,
  };
}

// Two marks: a circled question mark for what isn't known, a triangle for what was found, amber or red by how bad.
const LINE: Record<
  ISignGuardTone,
  { icon: IKeyOfIcons; iconColor: IIconProps['color'] }
> = {
  neutral: { icon: 'QuestionmarkSolid', iconColor: '$iconSubdued' },
  caution: { icon: 'ErrorSolid', iconColor: '$iconCaution' },
  critical: { icon: 'ErrorSolid', iconColor: '$iconCritical' },
};

// What was found: each finding has its mark on the card's left edge and its words on a second one.
function Findings({ lines }: { lines: ISignGuardLine[] }) {
  return lines.map((line) => (
    <XStack key={line.id} gap="$2" alignItems="flex-start">
      <Icon
        name={LINE[line.tone].icon}
        size="$5"
        color={LINE[line.tone].iconColor}
      />
      <YStack flex={1} minWidth={0} gap="$0.5">
        <SizableText
          size="$bodyMdMedium"
          color={line.tone === 'critical' ? '$textCritical' : '$text'}
        >
          {line.title}
        </SizableText>
        {line.reason ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {line.reason}
          </SizableText>
        ) : null}
      </YStack>
    </XStack>
  ));
}

// The tick's square, for the ring that leaves it: at its row's top left.
const SQUARE = { size: 20, radius: 4 };
const SHAKE = [-4, 4, -3, 2, 0];
const SHAKE_MS = 280;
const RING_MS = 500;
const RING_GROWTH = 0.6;
// With Reduce Motion the ring stands still around the square as it fades.
const STILL_RING_SCALE = 1.4;

// Pressed over more than its 20 pt of words: 44 on a small screen, clear of the button under it; about the button's own
// height in the modal.
const TICK_PAD = {
  wide: { px: '$0', py: '$2', my: '$-2' },
  narrow: { px: '$0', py: '$3', my: '$-3' },
} as const;

// "Proceed at my own risk", which the button waits for. A press on the button while it isn't ticked points at it: its row
// shakes, a ring leaves its square, and the focus moves to it, so a keyboard and a screen reader land on what's missing.
function Tick({
  isTicked,
  nudge,
  describedBy,
  disabled,
  testID,
  onChange,
}: {
  isTicked: boolean;
  // Counts the presses that point here.
  nudge: number;
  describedBy?: string;
  disabled: boolean;
  testID: string;
  onChange: (isTicked: boolean) => void;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const reduceMotion = useReducedMotion();
  const ref = useRef<TamaguiElement | null>(null);
  const shift = useSharedValue(0);
  const ring = useSharedValue(1);
  useEffect(() => {
    if (!nudge) {
      return;
    }
    // Left to the system, Reanimated drops a fade too with Reduce Motion.
    ring.value = withSequence(
      ReduceMotion.Never,
      withTiming(0, { duration: 0 }),
      withTiming(1, {
        duration: RING_MS,
        easing: reduceMotion ? Easing.linear : SIGN_GUARD_EASE_OUT,
      }),
    );
    if (!reduceMotion) {
      shift.value = withSequence(
        ...SHAKE.map((x) =>
          withTiming(x, { duration: SHAKE_MS / SHAKE.length }),
        ),
      );
    }
    const row = ref.current as unknown;
    if (!platformEnv.isNative) {
      (row as HTMLElement | null)
        ?.querySelector<HTMLElement>('[role="checkbox"]')
        ?.focus({ preventScroll: true });
    } else if (row) {
      AccessibilityInfo.sendAccessibilityEvent(row as HostInstance, 'focus');
    }
  }, [nudge, reduceMotion, ring, shift]);
  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shift.value }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.4 * (1 - ring.value),
    transform: [
      { scale: reduceMotion ? STILL_RING_SCALE : 1 + RING_GROWTH * ring.value },
    ],
  }));
  return (
    <YStack ref={ref} flexShrink={1} minWidth={0}>
      <Animated.View style={rowStyle}>
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: 0,
              top: 0,
              width: SQUARE.size,
              height: SQUARE.size,
            },
            ringStyle,
          ]}
        >
          <YStack
            flex={1}
            borderWidth={2}
            borderColor="$text"
            borderRadius={SQUARE.radius}
          />
        </Animated.View>
        <Checkbox
          testID={testID}
          aria-describedby={describedBy}
          value={isTicked}
          disabled={disabled}
          onChange={(checked) => onChange(Boolean(checked))}
          label={intl.formatMessage({
            id: ETranslations.dapp_connect_proceed_at_my_own_risk,
          })}
          my="$0"
          containerProps={isWide ? TICK_PAD.wide : TICK_PAD.narrow}
          labelContainerProps={{ pl: '$2' }}
          labelProps={{ variant: '$bodyMd' }}
        />
      </Animated.View>
    </YStack>
  );
}

// Two buttons side by side keep 12 between them.
const ROW_GAP = 12;
// A button's own padding, 20 and a border of 1 on each side.
const BUTTON_PAD = 42;

// On a small screen, two buttons share a row as equal halves where both fit their words; otherwise one stands over the
// other, the last in the checking button's place.
function useHalves({ isOn, labels }: { isOn: boolean; labels: string[] }) {
  const [rowWidth, setRowWidth] = useState(0);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const onRowLayout = useCallback(
    (event: LayoutChangeEvent) => setRowWidth(event.nativeEvent.layout.width),
    [],
  );
  const setWidth = useCallback(
    (label: string, width: number) =>
      setWidths((current) =>
        current[label] === width ? current : { ...current, [label]: width },
      ),
    [],
  );
  const widest = Math.max(0, ...labels.map((label) => widths[label] ?? 0));
  const isStacked =
    isOn && rowWidth > 0 && widest + BUTTON_PAD > (rowWidth - ROW_GAP) / 2;
  return {
    isStacked,
    // From the second half's middle to the row's, where the checking button's logo stood.
    middleX: isOn && !isStacked ? -(rowWidth + ROW_GAP) / 4 : 0,
    onRowLayout,
    measures: isOn
      ? labels.map((label) => (
          <MeasuredLabel key={label} label={label} onWidth={setWidth} />
        ))
      : null,
  };
}

function MeasuredLabel({
  label,
  onWidth,
}: {
  label: string;
  onWidth: (label: string, width: number) => void;
}) {
  const report = useCallback(
    (width: number) => onWidth(label, Math.ceil(width)),
    [label, onWidth],
  );
  return <MeasuredWords text={label} onWidth={report} />;
}

const GROW = { flexGrow: 1, flexBasis: 0 } as const;
// The light rides the checking button's edge: along the foot of a small screen's buttons, whatever stands there after.
const NARROW_BEAM = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
  h: SIGN_GUARD_CARD_FROM.narrow.h,
  pointerEvents: 'none',
} as const;

// The request's footer: its button, which SignGuard's check runs in, or the card that grows out of it when something was
// found. The card is always two layers with a line between them, what was found and then the decision, so the same words
// stand in the same place whatever their length and whether there is a tick.
export function SignGuardFooter({
  state,
  label,
  isInternalRequest,
  isSending,
  isBlocked,
  isTicked,
  tickTestID,
  onTick,
  actionButton,
  extra,
  onConfirm,
  onReject,
  ...button
}: Pick<
  ComponentProps<typeof SignGuardButton>,
  'label' | 'labelRollKey' | 'glyph' | 'waitingLabel' | 'isInternalRequest'
> & {
  state: ISignGuardFooterState;
  isSending: boolean;
  // The request can't be sent for another reason (the fee, the balance); the label says which.
  isBlocked: boolean;
  isTicked: boolean;
  tickTestID: string;
  onTick: (isTicked: boolean) => void;
  // In the action's place, where there is nothing to tick: an unusually high fee asks for a look first.
  actionButton?: ReactNode;
  // A choice the request offers, over the decision.
  extra?: ReactNode;
  onConfirm: () => void;
  onReject: ComponentProps<typeof SignGuardButton>['onPress'];
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const { isCard, isRed, isTickNeeded, isGrowing, isChecking, isWaiting } =
    state;
  const isTickMissing = isTickNeeded && !isTicked;
  const [nudge, setNudge] = useState(0);
  const pointAtTick = useCallback(() => setNudge((count) => count + 1), []);
  const findingId = useId();
  const describedBy = isCard && !platformEnv.isNative ? findingId : undefined;

  const rejectLabel = intl.formatMessage({
    id: ETranslations.sign_guard_reject__action,
  });
  const goAheadLabel = isBlocked
    ? label
    : intl.formatMessage({
        id: ETranslations.sign_guard_confirm_anyway__action,
      });
  const halves = useHalves({
    isOn: isRed && !isWide,
    labels: [goAheadLabel, rejectLabel],
  });

  // With a keyboard, a malicious request puts the focus on Reject, and its reason is heard with it.
  const buttonRef = useRef<TamaguiElement | null>(null);
  useEffect(() => {
    if (!platformEnv.isNative && isRed) {
      (buttonRef.current as HTMLElement | null)
        ?.querySelector<HTMLElement>('button')
        ?.focus();
    }
  }, [isRed]);

  const beam = (
    <SignGuardBorderBeam isActive={isChecking && !isInternalRequest} />
  );
  const row = (
    <XStack
      flexShrink={0}
      position="relative"
      gap="$3"
      flexDirection={halves.isStacked ? 'column' : 'row'}
      onLayout={isWide ? undefined : halves.onRowLayout}
    >
      {halves.measures}
      {isRed ? (
        <SignGuardCardPart
          key="goAhead"
          isGrowing={isGrowing}
          {...(isWide || halves.isStacked ? null : GROW)}
        >
          <SignGuardButton
            tone="critical"
            label={goAheadLabel}
            labelRollKey={button.labelRollKey}
            describedBy={describedBy}
            isSending={isSending}
            isWaiting={isWaiting}
            isBlocked={isBlocked}
            isTickMissing={isTickMissing}
            onPressOff={pointAtTick}
            onPress={onConfirm}
          />
        </SignGuardCardPart>
      ) : null}
      {/* Where the checking button was: Confirm, or what a malicious request puts first. */}
      <YStack
        key="main"
        ref={buttonRef}
        position="relative"
        {...(isWide || halves.isStacked ? null : GROW)}
      >
        {actionButton && !isRed && !isTickNeeded ? (
          actionButton
        ) : (
          <SignGuardButton
            {...(isRed
              ? { label: rejectLabel, isBlocked: isSending }
              : {
                  ...button,
                  label,
                  isChecking,
                  isInternalRequest,
                  isWaiting,
                  isSending,
                  isBlocked,
                  isTickMissing,
                  isGuarded: state.isGuarded,
                  onPressOff: pointAtTick,
                })}
            describedBy={describedBy}
            backing={isGrowing ? <SignGuardButtonBacking /> : null}
            leavingX={isGrowing ? halves.middleX : 0}
            onPress={isRed ? onReject : onConfirm}
          />
        )}
        {isWide ? beam : null}
      </YStack>
      {isWide ? null : <YStack {...NARROW_BEAM}>{beam}</YStack>}
    </XStack>
  );
  const tick = isTickNeeded ? (
    <SignGuardCardPart isGrowing={isGrowing} flexShrink={1} minWidth={0}>
      <Tick
        isTicked={isTicked}
        nudge={nudge}
        describedBy={describedBy}
        disabled={isSending}
        testID={tickTestID}
        onChange={onTick}
      />
    </SignGuardCardPart>
  ) : null;

  return (
    <YStack
      position="relative"
      zIndex={0}
      // In the desktop modal, the button alone keeps its own width at the footer's right.
      {...(isWide && !isCard ? null : GROW)}
    >
      {isCard ? (
        <SignGuardCardSurface
          isRed={isRed}
          isWide={isWide}
          isGrowing={isGrowing}
        />
      ) : null}
      <SignGuardCardContent
        isCard={isCard}
        isWide={isWide}
        isGrowing={isGrowing}
      >
        {isCard ? (
          <SignGuardFindingsBox id={findingId} isGrowing={isGrowing}>
            <Findings lines={state.lines} />
          </SignGuardFindingsBox>
        ) : null}
        {isCard ? (
          <SignGuardCardPart isGrowing={isGrowing} flexShrink={0}>
            <YStack {...(isWide ? CONFIRM_WIDE_LINE : CONFIRM_HAIRLINE)} />
          </SignGuardCardPart>
        ) : null}
        {extra ? (
          <SignGuardCardPart isGrowing={isGrowing} flexShrink={0}>
            {extra}
          </SignGuardCardPart>
        ) : null}
        {isWide ? (
          // The tick on the marks' edge, the button on the right one, at the foot: where the checking button was.
          <XStack
            flexShrink={0}
            justifyContent={tick ? 'space-between' : 'flex-end'}
            alignItems="center"
            gap="$5"
          >
            {tick}
            {row}
          </XStack>
        ) : (
          // A small screen stacks them. The big button needs 16 above it, and the tick as much over it, to sit midway from
          // the line.
          <YStack flexShrink={0} gap="$4" mt={isCard ? '$1' : undefined}>
            {tick ? <XStack alignSelf="flex-start">{tick}</XStack> : null}
            {row}
          </YStack>
        )}
      </SignGuardCardContent>
    </YStack>
  );
}
