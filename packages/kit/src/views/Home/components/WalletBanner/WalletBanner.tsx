import type { ReactNode } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIsFocused } from '@react-navigation/native';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  type GestureResponderEvent,
  type HostInstance,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';

import type { ICheckedState, IYStackProps } from '@onekeyhq/components';
import {
  Checkbox,
  Dialog,
  Haptics,
  Icon,
  IconButton,
  Image,
  ImpactFeedbackStyle,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import { DESKTOP_MODE_UI_PAGE_BORDER_WIDTH } from '@onekeyhq/components/src/utils/sidebar';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import useListenTabFocusState from '@onekeyhq/kit/src/hooks/useListenTabFocusState';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useWalletBanner } from '@onekeyhq/kit/src/hooks/useWalletBanner';
import {
  useAccountOverviewActions,
  useWalletTopBannersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountOverview';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { shouldBlockBotWalletReceive } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import { WALLET_BANNER_IMAGE_SIZE } from '@onekeyhq/kit/src/utils/coldStartImagePreload';
import { beginHomeHeaderMotion } from '@onekeyhq/kit/src/views/Home/pages/homeHeaderMotion';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import {
  HYPERLIQUID_REFERRAL_CODE,
  PERPS_NETWORK_ID,
} from '@onekeyhq/shared/src/consts/perp';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import { ERookieTaskType } from '@onekeyhq/shared/types/rookieGuide';
import type { IWalletBanner } from '@onekeyhq/shared/types/walletBanner';

import {
  STACK_DRAWN_PLACES,
  StripDwellFill,
  isReleaseMissed,
  runStackMoves,
  stackCardMoves,
  useAutoAdvanceTimer,
  useStripAutoAdvancePause,
  useTouchHold,
} from './stripAutoAdvance';

const PERPS_REFERRAL_BANNER_ID = 'local-perps-referral';

const BANNER_PADDING_H = 20;

// A placeholder (not loadingStrategy="skeleton") shows only once a load runs
// past ImageV2's short delay. The skeleton strategy paints a gray square on
// the first frame, which flashes behind transparent banner art each time the
// desktop strip remounts its image on a switch, even when it is cached.
const BANNER_IMAGE_PLACEHOLDER = <Skeleton w="100%" h="100%" radius={8} />;

const closedBanners: Record<string, boolean> = {};

// Wide web home: one banner at a time in a white card, raised the same way as
// the Swap pay card (SWAP_RAISED_SHADOW): a hairline at the desktop page
// border's width and a shadow that falls only below. On dark surfaces the black
// shadow fades out and the theme-aware hairline remains. Under a pointer the
// hairline and the shadow each deepen one step.
const STRIP_HEIGHT = 72;
const STRIP_SHADOW = `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--borderSubdued), 0 1px 1px -0.5px rgba(0, 0, 0, 0.05), 0 3px 4px -3px rgba(0, 0, 0, 0.07)`;
const STRIP_SHADOW_HOVER = `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--border), 0 1px 1px -0.5px rgba(0, 0, 0, 0.07), 0 3px 4px -3px rgba(0, 0, 0, 0.1)`;
// The web animation driver writes these names into `transition-property`.
// Reduced motion keeps the shadow, opacity and blur changes and drops movement.
const ANIMATE_ONLY_STRIP_CARD = ['box-shadow', 'transform', 'opacity'];
const ANIMATE_ONLY_STRIP_CARD_REDUCED = ['box-shadow', 'opacity'];
const ANIMATE_ONLY_STRIP_CONTENT = ['opacity', 'transform', 'filter'];
const ANIMATE_ONLY_FOLD = ['height', 'margin-top'];
const ANIMATE_ONLY_BACKGROUND = ['background-color'];
// Lengths of the `popoverQuick` (150ms) and `switch` (200ms) presets.
const STRIP_SWAP_MS = 150;
const STRIP_EXIT_MS = 200;
// Felt rather than seen on a card this wide (about 3px in on each side).
const STRIP_PRESS_SCALE = 0.995;
const STRIP_CARD_PROPS: IYStackProps = {
  bg: '$bg',
  // The page panel's radius: a card inside it is never rounder than it.
  borderRadius: '$4',
  outlineWidth: 0,
  my: '$0',
  boxShadow: STRIP_SHADOW,
  hoverStyle: { bg: '$bg', boxShadow: STRIP_SHADOW_HOVER },
};

const readLastShownBannerId = () =>
  appStorage.syncStorage.getString(
    EAppSyncStorageKeys.onekey_wallet_banner_last_shown_id,
  );

// Each time the user comes back to the wallet tab (mounting counts as one
// visit), the strip starts on the banner after the one last seen. The pick is
// derived during render from the visit's starting point, then holds for the
// visit while it stays listed, so a banner that lands later (the referral one,
// once eligibility loads) or a longer list never replaces it. The strip then
// moves on by itself (DesktopBannerStrip) through `show`, like a pick.
function useStripBanner(banners: IWalletBanner[]) {
  const [visitStart, setVisitStart] = useState(() => ({
    visit: 1,
    lastShownId: readLastShownBannerId(),
  }));
  const homeFocusedRef = useRef(true);
  useListenTabFocusState(ETabRoutes.Home, (isFocus) => {
    if (isFocus && !homeFocusedRef.current) {
      setVisitStart((prev) => ({
        visit: prev.visit + 1,
        lastShownId: readLastShownBannerId(),
      }));
    }
    homeFocusedRef.current = isFocus;
  });

  // A banner chosen by hand (indicator, arrow keys, closing the previous one)
  // holds for the rest of the visit while it is still listed.
  const [picked, setPicked] = useState<{ visit: number; id: string }>();
  const [autoPicked, setAutoPicked] = useState<{
    visit: number;
    id: string;
  }>();
  const count = banners.length;
  let index = -1;
  if (picked?.visit === visitStart.visit) {
    index = banners.findIndex((banner) => banner.id === picked.id);
  }
  if (index < 0 && autoPicked?.visit === visitStart.visit) {
    index = banners.findIndex((banner) => banner.id === autoPicked.id);
  }
  if (index < 0 && count) {
    const lastIndex = banners.findIndex(
      (banner) => banner.id === visitStart.lastShownId,
    );
    index = (lastIndex + 1) % count;
  }
  const shownId = index >= 0 ? banners[index]?.id : undefined;

  useEffect(() => {
    if (shownId) {
      void appStorage.syncStorage.set(
        EAppSyncStorageKeys.onekey_wallet_banner_last_shown_id,
        shownId,
      );
      setAutoPicked((prev) =>
        prev?.visit === visitStart.visit && prev.id === shownId
          ? prev
          : { visit: visitStart.visit, id: shownId },
      );
    }
  }, [shownId, visitStart.visit]);

  const show = useCallback(
    (id: string) => setPicked({ visit: visitStart.visit, id }),
    [visitStart.visit],
  );
  return { index: Math.max(0, index), show, visit: visitStart.visit };
}

function StripContent({
  item,
  mediaRadius = '$2',
}: {
  item: IWalletBanner;
  mediaRadius?: '$1' | '$2';
}) {
  return (
    <>
      <StripMedia item={item} radius={mediaRadius} />
      <YStack flex={1} minWidth={0} gap="$0.5">
        <SizableText
          size="$bodyMdMedium"
          numberOfLines={item.description ? 1 : 2}
        >
          {item.title}
        </SizableText>
        {item.description ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {item.description}
          </SizableText>
        ) : null}
      </YStack>
    </>
  );
}

function StripMedia({
  item,
  radius,
}: {
  item: IWalletBanner;
  radius: '$1' | '$2';
}) {
  if (item.src) {
    return (
      <Stack
        w={WALLET_BANNER_IMAGE_SIZE}
        h={WALLET_BANNER_IMAGE_SIZE}
        borderRadius={radius}
        overflow="hidden"
        flexShrink={0}
      >
        <Image
          size={WALLET_BANNER_IMAGE_SIZE}
          source={{ uri: item.src }}
          // Native images show a placeholder from the first frame, even when
          // cached, which flashes on the stack's freshly mounted copies; phones
          // keep none.
          placeholder={
            platformEnv.isNative ? undefined : BANNER_IMAGE_PLACEHOLDER
          }
        />
      </Stack>
    );
  }
  if (item.icon) {
    return (
      <Stack
        w={WALLET_BANNER_IMAGE_SIZE}
        h={WALLET_BANNER_IMAGE_SIZE}
        borderRadius={radius}
        bg="$bgSuccessSubdued"
        alignItems="center"
        justifyContent="center"
        flexShrink={0}
      >
        <Icon name={item.icon} size="$6" color="$iconSuccess" />
      </Stack>
    );
  }
  return null;
}

function DesktopBannerStrip({
  banners,
  handleBannerOnPress,
  handleDismiss,
}: {
  banners: IWalletBanner[];
  handleBannerOnPress: (item: IWalletBanner) => void;
  handleDismiss: (item: IWalletBanner) => void;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const { index, show, visit } = useStripBanner(banners);
  const item = banners[index] as IWalletBanner | undefined;
  const count = banners.length;
  const [closingId, setClosingId] = useState<string>();
  const closing = !!item && closingId === item.id;
  // The strip moves on to the next banner every few seconds, filling the
  // active indicator bar as it waits, so every banner gets seen during a
  // visit. It holds while the pointer or focus is on it, the page or window
  // is in the background, or it is scrolled away, and stops for the rest of
  // the visit once the user picks or opens a banner themselves. Closing one
  // only turns it away: the strip goes on with the rest. Reduced motion
  // keeps it still. It also holds under a dialog, a modal (token details,
  // Send) and the lock screen, which cover the strip without moving it out of
  // view.
  const { ref: pauseRef, paused: pausedOnStrip } = useStripAutoAdvancePause();
  const screenFocused = useIsFocused();
  const [appLocked] = useAppIsLockedAtom();
  const paused = pausedOnStrip || !screenFocused || appLocked;
  const [stoppedVisit, setStoppedVisit] = useState<number>();
  const autoAdvancing =
    count > 1 && !reduceMotion && !closing && stoppedVisit !== visit;
  const stopAutoAdvance = useCallback(() => setStoppedVisit(visit), [visit]);
  // The row folds away only with motion; otherwise just the card fades out.
  const collapseRow = closing && !reduceMotion;
  // Tracked in JS: a CSS :active state would also fire while the close button
  // or an indicator bar inside the card is pressed.
  const [pressed, setPressed] = useState(false);
  // onPressOut does not fire when the pointer is released outside the card;
  // like a native press, release anywhere ends it.
  useEffect(() => {
    if (!pressed) return;
    const release = () => setPressed(false);
    globalThis.addEventListener('pointerup', release);
    globalThis.addEventListener('pointercancel', release);
    return () => {
      globalThis.removeEventListener('pointerup', release);
      globalThis.removeEventListener('pointercancel', release);
    };
  }, [pressed]);
  // A pointer pick keeps the outgoing banner on top while it fades out, so the
  // two cross-fade instead of the card going blank for a few frames.
  const [leaving, setLeaving] = useState<{
    item: IWalletBanner;
    dir: 1 | -1;
  }>();

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(undefined), STRIP_SWAP_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  // `dir` 0 is a keyboard pick: it swaps instantly.
  const switchTo = useCallback(
    (id: string, dir: 1 | -1 | 0) => {
      // A pick while a switch is still sliding cuts instantly, rather than
      // remounting the half-faded banner at full opacity.
      setLeaving(
        dir !== 0 && item && item.id !== id && !leaving
          ? { item, dir }
          : undefined,
      );
      show(id);
    },
    [item, leaving, show],
  );

  const go = useCallback(
    (delta: number) => {
      if (count < 2) return;
      stopAutoAdvance();
      switchTo(banners[(index + delta + count) % count].id, 0);
    },
    [banners, count, index, stopAutoAdvance, switchTo],
  );

  // Always onward, from the last banner back to the first too.
  const advance = useCallback(() => {
    if (count < 2) return;
    switchTo(banners[(index + 1) % count].id, 1);
  }, [banners, count, index, switchTo]);

  const openBanner = useCallback(
    (banner: IWalletBanner) => {
      stopAutoAdvance();
      handleBannerOnPress(banner);
    },
    [handleBannerOnPress, stopAutoAdvance],
  );

  const onDismiss = useCallback(() => {
    // Only a second close of the banner already leaving waits for its exit; a
    // banner that shows up after it closes as usual.
    if (!item || closingId === item.id) return;
    // Show the banner that followed the closed one instead of jumping back.
    const after = banners[index + 1];
    const next = after ?? banners[index - 1];
    if (next) {
      switchTo(next.id, after ? 1 : -1);
      handleDismiss(item);
      return;
    }
    // The last banner leaves before it unmounts, so the tabs and token list
    // below glide up (or, with reduced motion, the card fades) instead of the
    // page jumping.
    setClosingId(item.id);
    setTimeout(() => handleDismiss(item), STRIP_EXIT_MS);
  }, [banners, closingId, handleDismiss, index, item, switchTo]);

  const onKeyDown = useCallback(
    (event: {
      key: string;
      target: unknown;
      currentTarget: unknown;
      preventDefault: () => void;
    }) => {
      // Keys pressed on the indicator or close button belong to them.
      if (!item || event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openBanner(item);
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        go(event.key === 'ArrowRight' ? 1 : -1);
      }
    },
    [go, item, openBanner],
  );

  // Presses on the controls must not reach the card's press state.
  const stopPressIn = useCallback((event: GestureResponderEvent) => {
    event.stopPropagation();
  }, []);

  let cardScale = 1;
  if (!reduceMotion && closing) cardScale = 0.98;
  else if (!reduceMotion && pressed) cardScale = STRIP_PRESS_SCALE;
  const shift = reduceMotion ? 0 : 8;
  const contentMotion = {
    transition: 'popoverQuick',
    animateOnly: ANIMATE_ONLY_STRIP_CONTENT,
  } as const;

  return (
    <YStack
      h={collapseRow ? 0 : STRIP_HEIGHT}
      // The fold takes the header stack's 32 gap above the strip with it, so
      // nothing moves when the strip unmounts after the fold.
      mt={collapseRow ? '$-8' : 0}
      overflow={collapseRow ? 'hidden' : 'visible'}
      {...(!reduceMotion && {
        transition: 'switch',
        animateOnly: ANIMATE_ONLY_FOLD,
      })}
    >
      <XStack px="$pagePadding" gap="$3" bg="$bgApp">
        {item ? (
          <XStack
            ref={pauseRef}
            testID="home-wallet-banner-strip"
            flex={1}
            minWidth={0}
            h={STRIP_HEIGHT}
            pl={20}
            pr="$2.5"
            alignItems="center"
            gap="$3"
            {...STRIP_CARD_PROPS}
            hoverStyle={{
              bg: '$bg',
              boxShadow: pressed ? STRIP_SHADOW : STRIP_SHADOW_HOVER,
            }}
            transition={closing ? 'switch' : 'popoverQuick'}
            animateOnly={
              reduceMotion
                ? ANIMATE_ONLY_STRIP_CARD_REDUCED
                : ANIMATE_ONLY_STRIP_CARD
            }
            opacity={closing ? 0 : 1}
            scale={cardScale}
            // oxlint-disable-next-line onekey/no-unsafe-android-fabric-flattening -- WalletBanner only mounts the desktop strip outside native.
            pointerEvents={closing ? 'none' : 'auto'}
            aria-hidden={closing ? true : undefined}
            // A click anywhere on the card opens the banner; for keyboards
            // and screen readers the button is the image and words below.
            onPressIn={() => setPressed(true)}
            onPressOut={() => setPressed(false)}
            onPress={() => openBanner(item)}
            userSelect="none"
          >
            {/* The banner's button: the image and words only, so the
                indicator and Close beside it stay controls of their own
                rather than parts of it. It reaches back over the card's left
                padding, so its focus ring meets the card's edge there. */}
            <XStack
              flex={1}
              minWidth={0}
              alignSelf="stretch"
              position="relative"
              ml={-20}
              pl={20}
              borderRadius="$4"
              focusable
              tabIndex={0}
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
                outlineOffset: -2,
              }}
              role="button"
              aria-label={[item.title, item.description]
                .filter(Boolean)
                .join(', ')}
              onKeyDown={onKeyDown}
            >
              {leaving ? (
                <XStack
                  key={`leaving-${leaving.item.id}`}
                  position="absolute"
                  top={0}
                  right={0}
                  bottom={0}
                  left={0}
                  pl={20}
                  alignItems="center"
                  gap="$3"
                  pointerEvents="none"
                  aria-hidden
                  {...contentMotion}
                  enterStyle={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
                  opacity={0}
                  x={-leaving.dir * shift}
                  filter={reduceMotion ? undefined : 'blur(2px)'}
                >
                  <StripContent item={leaving.item} />
                </XStack>
              ) : null}
              <XStack
                key={item.id}
                flex={1}
                minWidth={0}
                alignItems="center"
                gap="$3"
                {...(leaving && {
                  ...contentMotion,
                  enterStyle: {
                    opacity: 0,
                    x: leaving.dir * shift,
                    filter: reduceMotion ? undefined : 'blur(2px)',
                  },
                })}
              >
                <StripContent item={item} />
              </XStack>
            </XStack>
            {count > 1 ? (
              <XStack alignItems="center" flexShrink={0}>
                {banners.map((banner, i) => (
                  <Stack
                    key={banner.id}
                    w={24}
                    h={40}
                    alignItems="center"
                    justifyContent="center"
                    role="button"
                    aria-label={`${i + 1} / ${count}`}
                    aria-current={i === index ? 'true' : undefined}
                    // Not a tab stop each: the focused banner button switches
                    // banners with the arrow keys.
                    focusable={false}
                    tabIndex={-1}
                    onKeyDown={(event: {
                      key: string;
                      preventDefault: () => void;
                    }) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        stopAutoAdvance();
                        switchTo(banner.id, 0);
                      }
                    }}
                    focusVisibleStyle={{
                      outlineColor: '$focusRing',
                      outlineWidth: 2,
                      outlineStyle: 'solid',
                      outlineOffset: -4,
                    }}
                    borderRadius="$2"
                    hoverStyle={{ bg: '$bgHover' }}
                    pressStyle={{ bg: '$bgActive' }}
                    transition="100ms"
                    animateOnly={ANIMATE_ONLY_BACKGROUND}
                    onPressIn={stopPressIn}
                    onPress={(event: GestureResponderEvent) => {
                      event.stopPropagation();
                      stopAutoAdvance();
                      if (i !== index) switchTo(banner.id, i > index ? 1 : -1);
                    }}
                  >
                    {/* While the strip moves on by itself, the active bar
                        widens into a track that fills over the dwell. */}
                    {autoAdvancing && i === index ? (
                      <Stack
                        w={20}
                        h={3}
                        borderRadius="$full"
                        overflow="hidden"
                        bg="$neutral5"
                      >
                        <StripDwellFill
                          key={`${visit}:${banner.id}`}
                          paused={paused}
                          onDone={advance}
                        />
                      </Stack>
                    ) : (
                      <Stack
                        w={12}
                        h={3}
                        borderRadius="$full"
                        bg={i === index ? '$textSubdued' : '$neutral5'}
                      />
                    )}
                  </Stack>
                ))}
              </XStack>
            ) : null}
            {/* Not closable: keep the slot so the bars stay put between banners. */}
            {item.closeable ? (
              <IconButton
                testID="home-wallet-banner-strip-close"
                // Lets Tab and Shift+Tab leave the button.
                hotKey
                variant="tertiary"
                size="medium"
                iconSize="$5"
                p="$2.5"
                m="$0"
                icon="CrossedSmallOutline"
                aria-label={intl.formatMessage({
                  id: ETranslations.global_close,
                })}
                onPressIn={stopPressIn}
                onPress={(event: GestureResponderEvent) => {
                  event.stopPropagation();
                  onDismiss();
                }}
              />
            ) : (
              <Stack w={42} h={42} flexShrink={0} />
            )}
          </XStack>
        ) : null}
      </XStack>
    </YStack>
  );
}

function PerpsReferralDialogContent({
  onConfirm,
  onSnoozeChange,
}: {
  onConfirm: () => Promise<void>;
  onSnoozeChange: (checked: boolean) => void;
}) {
  const intl = useIntl();
  const [snoozed, setSnoozed] = useState<ICheckedState>(false);

  const handleSnoozeChange = useCallback(
    (val: ICheckedState) => {
      setSnoozed(val);
      onSnoozeChange(!!val);
    },
    [onSnoozeChange],
  );

  return (
    <YStack gap="$5">
      <SizableText size="$bodyMd">
        {intl.formatMessage({
          id: ETranslations.perps__claim_fee_discount__desc,
        })}
      </SizableText>

      <Checkbox
        testID="home-handle-snooze-change-checkbox"
        label={intl.formatMessage({
          id: ETranslations.perps__snooze_remind_later__action,
        })}
        value={snoozed}
        onChange={handleSnoozeChange}
      />

      <Dialog.Footer
        onConfirm={onConfirm}
        onConfirmText={intl.formatMessage({
          id: ETranslations.perps__claim_now__action,
        })}
        showCancelButton={false}
      />
    </YStack>
  );
}

// Phones, the extension popup and narrow windows: the banners stack as a deck,
// one card in front with the edges of up to two more below it. Drag the front
// card aside (or tap the edges) and it goes on to the back: it keeps going the
// way it was thrown until the next card is in view, then drops behind the
// others and slides back into place while the card behind rises to the front.
// A drag to the right brings up the previous banner instead. Every few seconds
// the deck also moves on by itself, lightly: the front card fades as the cards
// behind step up one place. As on the wide strip, each visit to the wallet tab
// starts from the banner after the one last shown.
const STACK_CARD_HEIGHT = 72;
// The wallet action buttons' radius above; the art inside, 12 in from every
// edge, follows it (16 - 12).
const STACK_CARD_RADIUS = '$4';
const STACK_MEDIA_RADIUS = '$1';
// The default tertiary close button draws its 36 circle 7px past its box; this
// right padding leaves the circle 10 from the card's right edge.
const STACK_CLOSE_PAD = 17;
const STACK_PEEK = 6;
// Web: the edges part slightly under the pointer, a hint that they respond.
const STACK_HOVER_PEEK = 8;
const STACK_SCALE_STEP = 0.05;
// The header stack's gap above the banner; closing the last banner folds it.
const STACK_HEADER_GAP = 20;
// A drag past this share of the card's width, or a flick faster than this
// (px/ms), sends the card on; anything less settles it back.
const STACK_SWIPE_RATIO = 0.2;
const STACK_FLICK_SPEED = 0.5;
// A pointer still for this long before its release placed the card; it didn't
// throw it. (Gesture-handler pans account for it themselves.)
const STACK_STILL_MS = 90;
const STACK_DRAG_START = 6;
// Movement past this ends a press as a drag, so it does not open the banner.
const STACK_TAP_SLOP = 5;
// The front card tilts with its travel: this much a card's width aside.
const STACK_TILT_DEG = 4;
// A card sent on keeps going at its own speed (at least this, px/ms, for no
// longer than this) until this share of its width is aside and the next card
// is in view, then drops behind the others there and slides back in about
// five frames, a sliver of it showing at the side.
const STACK_THROW_RATIO = 0.4;
const STACK_THROW_MIN_SPEED = 1;
const STACK_THROW_MAX_MS = 110;
const STACK_TUCK_MS = 90;
const STACK_TUCK_SETTLE_MS = 120;
// On native the change of places is asked of React this early, so it lands
// as the card reaches its furthest point (web draws it in the same frame).
const STACK_SWAP_LEAD_MS = 34;
// A short drag settles back.
const STACK_SETTLE_MS = 200;
// Cards taking new places otherwise: a banner listed or gone, the previous
// banner coming up under a drag to the right.
const STACK_REORDER_MS = 150;
const STACK_MOVE_MS = 300;
const STACK_CLOSE_MS = 150;
const STACK_HOVER_MS = 150;
// Below the edges lies only the header's bottom padding, so their tap target
// reaches into it: 40 tall on touch, 24 with a pointer.
const STACK_EDGE_TOUCH_SLOP = 28;
const STACK_EDGE_POINTER_SLOP = 12;
// The web animation driver writes these names into `transition-property`.
const ANIMATE_ONLY_SHADOW = ['box-shadow'];
const STACK_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const STACK_EASE_MOVE = Easing.bezier(0.32, 0.72, 0, 1);
// The slide back in after a throw: about half the way in its first frame.
const STACK_EASE_TUCK = Easing.out((t: number) => Easing.cubic(t));
// A thrown card is still moving when it drops behind.
const STACK_EASE_THROW = (t: number) => Easing.linear(t);
const STACK_NATIVE_DRIVER = !!platformEnv.isNative;
// On phones the deck follows a gesture-handler pan, which gets along with the
// home pager, the side drawer and the page scroll; on web, pointer events. Not
// a PanResponder: Android's home pager takes React's touches away as soon as a
// finger in its header moves sideways.
const STACK_DRAG_WITH_PAN = !!platformEnv.isNative;

// iOS rubber band: follows at 0.55 at first, less with every pixel, never past
// `size`. A lone card gives this way, having nowhere to go.
function stackRubberBand(over: number, size: number) {
  const span = Math.max(1, size);
  return (
    Math.sign(over) * (1 - 1 / ((Math.abs(over) * 0.55) / span + 1)) * span
  );
}

function stackTiming(
  value: Animated.Value,
  toValue: number,
  duration: number,
  easing: (t: number) => number,
) {
  return Animated.timing(value, {
    toValue,
    duration,
    easing,
    useNativeDriver: STACK_NATIVE_DRIVER,
  });
}

// A card's move to `place` in the deck, for one drawn there or not.
function stackMoveTo(
  value: Animated.Value,
  place: number,
  duration: number,
  easing: (t: number) => number,
) {
  return stackCardMoves({
    value,
    toValue: place,
    drawn: place < STACK_DRAWN_PLACES,
    timing: { duration, easing, useNativeDriver: STACK_NATIVE_DRIVER },
  });
}

// The white card surface: a ring plus two soft shadows, with the ring color
// resolved from the theme so native draws it too. On dark surfaces only the
// ring shows. Under a pointer the ring and shadows deepen, as on the strip.
function useStackCardShadows() {
  const theme = useTheme();
  const rest = theme.neutral3.val;
  const hover = theme.neutral4.val;
  return useMemo(
    () => ({
      rest: `0 0 0 1px ${rest}, 0 1px 3px rgba(0, 0, 0, 0.05), 0 4px 10px -4px rgba(0, 0, 0, 0.05)`,
      hover: `0 0 0 1px ${hover}, 0 1px 3px rgba(0, 0, 0, 0.07), 0 4px 10px -4px rgba(0, 0, 0, 0.08)`,
    }),
    [hover, rest],
  );
}

// The front card's surface and words without its controls, as the copy that
// fades out over the deck when it moves on by itself draws it.
function BannerStackFaceBody({
  item,
  shadow,
  content,
}: {
  item: IWalletBanner;
  shadow: string;
  content?: Animated.Value;
}) {
  return (
    <XStack
      h={STACK_CARD_HEIGHT}
      pl="$3"
      pr={item.closeable ? STACK_CLOSE_PAD : '$4'}
      alignItems="center"
      bg="$bg"
      borderRadius={STACK_CARD_RADIUS}
      borderCurve="continuous"
      style={{ boxShadow: shadow }}
    >
      <Animated.View
        style={{
          flex: 1,
          minWidth: 0,
          alignSelf: 'stretch',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          opacity: content ?? 1,
        }}
      >
        <XStack flex={1} minWidth={0} alignItems="center" gap="$3">
          <StripContent item={item} mediaRadius={STACK_MEDIA_RADIUS} />
        </XStack>
        {item.closeable ? (
          // Drawn like the card's close button (default tertiary size).
          <Stack p="$1.5" m={-7}>
            <Icon name="CrossedSmallOutline" size="$6" color="$iconSubdued" />
          </Stack>
        ) : null}
      </Animated.View>
    </XStack>
  );
}

// Each card moves on values of its own, wired to it from the start: a change
// of places never resets one, and no motion starts before its card is wired
// to it (on native React draws a change a frame or more after the values
// move). x: how far aside. base: its place in the deck (0 in front; it can be
// between places). fade and lift: closing (lift also gives it a little).
type IStackCardMotion = {
  x: Animated.Value;
  base: Animated.Value;
  fade: Animated.Value;
  lift: Animated.Value;
};
// How a card sent on comes back into the deck, and how the others settle.
type IStackSwapMotion = {
  back: number;
  settle: number;
  easing: (t: number) => number;
};

type IStackPointer = Pick<PointerEvent, 'isPrimary' | 'clientX' | 'clientY'>;

// One card of the deck, drawn from its values; the deck moves them. Only the
// front card can be pressed, focused or read out; the ones behind show their
// edges.
function BannerStackCard({
  item,
  front,
  zIndex,
  motion,
  rise,
  peek,
  width,
  shadows,
  canStep,
  registerButton,
  onOpen,
  onStep,
  onClose,
}: {
  item: IWalletBanner;
  front: boolean;
  zIndex: number;
  motion: IStackCardMotion;
  // How far the cards behind have risen while the front card is aside; the
  // front card and one going back follow their own place.
  rise?: Animated.Value;
  peek: Animated.AnimatedInterpolation<number>;
  width: number;
  shadows: { rest: string; hover: string };
  canStep: boolean;
  registerButton: (id: string, node: unknown) => void;
  onOpen: (item: IWalletBanner) => void;
  onStep: (delta: 1 | -1) => void;
  onClose: (item: IWalletBanner) => void;
}) {
  const intl = useIntl();
  const itemId = item.id;
  const style = useMemo(() => {
    const level = Animated.subtract(motion.base, rise ?? 0);
    // Places 0–2 show; a card further back waits behind the third, faded,
    // so nothing shows below the deck.
    const shown = level.interpolate({
      inputRange: [-1, 2, 3],
      outputRange: [-1, 2, 2],
      extrapolate: 'clamp',
    });
    const waiting = level.interpolate({
      inputRange: [2, 3],
      outputRange: [1, 0],
      extrapolate: 'clamp',
    });
    const span = Math.max(1, width);
    return {
      opacity: Animated.multiply(waiting, motion.fade),
      transform: [
        {
          translateY: Animated.add(
            Animated.multiply(shown, peek),
            motion.lift.interpolate({
              inputRange: [0, 1],
              outputRange: [0, -6],
            }),
          ),
        },
        { translateX: motion.x },
        {
          rotate: motion.x.interpolate({
            inputRange: [-span, 0, span],
            outputRange: [
              `-${STACK_TILT_DEG}deg`,
              '0deg',
              `${STACK_TILT_DEG}deg`,
            ],
          }),
        },
        {
          scale: Animated.multiply(
            Animated.add(1, Animated.multiply(shown, -STACK_SCALE_STEP)),
            motion.lift.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0.98],
            }),
          ),
        },
      ],
    };
  }, [motion, peek, rise, width]);

  // A drag that started on the card must not open it when released, whichever
  // finger goes last.
  const pressStart = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);
  const trackStart = useCallback((x: number, y: number) => {
    pressStart.current = { x, y };
    dragged.current = false;
  }, []);
  const trackMove = useCallback((x: number, y: number) => {
    const dx = Math.abs(x - pressStart.current.x);
    const dy = Math.abs(y - pressStart.current.y);
    if (Math.max(dx, dy) > STACK_TAP_SLOP) dragged.current = true;
  }, []);
  const touchHold = useTouchHold(
    useCallback(
      (held, { pageX, pageY }) => {
        if (held) trackStart(pageX, pageY);
      },
      [trackStart],
    ),
  );
  const handlePress = useCallback(() => {
    if (dragged.current || !front) return;
    onOpen(item);
  }, [front, item, onOpen]);

  const onKeyDown = useCallback(
    (event: {
      key: string;
      target: unknown;
      currentTarget: unknown;
      preventDefault: () => void;
    }) => {
      // Keys pressed on Close belong to it.
      if (event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onOpen(item);
      } else if (
        canStep &&
        (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        event.preventDefault();
        onStep(event.key === 'ArrowRight' ? 1 : -1);
      }
    },
    [canStep, item, onOpen, onStep],
  );

  const buttonRef = useCallback(
    (node: unknown) => registerButton(itemId, node),
    [itemId, registerButton],
  );
  // Presses on Close must not reach the card.
  const stopPressIn = useCallback((event: GestureResponderEvent) => {
    event.stopPropagation();
  }, []);

  return (
    <Animated.View
      pointerEvents={front ? 'auto' : 'none'}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      style={[
        {
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: STACK_CARD_HEIGHT,
          transformOrigin: '50% 100%',
          zIndex,
        },
        style,
      ]}
    >
      <XStack
        testID={front ? 'home-wallet-banner-stack-top' : undefined}
        h={STACK_CARD_HEIGHT}
        pl="$3"
        pr={item.closeable ? STACK_CLOSE_PAD : '$4'}
        alignItems="center"
        gap={12}
        bg="$bg"
        borderRadius={STACK_CARD_RADIUS}
        borderCurve="continuous"
        // Cards behind show only their edges.
        aria-hidden={front ? undefined : true}
        {...(platformEnv.isNative
          ? {
              style: { boxShadow: shadows.rest },
              // The press area, not an accessibility element: the button
              // inside and Close stay reachable on their own.
              accessible: false,
              ...touchHold,
              onTouchMove: (e: GestureResponderEvent) =>
                trackMove(e.nativeEvent.pageX, e.nativeEvent.pageY),
            }
          : ({
              // A class, not an inline style, so the hover shadow can win.
              boxShadow: shadows.rest,
              ...(front && {
                hoverStyle: { boxShadow: shadows.hover },
                // A banner, not a link: the plain arrow, as asked for.
                cursor: 'default',
              }),
              transition: 'popoverQuick',
              animateOnly: ANIMATE_ONLY_SHADOW,
              // A mouse drag sends no touch events on web. A second finger is
              // no new press here either.
              onPointerDown: (e: IStackPointer) => {
                if (e.isPrimary) trackStart(e.clientX, e.clientY);
              },
              onPointerMove: (e: IStackPointer) => {
                if (e.isPrimary) trackMove(e.clientX, e.clientY);
              },
            } as const))}
        onPress={handlePress}
        userSelect="none"
      >
        {/* The banner's button: the image and words only, reaching back over
            the card's left padding so its focus ring meets the card's edge
            there. */}
        <XStack
          ref={buttonRef}
          flex={1}
          minWidth={0}
          alignSelf="stretch"
          alignItems="center"
          gap="$3"
          ml="$-3"
          pl="$3"
          borderRadius={STACK_CARD_RADIUS}
          role={front ? 'button' : undefined}
          aria-label={
            front
              ? [item.title, item.description].filter(Boolean).join(', ')
              : undefined
          }
          tabIndex={front ? 0 : undefined}
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: -2,
          }}
          onKeyDown={front ? onKeyDown : undefined}
          {...(platformEnv.isNative &&
            front && {
              accessibilityActions: canStep
                ? [
                    { name: 'activate' },
                    {
                      name: 'next',
                      label: intl.formatMessage({
                        id: ETranslations.global_next,
                      }),
                    },
                  ]
                : [{ name: 'activate' }],
              onAccessibilityAction: (event: {
                nativeEvent: { actionName: string };
              }) => {
                if (event.nativeEvent.actionName === 'activate') {
                  onOpen(item);
                } else if (event.nativeEvent.actionName === 'next') {
                  onStep(1);
                }
              },
            })}
        >
          <StripContent item={item} mediaRadius={STACK_MEDIA_RADIUS} />
        </XStack>
        {item.closeable ? (
          <IconButton
            testID="home-wallet-banner-stack-close"
            hotKey
            variant="tertiary"
            icon="CrossedSmallOutline"
            // The 36 circle reaches 44 under a finger.
            {...(platformEnv.isNative && { hitSlop: 4 })}
            // A covered card keeps its Close for the layout and the reveal,
            // out of the tab order, so the keyboard can't dismiss a card the
            // user hasn't seen.
            {...(!front && { tabIndex: -1 })}
            aria-label={intl.formatMessage({
              id: ETranslations.global_close,
            })}
            onPressIn={stopPressIn}
            onPress={(event: GestureResponderEvent) => {
              event.stopPropagation();
              // A drag that started on Close moved the card instead.
              if (dragged.current) return;
              onClose(item);
            }}
          />
        ) : null}
      </XStack>
    </Animated.View>
  );
}

// Folds the stack band and the gap above it away, on the cards' own move
// (STACK_MOVE_MS, STACK_EASE_MOVE): it is the same stack settling.
// React state drives it a frame at a time, so every frame commits a layout:
// the native home pager places the tabs below from the header's layout, and
// neither a UI-thread nor a JS-driven Animated height reaches that layout on
// every frame. Only this frame re-renders; its children stay the same.
function StackFold({
  folding,
  height,
  onFolded,
  children,
}: {
  folding: boolean;
  height: number;
  onFolded: () => void;
  children: ReactNode;
}) {
  const [progress, setProgress] = useState(1);
  const onFoldedRef = useRef(onFolded);
  useEffect(() => {
    onFoldedRef.current = onFolded;
  }, [onFolded]);
  useEffect(() => {
    if (!folding) return undefined;
    // Timed from the first frame, so the curve's start is not skipped.
    let start: number | undefined;
    let frame = 0;
    const step = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / STACK_MOVE_MS);
      setProgress(1 - STACK_EASE_MOVE(t));
      if (t < 1) frame = requestAnimationFrame(step);
      else onFoldedRef.current();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [folding]);
  return (
    <View
      style={
        folding
          ? {
              height: height * progress,
              marginTop: (progress - 1) * STACK_HEADER_GAP,
              overflow: 'hidden',
            }
          : undefined
      }
    >
      {children}
    </View>
  );
}

// VoiceOver and TalkBack. Web cannot tell (react-native-web always answers
// yes); keyboard focus holds the deck there instead.
function useScreenReaderOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!platformEnv.isNative) return undefined;
    let mounted = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((value) => {
        if (mounted) setOn(value);
      })
      .catch(() => {
        // Unknown: the deck keeps moving on as for everyone else.
      });
    const subscription = AccessibilityInfo.addEventListener(
      'screenReaderChanged',
      (value) => setOn(value),
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return on;
}

function BannerStack({
  banners,
  handleBannerOnPress,
  handleDismiss,
}: {
  banners: IWalletBanner[];
  handleBannerOnPress: (item: IWalletBanner) => void;
  handleDismiss: (item: IWalletBanner) => void;
}) {
  const shadows = useStackCardShadows();
  const reduceMotion = useReducedMotion();
  const { index, show, visit } = useStripBanner(banners);
  // Front to back, starting with the banner shown.
  const order = useMemo(
    () =>
      banners.length
        ? [...banners.slice(index), ...banners.slice(0, index)]
        : [],
    [banners, index],
  );
  const count = order.length;
  const frontId = order[0]?.id;
  const [width, setWidth] = useState(0);
  const [spread] = useState(() => new Animated.Value(0));
  const peek = useMemo(
    () =>
      spread.interpolate<number>({
        inputRange: [0, 1],
        outputRange: [STACK_PEEK, STACK_HOVER_PEEK],
      }),
    [spread],
  );

  // The band keeps its height while banners close during a visit, so nothing
  // below the stack moves; the closed card's edge just leaves room under the
  // stack. The next visit lays the band out for the banners left. It grows
  // at once when banners arrive.
  const depth = Math.min(count, 3);
  const [bandDepth, setBandDepth] = useState({ visit, depth });
  let heldDepth = bandDepth.depth;
  if (bandDepth.visit !== visit || depth > bandDepth.depth) {
    heldDepth = depth;
    setBandDepth({ visit, depth });
  }
  const stackHeight = count
    ? STACK_CARD_HEIGHT + STACK_PEEK * (heldDepth - 1)
    : 0;

  // After a keyboard or screen reader pick, or a close that took focus with
  // it, focus follows the new front card.
  const buttons = useRef(new Map<string, unknown>());
  const registerButton = useCallback((id: string, node: unknown) => {
    if (node) buttons.current.set(id, node);
    else buttons.current.delete(id);
  }, []);
  const focusFront = useRef(false);
  useEffect(() => {
    if (!focusFront.current || !frontId) return;
    focusFront.current = false;
    const node = buttons.current.get(frontId);
    if (!node) return;
    if (platformEnv.isNative) {
      AccessibilityInfo.sendAccessibilityEvent(node as HostInstance, 'focus');
    } else {
      (node as HTMLElement).focus?.();
    }
  }, [frontId]);

  // The deck moves on by itself every few seconds, as the wide strip does,
  // so every banner gets seen during a visit. It holds while a finger, the
  // pointer or keyboard focus is on it, the app or page is in the
  // background, it is scrolled away, or a dialog, a modal or the lock screen
  // covers it, and stops for the rest of the visit once the user moves a card
  // or opens a banner themselves. Closing one goes on with the rest. Reduced
  // motion keeps it still, and so does a screen reader: the card being read
  // would change under it.
  const screenReaderOn = useScreenReaderOn();
  const { ref: pauseRef, paused: pausedOnStack } = useStripAutoAdvancePause();
  const screenFocused = useIsFocused();
  const [appLocked] = useAppIsLockedAtom();
  const [appActive, setAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active',
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setAppActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  // Phones: a finger is on the deck.
  const [touched, setTouched] = useState(false);
  const touchHold = useTouchHold(setTouched);
  const paused =
    pausedOnStack || touched || !appActive || !screenFocused || appLocked;
  const [stoppedVisit, setStoppedVisit] = useState<number>();
  const stopAutoAdvance = useCallback(() => setStoppedVisit(visit), [visit]);

  const busy = useRef(false);
  const motions = useRef(new Map<string, IStackCardMotion>());
  const motionOf = useCallback((id: string, place: number) => {
    let motion = motions.current.get(id);
    if (!motion) {
      motion = {
        x: new Animated.Value(0),
        base: new Animated.Value(place),
        fade: new Animated.Value(1),
        lift: new Animated.Value(0),
      };
      motions.current.set(id, motion);
    }
    return motion;
  }, []);
  // The places the cards were last drawn in.
  const placed = useRef(new Map<string, number>());
  // How far the cards behind the front one have risen while it is aside.
  const [rise] = useState(() => new Animated.Value(0));
  // A card going back into the deck, drawn at this layer on its way.
  const [tuck, setTuck] = useState<{ id: string; z: number }>();
  const [dragDir, setDragDir] = useState<'left' | 'right'>();
  const dragValue = useRef(0);
  // Keyboard and screen reader picks move the cards at once.
  const jump = useRef(false);

  // While dragging right, the card that rises is the previous banner (the
  // back of the deck), so the card under the finger is the one that comes
  // forward.
  const visual = useMemo(() => {
    if (dragDir !== 'right' || count < 3) return order;
    return [order[0], order[count - 1], ...order.slice(1, count - 1)];
  }, [count, dragDir, order]);
  const visualRef = useRef(visual);
  const orderRef = useRef(order);
  useLayoutEffect(() => {
    visualRef.current = visual;
    orderRef.current = order;
  }, [order, visual]);
  const widthRef = useRef(width);
  const countRef = useRef(count);
  useEffect(() => {
    widthRef.current = width;
    countRef.current = count;
  }, [count, width]);

  // Each visit shows its banner as it is, without motion.
  useLayoutEffect(() => {
    rise.setValue(0);
    visualRef.current.forEach((item, place) => {
      const motion = motionOf(item.id, place);
      motion.x.setValue(0);
      motion.base.setValue(place);
      placed.current.set(item.id, place);
    });
  }, [motionOf, rise, visit]);

  // Moves the cards that are not at their places there: a banner listed or
  // gone, the previous one coming up under a drag to the right.
  const moveToPlaces = useCallback(
    (cards: IWalletBanner[], atOnce: boolean) => {
      cards.forEach((item, place) => {
        const was = placed.current.get(item.id);
        if (was === place) return;
        placed.current.set(item.id, place);
        const { base } = motionOf(item.id, place);
        if (was === undefined || atOnce) base.setValue(place);
        else {
          stackMoveTo(base, place, STACK_REORDER_MS, STACK_EASE_MOVE).forEach(
            (move) => move.start(),
          );
        }
      });
    },
    [motionOf],
  );
  useLayoutEffect(() => {
    if (busy.current) return;
    const atOnce = jump.current || !!reduceMotion;
    jump.current = false;
    moveToPlaces(visual, atOnce);
  }, [moveToPlaces, reduceMotion, visual]);
  // Ends a swap, a step or a close, which place the cards themselves, and
  // catches up with what was listed or went meanwhile.
  const release = useCallback(
    (closedId?: string) => {
      busy.current = false;
      moveToPlaces(
        visualRef.current.filter(({ id }) => id !== closedId),
        !!reduceMotion,
      );
    },
    [moveToPlaces, reduceMotion],
  );

  // How far the cards behind have risen with the front card `x` aside.
  const risenAt = useCallback(
    (x: number) => Math.min(1, Math.abs(x) / Math.max(1, (width || 1) * 0.5)),
    [width],
  );
  const nextFor = useCallback((dir: 'left' | 'right') => {
    const list = orderRef.current;
    return dir === 'left' ? list[1] : list[list.length - 1];
  }, []);

  // The swap: the front card, `from` aside, drops behind the others right
  // there and slides back into the deck while the new front finishes rising.
  // The places change first; the motion starts once React has drawn them. The
  // change of places is asked of React two frames before the card reaches its
  // furthest point, so it lands while the card is still going out, and the
  // way back starts as soon as it has landed: the card turns without stopping.
  const pendingSwap = useRef<{
    id: string;
    from: number;
    motion: IStackSwapMotion;
    before: IWalletBanner[];
    asked: boolean;
    drawn: boolean;
    after: IWalletBanner[];
    // The way out, to tell how far the cards behind have risen at a moment.
    t0: number;
    ms: number;
    easing: (t: number) => number;
    riseFrom: number;
  }>(undefined);
  const askSwap = useCallback(
    (dir: 'left' | 'right') => {
      const pending = pendingSwap.current;
      if (!pending || pending.asked) return;
      pending.asked = true;
      setTuck({ id: pending.id, z: dir === 'left' ? 0 : 9 });
      setDragDir(undefined);
      const to = nextFor(dir);
      if (to) show(to.id);
    },
    [nextFor, show],
  );
  const startBack = useCallback(() => {
    const pending = pendingSwap.current;
    if (!pending?.drawn) return;
    pendingSwap.current = undefined;
    const moves = pending.after.flatMap((item, place) => {
      const motion = motionOf(item.id, place);
      if (item.id !== pending.id) {
        return stackMoveTo(
          motion.base,
          place,
          pending.motion.settle,
          pending.motion.easing,
        );
      }
      // The card going back stays drawn until it is there.
      return [
        stackTiming(motion.x, 0, pending.motion.back, pending.motion.easing),
        stackTiming(
          motion.base,
          place,
          pending.motion.back,
          pending.motion.easing,
        ),
      ];
    });
    runStackMoves(moves, () => {
      setTuck(undefined);
      release();
    });
  }, [motionOf, release]);
  useLayoutEffect(() => {
    const pending = pendingSwap.current;
    if (!pending?.asked || pending.drawn || tuck?.id !== pending.id) return;
    pending.drawn = true;
    pending.after = visual;
    // What has risen by now goes into the places, so nothing moves on the
    // switch (the way out may still be running: work out where it is).
    const progress = pending.easing(
      Math.min(1, Math.max(0, (Date.now() - pending.t0) / pending.ms)),
    );
    const risen =
      pending.riseFrom + (risenAt(pending.from) - pending.riseFrom) * progress;
    pending.before.forEach((item, place) => {
      if (place > 0) motionOf(item.id, place).base.setValue(place - risen);
    });
    rise.setValue(0);
    visual.forEach((item, place) => placed.current.set(item.id, place));
    startBack();
  }, [motionOf, rise, risenAt, startBack, tuck, visual]);

  // Let go: the card carries on the way it was thrown, at the speed it was
  // going, until it is well aside, so the next card is in view; then swap.
  const commit = useCallback(
    (dir: 'left' | 'right', vx = 0) => {
      const item = orderRef.current[0];
      if (countRef.current < 2 || busy.current || !item) return;
      busy.current = true;
      stopAutoAdvance();
      Haptics.impact(ImpactFeedbackStyle.Light);
      const motion = motionOf(item.id, 0);
      const from = dragValue.current;
      dragValue.current = 0;
      if (reduceMotion) {
        motion.x.setValue(0);
        rise.setValue(0);
        setDragDir(undefined);
        jump.current = true;
        busy.current = false;
        const to = nextFor(dir);
        if (to) show(to.id);
        return;
      }
      const out =
        Math.max(Math.abs(from), (width || 1) * STACK_THROW_RATIO) *
        (dir === 'left' ? -1 : 1);
      // Linear: still moving when it drops behind.
      const ms = Math.min(
        STACK_THROW_MAX_MS,
        Math.max(
          STACK_SWAP_LEAD_MS,
          Math.abs(out - from) / Math.max(Math.abs(vx), STACK_THROW_MIN_SPEED),
        ),
      );
      const riseFrom = risenAt(from);
      pendingSwap.current = {
        id: item.id,
        from: out,
        motion: {
          back: STACK_TUCK_MS,
          settle: STACK_TUCK_SETTLE_MS,
          easing: STACK_EASE_TUCK,
        },
        before: visualRef.current,
        asked: false,
        drawn: false,
        after: [],
        t0: Date.now(),
        ms,
        easing: STACK_EASE_THROW,
        riseFrom,
      };
      const lead = platformEnv.isNative ? STACK_SWAP_LEAD_MS : 0;
      const ask = setTimeout(() => askSwap(dir), Math.max(0, ms - lead));
      // Apart, not in parallel: the switch stops the rise (it goes into the
      // places), and that must not stop the card on its way out.
      stackTiming(rise, risenAt(out), ms, STACK_EASE_THROW).start();
      stackTiming(motion.x, out, ms, STACK_EASE_THROW).start(() => {
        clearTimeout(ask);
        askSwap(dir);
        startBack();
      });
    },
    [
      askSwap,
      motionOf,
      nextFor,
      reduceMotion,
      rise,
      risenAt,
      show,
      startBack,
      stopAutoAdvance,
      width,
    ],
  );

  // On by itself, lightly: the deck steps up one place. A copy of the front
  // card stays on top and fades while the cards behind rise one place and the
  // card moved on fades back in at the back, on the move the cards make when
  // they close the gap after a close. Nothing goes sideways. The cards change
  // places only once the copy is drawn, so no frame shows them mid-change.
  const [ghost, setGhost] = useState<IWalletBanner>();
  const [ghostFade] = useState(() => new Animated.Value(1));
  const ghostSwitch = useRef(false);
  const ghostFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(ghostFrame.current), []);
  const autoNext = useCallback(() => {
    const item = orderRef.current[0];
    if (countRef.current < 2 || busy.current || !item) return;
    if (reduceMotion) return;
    busy.current = true;
    ghostFade.setValue(1);
    setGhost(item);
    ghostFrame.current = requestAnimationFrame(() => {
      ghostFrame.current = requestAnimationFrame(() => {
        const to = nextFor('left');
        if (!to) {
          setGhost(undefined);
          release();
          return;
        }
        ghostSwitch.current = true;
        show(to.id);
      });
    });
  }, [ghostFade, nextFor, reduceMotion, release, show]);
  useLayoutEffect(() => {
    if (!ghostSwitch.current) return;
    ghostSwitch.current = false;
    const moves = [stackTiming(ghostFade, 0, STACK_MOVE_MS, STACK_EASE_MOVE)];
    visual.forEach((item, place) => {
      placed.current.set(item.id, place);
      const motion = motionOf(item.id, place);
      motion.x.setValue(0);
      if (item.id === ghost?.id) {
        // Its copy covers the front; the card itself waits at the back,
        // unseen, and comes back in there (if it is drawn there at all).
        const drawn = place < STACK_DRAWN_PLACES;
        motion.base.setValue(place);
        motion.fade.setValue(drawn ? 0 : 1);
        if (drawn) {
          moves.push(
            stackTiming(motion.fade, 1, STACK_MOVE_MS, STACK_EASE_MOVE),
          );
        }
      } else {
        moves.push(
          ...stackMoveTo(motion.base, place, STACK_MOVE_MS, STACK_EASE_MOVE),
        );
      }
    });
    runStackMoves(moves, () => {
      setGhost(undefined);
      release();
    });
  }, [ghost, ghostFade, motionOf, release, visual]);

  // A drag that did not go far enough settles back.
  const settle = useCallback(() => {
    const item = orderRef.current[0];
    dragValue.current = 0;
    setDragDir(undefined);
    const moves = [stackTiming(rise, 0, STACK_SETTLE_MS, STACK_EASE_MOVE)];
    if (item) {
      moves.push(
        stackTiming(
          motionOf(item.id, 0).x,
          0,
          STACK_SETTLE_MS,
          STACK_EASE_MOVE,
        ),
      );
    }
    Animated.parallel(moves).start();
  }, [motionOf, rise]);

  // One drag model for both engines (see STACK_DRAG_WITH_PAN).
  // Taps open the banner through the card's own press.
  const dragging = useRef<'left' | 'right' | undefined>(undefined);
  const onDragMove = useCallback(
    (dx: number) => {
      const item = orderRef.current[0];
      if (busy.current || !item) return;
      const dir = dx < 0 ? 'left' : 'right';
      if (dragging.current !== dir && Math.abs(dx) > STACK_DRAG_START) {
        dragging.current = dir;
        setDragDir(dir);
      }
      dragValue.current = dx;
      // A lone card has nothing to bring up: it gives under the finger with
      // tension instead of following it, and goes back on release.
      motionOf(item.id, 0).x.setValue(
        countRef.current < 2 ? stackRubberBand(dx, widthRef.current) : dx,
      );
      rise.setValue(
        Math.min(1, Math.abs(dx) / Math.max(1, widthRef.current * 0.5)),
      );
    },
    [motionOf, rise],
  );
  const onDragEnd = useCallback(
    (dx: number, vx: number) => {
      dragging.current = undefined;
      if (busy.current) return;
      // A flick goes by its own direction: back toward the card's place it
      // settles there, however far aside the card still is. A slower release
      // goes by the distance.
      const away =
        Math.abs(vx) > STACK_FLICK_SPEED
          ? dx * vx > 0
          : Math.abs(dx) > widthRef.current * STACK_SWIPE_RATIO;
      if (away && countRef.current > 1) commit(dx < 0 ? 'left' : 'right', vx);
      else settle();
    },
    [commit, settle],
  );
  const dragRef = useRef({ onDragMove, onDragEnd, settle });
  useEffect(() => {
    dragRef.current = { onDragMove, onDragEnd, settle };
  }, [onDragEnd, onDragMove, settle]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .enabled(STACK_DRAG_WITH_PAN)
        .activeOffsetX([-STACK_DRAG_START, STACK_DRAG_START])
        .failOffsetY([-8, 8])
        .cancelsTouchesInView(false)
        .onStart(() => {
          dragging.current = undefined;
        })
        .onUpdate((e) => dragRef.current.onDragMove(e.translationX))
        .onEnd((e, success) => {
          if (success) {
            dragRef.current.onDragEnd(e.translationX, e.velocityX / 1000);
            return;
          }
          dragging.current = undefined;
          dragRef.current.settle();
        }),
    [],
  );
  // Web: a press on the front card (not its Close) that moves sideways past
  // the drag start becomes a drag; one that moves more up or down is left to
  // the page's scroll. The card stays with the pointer that pressed it: a
  // second finger neither takes it over nor lets it go. Only a mouse's main
  // button drags, and a release the page never sees puts the card back.
  const [deckNode, setDeckNode] = useState<HTMLElement | null>(null);
  const deckRef = useCallback((node: unknown) => {
    setDeckNode(node as HTMLElement | null);
  }, []);
  useEffect(() => {
    if (!deckNode || platformEnv.isNative) return undefined;
    let holder: number | undefined;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastT = 0;
    let vx = 0;
    const cancel = () => {
      if (holder === undefined) return;
      holder = undefined;
      dragging.current = undefined;
      if (moved) dragRef.current.settle();
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.button !== 0 ||
        (holder !== undefined && !event.isPrimary) ||
        busy.current ||
        target?.closest?.('[data-testid="home-wallet-banner-stack-close"]') ||
        !target?.closest?.('[data-testid="home-wallet-banner-stack-top"]')
      ) {
        return;
      }
      // The only press down: the release of the one before went missing.
      cancel();
      holder = event.pointerId;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      lastX = event.clientX;
      lastT = event.timeStamp;
      vx = 0;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== holder) return;
      if (isReleaseMissed(event)) {
        cancel();
        return;
      }
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (
        !moved &&
        Math.abs(dx) > STACK_DRAG_START &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        moved = true;
      }
      if (!moved) return;
      dragRef.current.onDragMove(dx);
      const dt = Math.max(1, event.timeStamp - lastT);
      vx = (event.clientX - lastX) / dt;
      lastX = event.clientX;
      lastT = event.timeStamp;
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== holder) return;
      holder = undefined;
      const still = event.timeStamp - lastT > STACK_STILL_MS;
      if (moved) {
        dragRef.current.onDragEnd(event.clientX - startX, still ? 0 : vx);
      }
    };
    const onCancel = (event: PointerEvent) => {
      if (event.pointerId === holder) cancel();
    };
    const page = deckNode.ownerDocument;
    deckNode.addEventListener('pointerdown', onDown);
    page.addEventListener('pointermove', onMove);
    page.addEventListener('pointerup', onUp);
    page.addEventListener('pointercancel', onCancel);
    page.defaultView?.addEventListener('blur', cancel);
    return () => {
      deckNode.removeEventListener('pointerdown', onDown);
      page.removeEventListener('pointermove', onMove);
      page.removeEventListener('pointerup', onUp);
      page.removeEventListener('pointercancel', onCancel);
      page.defaultView?.removeEventListener('blur', cancel);
    };
  }, [deckNode]);

  // Keyboard and screen reader picks: the cards take their places at once.
  const step = useCallback(
    (delta: 1 | -1) => {
      if (countRef.current < 2 || busy.current) return;
      const to = nextFor(delta === 1 ? 'left' : 'right');
      if (!to) return;
      stopAutoAdvance();
      focusFront.current = true;
      jump.current = true;
      show(to.id);
    },
    [nextFor, show, stopAutoAdvance],
  );
  const openBanner = useCallback(
    (item: IWalletBanner) => {
      if (busy.current) return;
      stopAutoAdvance();
      handleBannerOnPress(item);
    },
    [handleBannerOnPress, stopAutoAdvance],
  );
  // A tap on the edges sends the front card on, as a throw does.
  const onRequestNext = useCallback(() => commit('left'), [commit]);

  // Closing the last banner folds the band and the gap above it away, then
  // drops it (StackFold).
  const [folding, setFolding] = useState(false);
  const [folded, setFolded] = useState(false);
  const foldItem = useRef<IWalletBanner | undefined>(undefined);
  const endFoldMotion = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => endFoldMotion.current?.(), []);
  const onFolded = useCallback(() => {
    setFolded(true);
    if (foldItem.current) handleDismiss(foldItem.current);
  }, [handleDismiss]);
  // The header's reserved height follows the banner list, so the motion ends
  // only once the closed banner has left it (or after a second at most);
  // ending it earlier would reopen the header for a frame.
  useEffect(() => {
    if (!folded || !endFoldMotion.current) return undefined;
    const end = () => {
      endFoldMotion.current?.();
      endFoldMotion.current = undefined;
    };
    if (!count) {
      end();
      return undefined;
    }
    const timer = setTimeout(end, 1000);
    return () => clearTimeout(timer);
  }, [count, folded]);
  // A banner listed while the last one folded away brings the band back.
  useEffect(() => {
    if (!folded) return;
    if (!order.some((banner) => banner.id !== foldItem.current?.id)) return;
    endFoldMotion.current?.();
    endFoldMotion.current = undefined;
    release(foldItem.current?.id);
    foldItem.current = undefined;
    setFolding(false);
    setFolded(false);
  }, [folded, order, release]);

  // The closed card lifts and fades in place while the cards behind rise
  // into its place at once; the band keeps its height. The banner after it
  // then holds the front for the visit.
  const close = useCallback(
    (item: IWalletBanner) => {
      if (busy.current) return;
      busy.current = true;
      const others = visualRef.current.filter((other) => other.id !== item.id);
      const motion = motionOf(item.id, 0);
      // Close took keyboard focus with it: hand it to the new front card.
      const active = globalThis.document?.activeElement;
      if (active && active !== globalThis.document?.body) {
        focusFront.current = true;
      }
      placed.current.delete(item.id);
      const rises: Animated.CompositeAnimation[] = [];
      others.forEach((other, place) => {
        placed.current.set(other.id, place);
        const behind = motionOf(other.id, place + 1);
        if (reduceMotion) behind.base.setValue(place);
        else {
          rises.push(
            ...stackMoveTo(behind.base, place, STACK_MOVE_MS, STACK_EASE_MOVE),
          );
        }
      });
      const done = () => {
        motions.current.delete(item.id);
        release(item.id);
      };
      // Reduced motion: it only fades.
      const leave = [
        stackTiming(motion.fade, 0, STACK_CLOSE_MS, STACK_EASE_OUT),
      ];
      if (!reduceMotion) {
        leave.push(stackTiming(motion.lift, 1, STACK_CLOSE_MS, STACK_EASE_OUT));
      }
      Animated.parallel(leave).start(() => {
        // The banners as they are by now: one may have come or gone since the
        // press, so one that came keeps the band open and moves up too.
        const left = visualRef.current.filter((other) => other.id !== item.id);
        if (!left.length && !reduceMotion) {
          endFoldMotion.current = beginHomeHeaderMotion();
          foldItem.current = item;
          setFolding(true);
          return;
        }
        moveToPlaces(left, !!reduceMotion);
        if (left[0]) show(left[0].id);
        handleDismiss(item);
        if (!rises.length) done();
      });
      if (rises.length) runStackMoves(rises, done);
    },
    [handleDismiss, motionOf, moveToPlaces, reduceMotion, release, show],
  );

  useAutoAdvanceTimer({
    enabled:
      count > 1 &&
      !reduceMotion &&
      !screenReaderOn &&
      stoppedVisit !== visit &&
      width > 0 &&
      !folding,
    // On phones `touched` ends when a drag starts: the pan takes the touch.
    paused: paused || !!dragDir,
    runKey: `${visit}:${frontId ?? ''}`,
    onDone: autoNext,
  });

  const part = useCallback(
    (to: 0 | 1) => {
      // A tap on a touch screen also sends mouseenter; the hint is for
      // pointers that can hover.
      if (
        reduceMotion ||
        !globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches
      ) {
        return;
      }
      Animated.timing(spread, {
        toValue: to,
        duration: STACK_HOVER_MS,
        easing: STACK_EASE_OUT,
        useNativeDriver: STACK_NATIVE_DRIVER,
      }).start();
    },
    [reduceMotion, spread],
  );

  const cards = count ? (
    <Animated.View
      ref={deckRef as never}
      style={
        {
          height: stackHeight,
          // Web: vertical drags stay the page's scroll.
          ...(!platformEnv.isNative && {
            touchAction: 'pan-y',
            userSelect: 'none',
          }),
        } as never
      }
    >
      {visual.map((item, place) => {
        const tucking = item.id === tuck?.id;
        // One more card waits behind the third, faded, ready to come in as
        // the others move up.
        if (place >= STACK_DRAWN_PLACES && !tucking) return null;
        const front = place === 0 && !tucking;
        return (
          <BannerStackCard
            key={item.id}
            item={item}
            front={front}
            zIndex={tucking ? (tuck?.z ?? 0) : 10 - place}
            motion={motionOf(item.id, place)}
            rise={front || tucking ? undefined : rise}
            peek={peek}
            width={width}
            shadows={shadows}
            canStep={count > 1}
            registerButton={registerButton}
            onOpen={openBanner}
            onStep={step}
            onClose={close}
          />
        );
      })}
      {ghost ? (
        <Animated.View
          pointerEvents="none"
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: STACK_CARD_HEIGHT,
            zIndex: 20,
            opacity: ghostFade,
          }}
        >
          <BannerStackFaceBody item={ghost} shadow={shadows.rest} />
        </Animated.View>
      ) : null}
      {count > 1 ? (
        // The edges below the front card are scaled cards whose edges lie
        // outside their own frames, where native hit testing does not reach,
        // so a plain strip over them takes the tap. Keyboards use the arrow
        // keys and screen readers the Next action instead.
        <Stack
          testID="home-wallet-banner-stack-next"
          position="absolute"
          left={0}
          right={0}
          top={STACK_CARD_HEIGHT}
          // Web has no hitSlop, so the strip itself reaches down there.
          bottom={platformEnv.isNative ? 0 : -STACK_EDGE_POINTER_SLOP}
          {...(platformEnv.isNative && {
            hitSlop: {
              top: 0,
              left: 0,
              right: 0,
              bottom: STACK_EDGE_TOUCH_SLOP,
            },
          })}
          zIndex={50}
          cursor="default"
          aria-hidden
          onPress={onRequestNext}
        />
      ) : null}
    </Animated.View>
  ) : null;
  const deck =
    cards && STACK_DRAG_WITH_PAN ? (
      <GestureDetector gesture={pan}>{cards}</GestureDetector>
    ) : (
      cards
    );

  if (folded) return null;

  return (
    <StackFold folding={folding} height={stackHeight} onFolded={onFolded}>
      <YStack
        gap="$3"
        bg="$bgApp"
        // A window narrowing past the stack can lay it out narrower than its
        // padding for a frame; a negative width would turn the cards' travel
        // range around and crash the interpolation.
        onLayout={(e) =>
          setWidth(
            Math.max(0, e.nativeEvent.layout.width - 2 * BANNER_PADDING_H),
          )
        }
        {...(platformEnv.isNative ? touchHold : { ref: pauseRef })}
      >
        {deck ? (
          <Stack
            px={BANNER_PADDING_H}
            // Tamagui wires hover events only for these (not onHoverIn).
            {...(!platformEnv.isNative && {
              onMouseEnter: () => part(1),
              onMouseLeave: () => part(0),
            })}
          >
            {deck}
          </Stack>
        ) : null}
      </YStack>
    </StackFold>
  );
}

function WalletBanner({ hidden = false }: { hidden?: boolean } = {}) {
  const {
    activeAccount: { account, network, wallet, indexedAccount },
  } = useActiveAccount({ num: 0 });

  const intl = useIntl();

  const closedBannerInitRef = useRef(false);

  const bannersInitRef = useRef(false);

  const [{ banners }] = useWalletTopBannersAtom();
  const { updateWalletTopBanners } = useAccountOverviewActions().current;

  const { handleBannerOnPress } = useWalletBanner({
    account,
    network,
    wallet,
  });

  // --- Perps Referral Banner ---
  const [referralBannerHiddenForAccounts, setReferralBannerHiddenForAccounts] =
    useState<Record<string, boolean>>({});
  const hideReferralBanner = useCallback((userAddress: string) => {
    setReferralBannerHiddenForAccounts((prev) => ({
      ...prev,
      [userAddress.toLowerCase()]: true,
    }));
  }, []);

  // A global EVM deriveType change resolves a different Arbitrum address under
  // the same account/indexedAccount ids, so it must invalidate the scope too.
  // GlobalDeriveTypeUpdate carries no networkId, so skip the bump only when
  // both the landed result and the latest check's read already use the current
  // Perps deriveType. The store mutates ~100ms before emitting, so a check can
  // read a value no event has reported yet (A→B while A is landed), or a value
  // the store has already reverted (A→B→A, landing B after both events saw A).
  // Either mismatch, or a read still pending, must bump.
  const [perpsDeriveTypeRevision, setPerpsDeriveTypeRevision] = useState(0);
  const landedPerpsDeriveTypeRef = useRef<IAccountDeriveTypes | undefined>(
    undefined,
  );
  // undefined while the latest check's read is pending. A failed read restores
  // the previous value: the run cannot land, so it must not arm every later
  // event with a permanent mismatch.
  const latestReadPerpsDeriveTypeRef = useRef<IAccountDeriveTypes | undefined>(
    undefined,
  );
  const referralCheckIdRef = useRef(0);
  useEffect(() => {
    const syncPerpsDeriveType = async () => {
      // A failed read yields undefined, which invalidates conservatively.
      const deriveType = await backgroundApiProxy.serviceNetwork
        .getGlobalDeriveTypeOfNetwork({ networkId: PERPS_NETWORK_ID })
        .catch(() => undefined);
      if (
        deriveType &&
        deriveType === landedPerpsDeriveTypeRef.current &&
        deriveType === latestReadPerpsDeriveTypeRef.current
      ) {
        return;
      }
      setPerpsDeriveTypeRevision((value) => value + 1);
    };
    const onGlobalDeriveTypeUpdate = () => {
      void syncPerpsDeriveType();
    };
    appEventBus.on(
      EAppEventBusNames.GlobalDeriveTypeUpdate,
      onGlobalDeriveTypeUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.GlobalDeriveTypeUpdate,
        onGlobalDeriveTypeUpdate,
      );
    };
  }, []);

  const referralAccountScope = `${account?.id ?? ''}:${indexedAccount?.id ?? ''}:${perpsDeriveTypeRevision}`;

  const { result: scopedReferralEligibility } = usePromiseResult(
    async () => {
      if (!account?.id) {
        return null;
      }
      const scope = `${account.id}:${indexedAccount?.id ?? ''}:${perpsDeriveTypeRevision}`;
      referralCheckIdRef.current += 1;
      const checkId = referralCheckIdRef.current;
      const previousReadPerpsDeriveType = latestReadPerpsDeriveTypeRef.current;
      latestReadPerpsDeriveTypeRef.current = undefined;
      // Use the global EVM deriveType for PERPS_NETWORK_ID, not the scene-local
      // deriveType. Home may currently be on a non-EVM network (e.g. BTC with
      // 'native_segwit'), in which case the scene deriveType cannot resolve the
      // Arbitrum account.
      const globalEvmDeriveType = await backgroundApiProxy.serviceNetwork
        .getGlobalDeriveTypeOfNetwork({ networkId: PERPS_NETWORK_ID })
        .catch((error: unknown) => {
          // usePromiseResult neither lands nor retries a rejected run, so a
          // pending marker left behind would make every later
          // GlobalDeriveTypeUpdate bump the scope until the next successful
          // revalidation. Only the run still owning the ref may restore it.
          if (checkId === referralCheckIdRef.current) {
            latestReadPerpsDeriveTypeRef.current = previousReadPerpsDeriveType;
          }
          throw error;
        });
      // usePromiseResult only lands the latest run, so an older read resolving
      // late must not overwrite the newer one.
      if (checkId === referralCheckIdRef.current) {
        latestReadPerpsDeriveTypeRef.current = globalEvmDeriveType;
      }
      const eligibility =
        await backgroundApiProxy.serviceHyperliquidReferral.checkBannerReferralEligibility(
          {
            accountId: account.id,
            indexedAccountId: indexedAccount?.id || undefined,
            deriveType: globalEvmDeriveType,
          },
        );
      return { scope, deriveType: globalEvmDeriveType, eligibility };
    },
    [account?.id, indexedAccount?.id, perpsDeriveTypeRevision],
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  // Keep the last result while a focus/reconnect revalidation is in flight:
  // the eligible path always hits the network (~1s), and clearing the result
  // meanwhile drops the banner and re-inserts it at index 0 on every tab
  // switch. A result from a previous account or deriveType is never shown.
  const landedReferralResult =
    scopedReferralEligibility?.scope === referralAccountScope
      ? scopedReferralEligibility
      : undefined;
  const referralEligibility = landedReferralResult?.eligibility;
  landedPerpsDeriveTypeRef.current = landedReferralResult?.deriveType;

  const referralAccountScopeRef = useRef(referralAccountScope);
  referralAccountScopeRef.current = referralAccountScope;

  useEffect(() => {
    const onBound = ({ userAddress }: { userAddress: string }) =>
      hideReferralBanner(userAddress);
    appEventBus.on(EAppEventBusNames.PerpsReferralBound, onBound);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpsReferralBound, onBound);
    };
  }, [hideReferralBanner]);

  const handleReferralBind = useCallback(async () => {
    // Guard against eligibility flipping mid-signing (race condition).
    if (!referralEligibility?.shouldShow) return;
    if (
      !referralEligibility?.resolvedAddress ||
      !referralEligibility?.resolvedAccountId
    )
      return;
    const { resolvedAccountId, resolvedAddress } = referralEligibility;
    const isCurrentAccount = () =>
      referralAccountScopeRef.current === referralAccountScope;
    if (!isCurrentAccount()) return;
    const handleAlreadyBound = () => {
      hideReferralBanner(resolvedAddress);
      Toast.message({
        title: intl.formatMessage({
          id: ETranslations.perps__referral_already_bound__msg,
        }),
      });
    };

    try {
      const eligibility =
        await backgroundApiProxy.serviceHyperliquidReferral.checkBannerReferralEligibility(
          { accountId: resolvedAccountId, forceRefresh: true },
        );
      if (!isCurrentAccount()) return;
      if (
        eligibility.resolvedAddress &&
        eligibility.resolvedAddress !== resolvedAddress
      ) {
        throw new OneKeyLocalError('Referral account changed');
      }
      if (eligibility.reason === 'already_has_referrer') {
        await backgroundApiProxy.serviceHyperliquidReferral.invalidateBannerCache(
          { userAddress: resolvedAddress },
        );
        handleAlreadyBound();
        return;
      }
      if (
        !eligibility.shouldShow ||
        eligibility.resolvedAddress !== resolvedAddress
      ) {
        throw new OneKeyLocalError(
          'Referral eligibility could not be confirmed',
        );
      }

      const { typedData, action, nonce } =
        await backgroundApiProxy.serviceHyperliquidReferral.buildSetReferrerTypedData(
          { code: HYPERLIQUID_REFERRAL_CODE },
        );

      if (!isCurrentAccount()) return;
      const signatureHex = await backgroundApiProxy.serviceSend.signMessage({
        unsignedMessage: {
          type: EMessageTypesEth.TYPED_DATA_V4,
          message: JSON.stringify(typedData),
          payload: [resolvedAddress, JSON.stringify(typedData)],
        },
        accountId: resolvedAccountId,
        networkId: PERPS_NETWORK_ID,
      });

      if (
        !isCurrentAccount() ||
        !signatureHex ||
        typeof signatureHex !== 'string'
      )
        return;

      const submitResult =
        await backgroundApiProxy.serviceHyperliquidReferral.submitSetReferrerWithSignature(
          { action, nonce, signatureHex },
        );

      if (submitResult.status === 'ok') {
        await backgroundApiProxy.serviceHyperliquidReferral.invalidateBannerCache(
          { userAddress: resolvedAddress },
        );
        if (!isCurrentAccount()) return;
        void backgroundApiProxy.serviceRookieGuide.recordTaskCompleted(
          ERookieTaskType.HYPERLIQUID_REFERRAL,
        );
        hideReferralBanner(resolvedAddress);
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.perps__fee_discount_activated__msg,
          }),
        });
      }
    } catch (e) {
      const alreadySet = (e as { data?: { referralAlreadySet?: boolean } })
        ?.data?.referralAlreadySet;
      if (alreadySet) {
        const isBound = await backgroundApiProxy.serviceHyperliquidReferral
          .refreshReferralBinding({ userAddress: resolvedAddress })
          .catch(() => false);
        if (!isCurrentAccount()) {
          return;
        }
        if (isBound) {
          handleAlreadyBound();
          return;
        }
      }
      if (!isCurrentAccount()) {
        return;
      }
      errorToastUtils.showToastOfError(e);
      if (!errorToastUtils.wasAutoToastShown(e)) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.perps__claim_failed__msg,
          }),
        });
      }
      throw e;
    }
  }, [referralEligibility, referralAccountScope, hideReferralBanner, intl]);

  const handleSnoozeReferralBanner = useCallback(async () => {
    if (!referralEligibility?.resolvedAddress) return;
    await backgroundApiProxy.serviceHyperliquidReferral.snoozeReferralBanner({
      userAddress: referralEligibility.resolvedAddress,
    });
    hideReferralBanner(referralEligibility.resolvedAddress);
  }, [referralEligibility, hideReferralBanner]);

  const handleReferralBannerPress = useCallback(() => {
    let snoozed = false;
    Dialog.show({
      icon: 'GiftSolid',
      tone: 'success',
      title: intl.formatMessage({
        id: ETranslations.perps__claim_fee_discount__title,
      }),
      showFooter: false,
      renderContent: (
        <PerpsReferralDialogContent
          onConfirm={handleReferralBind}
          onSnoozeChange={(checked) => {
            snoozed = checked;
          }}
        />
      ),
      onClose: () => {
        if (snoozed) {
          void handleSnoozeReferralBanner();
        }
      },
    });
  }, [handleReferralBind, handleSnoozeReferralBanner, intl]);

  const referralBannerItem: IWalletBanner | null = useMemo(() => {
    if (
      referralBannerHiddenForAccounts[
        referralEligibility?.resolvedAddress ?? ''
      ] ||
      !referralEligibility?.shouldShow
    )
      return null;
    return {
      _id: PERPS_REFERRAL_BANNER_ID,
      id: PERPS_REFERRAL_BANNER_ID,
      title: intl.formatMessage({
        id: ETranslations.perps__claim_fee_discount__title,
      }),
      description: intl.formatMessage({
        id: ETranslations.perps__claim_fee_discount_short__desc,
      }),
      src: '',
      button: '',
      rank: 0,
      closeable: false,
      closeForever: false,
      useSystemBrowser: false,
      theme: 'light',
      position: 'home',
      icon: 'GiftSolid',
    };
  }, [
    referralBannerHiddenForAccounts,
    referralEligibility?.resolvedAddress,
    referralEligibility?.shouldShow,
    intl,
  ]);

  const [closedForeverBanners, setClosedForeverBanners] = useState<
    Record<string, boolean>
  >({});

  const { result: latestBanners } = usePromiseResult(
    async () => {
      if (isNil(account?.id)) {
        return [];
      }
      const resp =
        await backgroundApiProxy.serviceWalletBanner.fetchWalletBanner({
          accountId: account.id,
        });
      bannersInitRef.current = true;
      return resp;
    },
    [account?.id],
    {
      initResult: [],
    },
  );

  usePromiseResult(async () => {
    if (!closedBannerInitRef.current || !bannersInitRef.current) return;

    const filteredBanners = latestBanners.filter((banner) => {
      if (banner.position && banner.position !== 'home') {
        return false;
      }
      if (banner.networkIds && banner.networkIds.length > 0) {
        if (!network?.id || !banner.networkIds.includes(network.id)) {
          return false;
        }
      }
      return !closedForeverBanners[banner.id];
    });
    // Inject Perps referral banner at the beginning
    const allBanners = referralBannerItem
      ? [referralBannerItem, ...filteredBanners]
      : filteredBanners;
    updateWalletTopBanners({
      banners: allBanners,
    });
    await backgroundApiProxy.serviceWalletBanner.updateLocalTopBanners({
      topBanners: filteredBanners,
    });
  }, [
    latestBanners,
    closedForeverBanners,
    updateWalletTopBanners,
    network?.id,
    referralBannerItem,
  ]);

  const bannersRef = useRef(banners);
  bannersRef.current = banners;
  const handleDismiss = useCallback(
    async (item: IWalletBanner) => {
      if (item.closeable) {
        closedBanners[item.id] = true;
        setClosedForeverBanners((prev) => ({
          ...prev,
          [item.id]: true,
        }));
        // It leaves the list together with its card. The filter above takes it
        // out only a render later, and not at all while the banners can't be
        // fetched; until then its card would be drawn again.
        updateWalletTopBanners({
          banners: bannersRef.current.filter(({ id }) => id !== item.id),
        });
        defaultLogger.wallet.walletBanner.walletBannerClicked({
          bannerId: item.id,
          type: 'close',
        });
        if (item.closeForever) {
          await backgroundApiProxy.serviceWalletBanner.updateClosedForeverBanners(
            {
              bannerId: item.id,
              closedForever: true,
            },
          );
        }
      }
    },
    [updateWalletTopBanners],
  );

  const initLocalBanners = useCallback(async () => {
    const walletBannerRawData =
      await backgroundApiProxy.simpleDb.walletBanner.getRawData();
    const localTopBanners = walletBannerRawData?.topBanners ?? [];
    const localClosedForeverBanners = walletBannerRawData?.closedForever ?? {};
    updateWalletTopBanners({
      banners: localTopBanners,
    });
    closedBannerInitRef.current = true;
    setClosedForeverBanners({
      ...closedBanners,
      ...localClosedForeverBanners,
    });
  }, [updateWalletTopBanners, setClosedForeverBanners]);

  useEffect(() => {
    void initLocalBanners();
  }, [initLocalBanners]);

  const { gtMd } = useMedia();
  const isStripLayout = !platformEnv.isNative && gtMd;

  const { isBotWallet, isBotWalletDeactivated } = useBotWalletDeactivatedStatus(
    {
      walletId: wallet?.id,
    },
  );
  const isBotWalletReceiveBlocked = shouldBlockBotWalletReceive({
    isBotWallet,
    isBotWalletDeactivated,
  });

  const wrappedHandleBannerOnPress = useCallback(
    (item: IWalletBanner) => {
      if (item.id === PERPS_REFERRAL_BANNER_ID) {
        handleReferralBannerPress();
        return;
      }
      const href = (item.href ?? '').toLowerCase();
      const looksLikeDepositTarget =
        href.includes('receive') ||
        href.includes('deposit') ||
        href.includes('/buy') ||
        href.includes('fund');
      if (isBotWalletReceiveBlocked && looksLikeDepositTarget) {
        Toast.error({
          title: '该钱包已停用，无法接收资产',
        });
        return;
      }
      void handleBannerOnPress(item);
    },
    [handleBannerOnPress, handleReferralBannerPress, isBotWalletReceiveBlocked],
  );

  if (hidden) {
    return null;
  }

  if (banners.length === 0) {
    return null;
  }

  if (isStripLayout) {
    return (
      <DesktopBannerStrip
        banners={banners}
        handleBannerOnPress={wrappedHandleBannerOnPress}
        handleDismiss={handleDismiss}
      />
    );
  }

  return (
    <BannerStack
      banners={banners}
      handleBannerOnPress={wrappedHandleBannerOnPress}
      handleDismiss={handleDismiss}
    />
  );
}

export default WalletBanner;
