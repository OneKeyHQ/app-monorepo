import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  BUTTON_DISABLED_COLORS,
  Badge,
  Button,
  DashText,
  ESwitchSize,
  Icon,
  LottieView,
  Page,
  Popover,
  SizableText,
  Stack,
  Switch,
  Tooltip,
  XStack,
  YStack,
  resetToRoute,
  runAfterActionListClose,
  useIsOverlayPage,
  useMedia,
  usePopoverContext,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { FormatHyperlinkText } from '@onekeyhq/kit/src/components/HyperlinkText';
import { PrivacyRegionNotice } from '@onekeyhq/kit/src/components/PrivacyRegionNotice';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useHelpLink } from '@onekeyhq/kit/src/hooks/useHelpLink';
import {
  type IPrivacyRegionCheck,
  usePrivacyRegionCheck,
} from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  useSwapActions,
  useSwapDeferredQuoteAtom,
  useSwapFromTokenAmountAtom,
  useSwapManualSelectQuoteProvidersAtom,
  useSwapProviderSupportReceiveAddressAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapQuoteListAtom,
  useSwapRecipientAddressSetting,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedTokenMultiplierStatusAtom,
  useSwapToAnotherAccountAddressAtom,
  useSwapToAnotherAccountSwitch,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  isSwapOrBridgeQuoteType,
  isSwapQuoteInputAmountValid,
  isSwapQuoteProvenForCurrentRequest,
  isSwapQuoteRequestForCurrentInput,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import {
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalAddressBookRoutes } from '@onekeyhq/shared/src/routes/addressBook';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import {
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSettledSwapRecipientRequired } from '../../hooks/useSettledSwapRecipientRequired';
import {
  useSwapAddressInfo,
  useSwapRecipientAddressInfo,
} from '../../hooks/useSwapAccount';
import {
  getSwapRecipientValidationAccountId,
  shouldShowSwapRecipientEntry,
} from '../../hooks/useSwapAccount.utils';
import { useSwapCreateAddressPress } from '../../hooks/useSwapCreateAddress';
import { useSwapDepositEntryPress } from '../../hooks/useSwapDepositEntry';
import {
  shouldBlockSwapActionForIncognitoRecipientInput,
  shouldEnableSwapIncognitoRecipientValidation,
  shouldShowSwapIncognitoRecipientInput,
  useSwapIncognitoRecipientInput,
} from '../../hooks/useSwapIncognitoRecipientInput';
import {
  useSwapActionState,
  useSwapQuoteProgressState,
  useSwapSlippagePercentageModeInfo,
} from '../../hooks/useSwapState';
import {
  useSwapStockTopUpRequest,
  useSwapStockTopUpSourcePrewarm,
} from '../../hooks/useSwapStockTopUp';
import { SwapTestIDs } from '../../testIDs';
import { buildSwapIncognitoSettingsUpdate } from '../../utils/incognitoSettings';
import {
  SWAP_ACTION_CONTENT_EXIT_MS,
  SWAP_ACTION_CONTENT_EXIT_PX,
  SWAP_ACTION_CONTENT_FADE_EASING,
  SWAP_ACTION_CONTENT_FADE_MS,
  SWAP_ACTION_CONTENT_RISE_EASING,
  SWAP_ACTION_CONTENT_RISE_MS,
  SWAP_ACTION_CONTENT_RISE_PX,
} from '../../utils/swapActionContentMotion';
import { resolveSwapActionGate } from '../../utils/swapCreateAddressActionUtils';

import { SwapActionContentMotion } from './SwapActionContentMotion';
import {
  useSwapAmountKeypadSelector,
  useSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import { SwapIncognitoRecipientInput } from './SwapIncognitoRecipientInput';
import { PercentageStageOnKeyboard } from './SwapInputContainer';
import { SwapSmoothReveal } from './SwapSmoothReveal';
import { SwapXmrPrivacyNotice } from './SwapXmrPrivacyNotice';

import type { IXmrSwapPaymentStatus } from '../../hooks/useSwapXmrPaymentCheck';

interface ISwapActionsStateProps {
  disabled?: boolean;
  forceNoConnectWallet?: boolean;
  forceQuoteActionLoading?: boolean;
  onRefreshQuote?: () => void;
  onPreSwap: () => void;
  xmrPaymentStatus?: IXmrSwapPaymentStatus;
  privacyRegion?: IPrivacyRegionCheck;
  onOpenRecipientAddress: () => void;
  onSelectPercentageStage?: (stage: number) => void;
  stockRecipientSnapshotScope?: string;
}

// cspell:ignore ellipsize

function IncognitoTooltipText({
  intro,
  description,
  onAction,
}: {
  intro: string;
  description: string;
  onAction?: (url: string) => void;
}) {
  return (
    <YStack gap="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intro}
      </SizableText>
      <FormatHyperlinkText
        autoExecuteParsedAction={false}
        onAction={onAction}
        size="$bodyMd"
        color="$textSubdued"
        urlTextProps={{
          color: '$textInfo',
        }}
        underlineTextProps={{
          color: '$textInfo',
        }}
      >
        {description}
      </FormatHyperlinkText>
    </YStack>
  );
}

function IncognitoPopoverContent({
  intro,
  description,
}: {
  intro: string;
  description: string;
}) {
  const { closePopover } = usePopoverContext();
  const handleAction = useCallback(
    (url: string) => {
      void runAfterActionListClose(
        () => closePopover?.(),
        () => openUrlExternal(url),
        { waitForAnimation: false },
      );
    },
    [closePopover],
  );

  return (
    <Stack px="$5" pt="$1" pb="$5">
      <IncognitoTooltipText
        intro={intro}
        description={description}
        onAction={handleAction}
      />
    </Stack>
  );
}

// The action button draws its own content, so Button would fade it when
// disabled; it takes Button's disabled fill instead. Passed as plain props and
// only while disabled: on web, Tamagui's `disabledStyle` keys off the
// aria-disabled attribute being present, which Button renders even when the
// button is enabled.
const ACTION_BUTTON_DISABLED_STYLE = {
  opacity: 1,
  bg: BUTTON_DISABLED_COLORS.bg,
} as const;

// On web, new content in the action button (a label, or the quote dots) rises
// into place, and when the fill stays the same the old content leaves upward
// a little quicker. The fill switches in the same frame: the button flips
// between a light fill with dark content and a black fill with white text, so
// a fill tween would first show the new content on the wrong fill, and across
// such a flip the old content would sit on the wrong fill and is skipped. The
// fade and the rise run apart, so the text reads while it still glides up.
// Native runs the same motion in SwapActionContentMotion.native.
const CONTENT_FADE_EASING = `cubic-bezier(${SWAP_ACTION_CONTENT_FADE_EASING.join(', ')})`;
const CONTENT_RISE_EASING = `cubic-bezier(${SWAP_ACTION_CONTENT_RISE_EASING.join(', ')})`;
const CONTENT_EXIT_LAYER_STYLE =
  'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none';

function useActionContentMotion(contentKey: string | null, fillKey: boolean) {
  const buttonRef = useRef<HTMLElement | null>(null);
  const previous = useRef({ contentKey, fillKey });
  const shown = useRef<{ node: Element; text: string; width: number } | null>(
    null,
  );
  const animations = useRef<Animation[]>([]);
  const exitLayer = useRef<HTMLElement | null>(null);
  const pendingContent = useRef<MutationObserver | null>(null);
  const contentResize = useRef<ResizeObserver | null>(null);

  // Content swapped in while the last exit overlay is still on the button
  // lands after it, so skip the overlay rather than take the first child.
  const findContent = useCallback(
    (button: HTMLElement | null) =>
      (button &&
        Array.from(button.children).find(
          (child) => child !== exitLayer.current,
        )) ??
      null,
    [],
  );
  // The laid-out width is kept so the leaving copy wraps its text as the
  // content did, and follows the content when the button resizes.
  const remember = useCallback((content: Element | null) => {
    shown.current = content
      ? {
          node: content,
          text: content.textContent ?? '',
          width: content instanceof HTMLElement ? content.offsetWidth : 0,
        }
      : null;
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    contentResize.current ??= new ResizeObserver(() => {
      const current = shown.current;
      if (current?.node instanceof HTMLElement) {
        shown.current = { ...current, width: current.node.offsetWidth };
      }
    });
    contentResize.current.disconnect();
    if (content) {
      contentResize.current.observe(content);
    }
  }, []);
  const enter = useCallback(
    (
      content: Element,
      reduced: boolean,
      from: { opacity: number; y: number },
    ) => {
      animations.current.forEach((animation) => animation.cancel());
      animations.current = [
        content.animate(
          { opacity: [from.opacity, 1] },
          {
            duration: SWAP_ACTION_CONTENT_FADE_MS * (1 - from.opacity),
            easing: CONTENT_FADE_EASING,
          },
        ),
      ];
      if (!reduced) {
        animations.current.push(
          content.animate(
            { transform: [`translateY(${from.y}px)`, 'translateY(0)'] },
            {
              duration:
                SWAP_ACTION_CONTENT_RISE_MS *
                (from.y / SWAP_ACTION_CONTENT_RISE_PX),
              easing: CONTENT_RISE_EASING,
            },
          ),
        );
      }
    },
    [],
  );

  // A button that attaches after the last change (the other layout's button
  // after a resize) records what it shows, so its next change can leave.
  const ref = useCallback(
    (node: HTMLElement | null) => {
      buttonRef.current = node;
      if (node && !platformEnv.isNative) {
        remember(findContent(node));
      }
    },
    [findContent, remember],
  );

  useLayoutEffect(() => {
    if (platformEnv.isNative) {
      return;
    }
    pendingContent.current?.disconnect();
    pendingContent.current = null;
    const button = buttonRef.current;
    const content = findContent(button);
    const last = previous.current;
    const before = shown.current;
    previous.current = { contentKey, fillKey };
    remember(content);
    if (last.fillKey !== fillKey) {
      // A copy still leaving would now sit on the wrong fill.
      exitLayer.current?.remove();
      exitLayer.current = null;
    }
    if (last.contentKey === contentKey || !button) {
      return;
    }
    const reduced = globalThis.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    // Where an interrupted entrance has got to. The leaving copy starts there,
    // and the next entrance carries on from it, so quick successive changes
    // neither flash the old content nor drop the new one back to invisible.
    const [fade, rise] = animations.current;
    const inFlight = animations.current.some(
      (animation) => animation.playState === 'running',
    );
    const progress = (animation?: Animation) =>
      animation?.effect?.getComputedTiming().progress ?? 1;
    const reached = {
      opacity: inFlight ? progress(fade) : 1,
      y:
        inFlight && !reduced
          ? SWAP_ACTION_CONTENT_RISE_PX * (1 - progress(rise))
          : 0,
    };

    // The old content is already out of the tree (or holds the new text), so
    // a copy of it leaves from an overlay on the button.
    exitLayer.current?.remove();
    exitLayer.current = null;
    if (before && last.fillKey === fillKey) {
      const copy = before.node.cloneNode(true) as Element;
      if (before.node === content) {
        copy.textContent = before.text;
      }
      // The overlay spans the button's padding too; at its old width the
      // copy keeps its line breaks.
      if (copy instanceof HTMLElement && before.width > 0) {
        copy.style.width = `${before.width}px`;
        copy.style.flexShrink = '0';
      }
      const layer = document.createElement('div');
      layer.style.cssText = CONTENT_EXIT_LAYER_STYLE;
      // The leaving label must not join the button's accessible name.
      layer.setAttribute('aria-hidden', 'true');
      layer.append(copy);
      button.append(layer);
      exitLayer.current = layer;
      const removeLayer = () => layer.remove();
      copy
        .animate(
          reduced
            ? { opacity: [reached.opacity, 0] }
            : {
                opacity: [reached.opacity, 0],
                transform: [
                  `translateY(${reached.y}px)`,
                  `translateY(${reached.y - SWAP_ACTION_CONTENT_EXIT_PX}px)`,
                ],
              },
          {
            duration: SWAP_ACTION_CONTENT_EXIT_MS,
            easing: CONTENT_FADE_EASING,
          },
        )
        .finished.then(removeLayer, removeLayer);
    }

    if (content) {
      enter(
        content,
        reduced,
        inFlight ? reached : { opacity: 0, y: SWAP_ACTION_CONTENT_RISE_PX },
      );
      return;
    }
    // The new content mounts later (the quote dots suspend first), so it
    // enters once it is in the tree.
    const observer = new MutationObserver(() => {
      const mounted = findContent(button);
      if (!mounted) {
        return;
      }
      observer.disconnect();
      pendingContent.current = null;
      remember(mounted);
      enter(mounted, reduced, { opacity: 0, y: SWAP_ACTION_CONTENT_RISE_PX });
    });
    observer.observe(button, { childList: true });
    pendingContent.current = observer;
  }, [contentKey, enter, fillKey, findContent, remember]);

  useEffect(
    () => () => {
      pendingContent.current?.disconnect();
      contentResize.current?.disconnect();
    },
    [],
  );
  return ref;
}

const SwapActionsState = ({
  disabled,
  forceNoConnectWallet,
  forceQuoteActionLoading,
  onRefreshQuote,
  onPreSwap,
  xmrPaymentStatus,
  privacyRegion: sharedPrivacyRegion,
  onOpenRecipientAddress,
  onSelectPercentageStage,
  stockRecipientSnapshotScope,
}: ISwapActionsStateProps) => {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [currentQuoteRes] = useSwapQuoteCurrentSelectAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [, setSwapManualSelectQuoteProvider] =
    useSwapManualSelectQuoteProvidersAtom();
  const [quoteEventTotalCount, setSwapQuoteEventTotalCount] =
    useSwapQuoteEventTotalCountAtom();
  const [, setSwapQuoteList] = useSwapQuoteListAtom();
  const [swapToAnotherAccountAddress] = useSwapToAnotherAccountAddressAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [multiplierStatus] = useSwapSelectedTokenMultiplierStatusAtom();
  const [deferredQuote] = useSwapDeferredQuoteAtom();
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const isXmrSource = isXmrSwapNetwork(fromToken?.networkId);
  const isXmrDestination = isXmrSwapNetwork(toToken?.networkId);
  const xmrAddressInfo = isXmrSource ? swapFromAddressInfo : swapToAddressInfo;
  const xmrNetworkId = isXmrSource ? fromToken?.networkId : toToken?.networkId;
  const xmrAccountId = xmrAddressInfo.accountInfo?.account?.id;
  const shouldShowXmrPrivacyNotice =
    isSwapOrBridgeQuoteType(swapTypeSwitch) &&
    (isXmrSource || isXmrDestination) &&
    xmrAddressInfo.isAddressInfoReady;
  // Publishing a recipient must not change its own validation account or readiness.
  const recipientValidationAddressInfo = useSwapAddressInfo(
    ESwapDirectionType.TO,
    {
      useCustomRecipientAddress: false,
    },
  );
  const {
    cleanQuoteInterval,
    closeQuoteEvent,
    loadSwapSelectTokenDetail,
    requestSelectedTokenBalanceRefresh,
    quoteAction,
  } = useSwapActions().current;
  const swapActionState = useSwapActionState(xmrPaymentStatus);
  const noConnectWallet = Boolean(
    forceNoConnectWallet || swapActionState.noConnectWallet,
  );
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const swapSlippageRef = useRef(slippageItem);
  const hasEverShownCostSavingsRef = useRef(false);
  const [swapProviderSupportReceiveAddress] =
    useSwapProviderSupportReceiveAddressAtom();
  const [{ swapIncognitoMode }, setSettings] = useSettingsAtom();
  const [swapEnableRecipientAddress] = useSwapRecipientAddressSetting();
  const [swapToAnotherAccountSwitchOn, setRecipientEnabled] =
    useSwapToAnotherAccountSwitch();
  const isPrivacyModeActive =
    swapIncognitoMode && isSwapOrBridgeQuoteType(swapTypeSwitch);
  const localPrivacyRegion = usePrivacyRegionCheck(
    isPrivacyModeActive && !sharedPrivacyRegion,
  );
  const privacyRegion = sharedPrivacyRegion ?? localPrivacyRegion;
  const { isBlocked: isPrivacyRegionBlocked, status: privacyRegionStatus } =
    privacyRegion;
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const { quoteLoading, quoteEventFetching } = useSwapQuoteProgressState();
  const swapRecipientAddressInfo = useSwapRecipientAddressInfo(
    swapEnableRecipientAddress && !isXmrDestination,
  );
  if (swapSlippageRef.current !== slippageItem) {
    swapSlippageRef.current = slippageItem;
  }
  const themeVariant = useThemeVariant();
  const [desktopActionWidth, setDesktopActionWidth] = useState<number>();

  const isModalPage = useIsOverlayPage();
  const { gtMd, md } = useMedia();
  const isDesktopModalPage = isModalPage && !md;
  const incognitoHelpLink = useHelpLink({
    path: 'articles/14430164',
  });
  const incognitoTitle = intl.formatMessage({
    id: ETranslations.trade_privacy_mode,
  });
  const incognitoTooltipIntro = intl.formatMessage({
    id: ETranslations.trade_privacy_mode_tooltips,
  });
  const incognitoTooltipDescription = useMemo(
    () =>
      `${intl.formatMessage({
        id: ETranslations.trade_privacy_mode_compliance__desc,
      })} <url>${incognitoHelpLink}<underline>${intl.formatMessage({
        id: ETranslations.trade_incognito_read_more,
      })}</underline></url>`,
    [incognitoHelpLink, intl],
  );
  const incognitoTooltipContent = useMemo(
    () => (
      <IncognitoTooltipText
        intro={incognitoTooltipIntro}
        description={incognitoTooltipDescription}
        onAction={openUrlExternal}
      />
    ),
    [incognitoTooltipDescription, incognitoTooltipIntro],
  );
  const incognitoPopoverContent = useMemo(
    () => (
      <IncognitoPopoverContent
        intro={incognitoTooltipIntro}
        description={incognitoTooltipDescription}
      />
    ),
    [incognitoTooltipDescription, incognitoTooltipIntro],
  );

  // OK-58977: `swapProviderSupportReceiveAddressAtom` is computed from the
  // currently selected quote and falls back to "supported" whenever no quote
  // result is selected — which is the case for the whole input-debounce plus
  // quoting window on every quote refresh. Trusting that fallback used to
  // expand the recipient entry mid-quote and collapse it again right after.
  // Hold the last definitive value while a quote for the current input is
  // pending, and adopt the atom value once that quote settles — either with
  // a result (the provider's real support) or definitively without one
  // (back to the fallback) — so a previous pair's value cannot outlive its
  // own quote cycle. `quoteActionLock` matching the current input separates
  // "settled with no result" from the pre-quote debounce window, and
  // `actionLock`/`quoteEventCompleted` keep the request-starting interval
  // (lock written, fetching flag not yet set while `closeApproving` awaits)
  // counted as pending.
  const quoteRequestMatchesCurrentInput = isSwapQuoteRequestForCurrentInput({
    currentAccountId: swapFromAddressInfo?.accountInfo?.account?.id,
    currentAddress: swapFromAddressInfo?.address,
    currentReceivingAddress: swapToAddressInfo?.address,
    currentSwapType: swapTypeSwitch,
    fromAmount: fromTokenAmount.value,
    toAmount: toTokenAmount.value,
    fromToken,
    toToken,
    quoteKind: quoteActionLock?.kind ?? ESwapQuoteKind.SELL,
    quoteRequest: quoteActionLock,
  });
  const isQuoteSettledWithoutResult =
    !currentQuoteRes &&
    !quoteLoading &&
    !quoteEventFetching &&
    !quoteActionLock.actionLock &&
    quoteEventCompleted &&
    quoteRequestMatchesCurrentInput;
  const quoteProvenForCurrentInput = isSwapQuoteProvenForCurrentRequest({
    quote: currentQuoteRes,
    quoteEventTotalCount,
    quoteLoading,
    quoteEventFetching,
    quoteActionLocked: Boolean(quoteActionLock.actionLock),
    requestMatchesCurrentInput: quoteRequestMatchesCurrentInput,
  });
  const quoteSettledWithResult =
    quoteProvenForCurrentInput &&
    quoteEventCompleted &&
    !quoteLoading &&
    !quoteEventFetching;
  const settledProviderSupportRef = useRef(swapProviderSupportReceiveAddress);
  if (quoteSettledWithResult || isQuoteSettledWithoutResult) {
    settledProviderSupportRef.current = swapProviderSupportReceiveAddress;
  }
  const providerSupportReceiveAddressSettled =
    settledProviderSupportRef.current;

  // Hold the "recipient required" verdict the same way as provider support
  // above: the action button's shouldEnterRecipient flips false during every
  // quote refresh/loading window, which would collapse and re-expand the
  // recipient entry on each quote cycle. Adopt a new verdict only when a
  // quote settles and the target address resolution is ready, so the row
  // keeps its pre-quote state while quoting and only moves when the settled
  // outcome actually changed. (OK-58326)
  const recipientRequiredSettled = useSettledSwapRecipientRequired({
    swapType: swapTypeSwitch,
    fromToken,
    toToken,
    sourceAccountId: swapFromAddressInfo?.accountInfo?.account?.id,
    // Raw selection atom: the hook itself rejects a retained quote whose
    // token pair no longer matches the current selection.
    quoteResult: currentQuoteRes,
    // Active-request proof: see isSwapQuoteProvenForCurrentRequest for why
    // event membership, the lock match, and the request-starting interval all
    // have to be checked together.
    quoteProvenForCurrentInput,
    quoteSettledWithoutResult: isQuoteSettledWithoutResult,
    isAddressInfoReady: swapToAddressInfo.isAddressInfoReady,
    hasTargetAddress: Boolean(swapToAddressInfo.address),
    noConnectWallet,
  });

  const shouldShowRecipientForCurrentState = useMemo(
    () =>
      !isXmrDestination &&
      shouldShowSwapRecipientEntry({
        swapType: swapTypeSwitch,
        incognitoMode: swapIncognitoMode,
        recipientAddressSettingOn: swapEnableRecipientAddress,
        recipientRequired: recipientRequiredSettled,
        providerSupportReceiveAddress: Boolean(
          providerSupportReceiveAddressSettled,
        ),
        hasFromToken: Boolean(fromToken),
        hasToToken: Boolean(toToken),
      }),
    [
      isXmrDestination,
      swapIncognitoMode,
      swapEnableRecipientAddress,
      recipientRequiredSettled,
      providerSupportReceiveAddressSettled,
      fromToken,
      swapTypeSwitch,
      toToken,
    ],
  );

  // Stock token switches intentionally clear the pay token while the new
  // network-scoped token is resolved. Keep an already visible recipient row
  // mounted through that transition; otherwise the temporary missing token
  // makes the row collapse and re-expand even though the setting is enabled.
  const recipientVisibilityScopeRef = useRef({
    swapType: swapTypeSwitch,
    visible: false,
  });
  if (recipientVisibilityScopeRef.current.swapType !== swapTypeSwitch) {
    recipientVisibilityScopeRef.current = {
      swapType: swapTypeSwitch,
      visible: false,
    };
  }
  if (shouldShowRecipientForCurrentState) {
    recipientVisibilityScopeRef.current.visible = true;
  }
  if (!swapEnableRecipientAddress) {
    recipientVisibilityScopeRef.current.visible = false;
  }
  const shouldKeepRecipientVisibleDuringStockTokenTransition = Boolean(
    swapTypeSwitch === ESwapTabSwitchType.STOCK &&
    recipientVisibilityScopeRef.current.visible &&
    swapEnableRecipientAddress &&
    (!fromToken || !toToken),
  );
  const shouldShowRecipient =
    shouldShowRecipientForCurrentState ||
    shouldKeepRecipientVisibleDuringStockTokenTransition;

  const shouldShowIncognitoRecipientInput = useMemo(
    () =>
      !isXmrDestination &&
      shouldShowSwapIncognitoRecipientInput({
        incognitoMode: swapIncognitoMode,
        providerSupportsRecipient: providerSupportReceiveAddressSettled,
        swapType: swapTypeSwitch,
      }),
    [
      isXmrDestination,
      swapIncognitoMode,
      providerSupportReceiveAddressSettled,
      swapTypeSwitch,
    ],
  );

  const incognitoRecipientNetworkId =
    toToken?.networkId ?? recipientValidationAddressInfo.networkId;
  const shouldValidateIncognitoRecipientInput = useMemo(
    () =>
      shouldEnableSwapIncognitoRecipientValidation({
        hasFromToken: Boolean(fromToken),
        hasToToken: Boolean(toToken),
        isAddressInfoReady:
          recipientValidationAddressInfo.isRecipientValidationReady,
        networkId: incognitoRecipientNetworkId,
        providerSupportsRecipient: providerSupportReceiveAddressSettled,
        visible: shouldShowIncognitoRecipientInput,
      }),
    [
      fromToken,
      incognitoRecipientNetworkId,
      shouldShowIncognitoRecipientInput,
      providerSupportReceiveAddressSettled,
      recipientValidationAddressInfo.isRecipientValidationReady,
      toToken,
    ],
  );

  const clearRecipientAddressOnHide = useMemo(
    () => swapIncognitoMode && !shouldShowRecipient,
    [shouldShowRecipient, swapIncognitoMode],
  );

  const incognitoRecipientInput = useSwapIncognitoRecipientInput({
    isActive: isFocused,
    visible: shouldShowIncognitoRecipientInput,
    validationEnabled: shouldValidateIncognitoRecipientInput,
    clearRecipientAddressOnHide,
    networkId: incognitoRecipientNetworkId,
    validationScopeKey: recipientValidationAddressInfo.validationScopeKey,
    accountId: getSwapRecipientValidationAccountId({
      accountId: recipientValidationAddressInfo.accountInfo?.account?.id,
      accountAddress:
        recipientValidationAddressInfo.accountInfo?.account?.addressDetail
          ?.address,
      recipientAddress: recipientValidationAddressInfo.address,
    }),
    accountInfo:
      recipientValidationAddressInfo.accountInfo ??
      recipientValidationAddressInfo.activeAccount,
    address: swapToAnotherAccountAddress.address,
    swapToAnotherAccountSwitchOn,
  });
  const {
    errorTranslationId: incognitoRecipientErrorTranslationId,
    inputText: incognitoRecipientInputText,
    loading: incognitoRecipientLoading,
    onInputChange: handleIncognitoRecipientInputChange,
    queryResult: incognitoRecipientQueryResult,
  } = incognitoRecipientInput;

  const handleAddRecipientAddressToAddressBook = useCallback(() => {
    const recipientAddress = incognitoRecipientInputText.trim();
    const recipientNetworkId =
      toToken?.networkId ?? swapToAddressInfo.networkId;

    if (!recipientAddress || !recipientNetworkId) {
      return;
    }

    navigation.pushModal(EModalRoutes.AddressBookModal, {
      screen: EModalAddressBookRoutes.EditItemModal,
      params: {
        address: recipientAddress,
        networkId: recipientNetworkId,
        isAllowListed: true,
        onSaveSuccess: () => {
          handleIncognitoRecipientInputChange(incognitoRecipientInputText);
        },
      },
    });
  }, [
    handleIncognitoRecipientInputChange,
    incognitoRecipientInputText,
    navigation,
    swapToAddressInfo.networkId,
    toToken?.networkId,
  ]);

  // Topping up and creating a missing address are not trades: neither waits
  // for a quote, the privacy region check or the recipient input.
  const isNonTradeAction = Boolean(
    swapActionState.shouldDepositToTrade || swapActionState.createAddressAction,
  );
  const shouldBlockIncognitoRecipientAction =
    shouldBlockSwapActionForIncognitoRecipientInput({
      inputText: incognitoRecipientInput.inputText,
      isDepositAction: isNonTradeAction,
      isConnectWalletAction: noConnectWallet,
      loading: incognitoRecipientInput.loading,
      queryResult: incognitoRecipientInput.queryResult,
      validationEnabled: incognitoRecipientInput.enabled,
      visible: shouldShowIncognitoRecipientInput,
    });

  const refreshFromTokenBalance = useCallback(() => {
    void loadSwapSelectTokenDetail(
      ESwapDirectionType.FROM,
      swapFromAddressInfo,
      true,
    );
  }, [loadSwapSelectTokenDetail, swapFromAddressInfo]);
  // Withhold accountInfo while the cross-network account lookup is pending or
  // has no target result, so a tap resolves the right account from
  // activeAccount instead of opening Receive for the wrong network.
  const getStockTopUp = useSwapStockTopUpRequest();
  useSwapStockTopUpSourcePrewarm({
    enabled:
      Boolean(swapActionState.shouldDepositToTrade) &&
      swapTypeSwitch === ESwapTabSwitchType.STOCK &&
      toToken?.isStock === true &&
      fromToken?.isStock !== true,
    payToken: fromToken,
  });
  const onDepositToTrade = useSwapDepositEntryPress({
    getStockTopUp,
    token: fromToken,
    accountInfo: swapFromAddressInfo.isAddressInfoReady
      ? swapFromAddressInfo.accountInfo
      : undefined,
    activeAccount: swapFromAddressInfo.activeAccount,
    preserveAccountForNetwork:
      swapFromAddressInfo.isImportedSourceAccountUnresolved !== undefined,
    onClose: refreshFromTokenBalance,
  });
  const onCreateAddress = useSwapCreateAddressPress(
    swapActionState.createAddressAction,
  );
  const isCreatingAddress = Boolean(swapActionState.isCreatingAddress);

  const shouldRetryTokenDetails = multiplierStatus === 'failed';
  const isWaitingForMultiplier =
    multiplierStatus === 'checking' ||
    (multiplierStatus === 'ready' && Boolean(deferredQuote));
  // Switching tokens verifies their multipliers even before the user enters an amount.
  const shouldShowMultiplierLoading =
    isWaitingForMultiplier &&
    isSwapQuoteInputAmountValid({
      quoteKind: fromTokenAmount.isInput
        ? ESwapQuoteKind.SELL
        : ESwapQuoteKind.BUY,
      fromTokenAmount,
      toTokenAmount,
      hasTokenPair: Boolean(fromToken && toToken),
    });
  const isPrivacyTradeBlocked = isPrivacyRegionBlocked && !isNonTradeAction;
  const isTradeActionLoading =
    (privacyRegion.isChecking && !isNonTradeAction) ||
    (!isPrivacyTradeBlocked &&
      (shouldShowMultiplierLoading ||
        (multiplierStatus === 'ready' &&
          !swapActionState.isRefreshQuote &&
          !isNonTradeAction &&
          // A balance shortfall is final whatever the quote says; waiting
          // for the quote event would only delay the label.
          !swapActionState.isBalanceInsufficient &&
          (swapActionState.isQuoteActionLoading ||
            Boolean(forceQuoteActionLoading)))));
  const isTradeActionDisabled =
    Boolean(disabled) ||
    isPrivacyTradeBlocked ||
    (!shouldRetryTokenDetails &&
      (swapActionState.disabled || swapActionState.isLoading)) ||
    isWaitingForMultiplier ||
    isTradeActionLoading ||
    (isXmrDestination && swapActionState.shouldEnterRecipient) ||
    shouldBlockIncognitoRecipientAction;
  const actionGate = resolveSwapActionGate({
    // The token-detail retry keeps the button: its label and press win.
    hasCreateAddressAction:
      Boolean(swapActionState.createAddressAction) && !shouldRetryTokenDetails,
    isCreatingAddress,
    isTradeActionDisabled,
    isTradeActionLoading,
  });
  const shouldShowQuoteActionLoading = !noConnectWallet && actionGate.loading;
  const isSwapSourcePending =
    swapFromAddressInfo.isImportedSourceAccountUnresolved;
  const isActionDisabled =
    isSwapSourcePending ||
    (noConnectWallet
      ? shouldRedirectOnboardingToTravelMode()
      : actionGate.disabled);

  const onActionHandlerBefore = useCallback(async () => {
    if (isSwapSourcePending) return;
    if (noConnectWallet) {
      if (platformEnv.isWebDappMode) {
        navigation.pushModal(EModalRoutes.OnboardingModal, {
          screen: EOnboardingPages.ConnectWalletOptions,
        });
      } else {
        resetToRoute(ERootRoutes.Onboarding, {
          screen: EOnboardingV2Routes.OnboardingV2,
          params: {
            screen: EOnboardingPagesV2.GetStarted,
          },
        });
      }
      return;
    }
    if (isPrivacyTradeBlocked) {
      return;
    }
    if (shouldRetryTokenDetails) {
      requestSelectedTokenBalanceRefresh();
      return;
    }
    if (swapActionState.createAddressAction) {
      void onCreateAddress();
      return;
    }
    if (isWaitingForMultiplier) {
      return;
    }
    if (swapActionState.shouldDepositToTrade) {
      onDepositToTrade();
      return;
    }
    if (shouldBlockIncognitoRecipientAction) {
      return;
    }
    if (swapActionState.isRefreshQuote) {
      requestSelectedTokenBalanceRefresh();
      if (onRefreshQuote) {
        onRefreshQuote();
        return;
      }
      void quoteAction(
        swapSlippageRef.current,
        swapFromAddressInfo?.address,
        swapFromAddressInfo?.accountInfo?.account?.id,
        undefined,
        undefined,
        quoteActionLock.kind ?? currentQuoteRes?.kind ?? ESwapQuoteKind.SELL,
        true,
        swapToAddressInfo?.address,
        swapIncognitoMode,
      );
      return;
    }
    if (swapActionState.shouldEnterRecipient) {
      onOpenRecipientAddress();
      return;
    }
    onPreSwap();
  }, [
    currentQuoteRes?.kind,
    isPrivacyTradeBlocked,
    isSwapSourcePending,
    isWaitingForMultiplier,
    onCreateAddress,
    onDepositToTrade,
    navigation,
    onOpenRecipientAddress,
    onPreSwap,
    onRefreshQuote,
    quoteAction,
    quoteActionLock.kind,
    requestSelectedTokenBalanceRefresh,
    shouldBlockIncognitoRecipientAction,
    swapActionState.isRefreshQuote,
    shouldRetryTokenDetails,
    swapActionState.createAddressAction,
    swapActionState.shouldDepositToTrade,
    noConnectWallet,
    swapActionState.shouldEnterRecipient,
    swapIncognitoMode,
    swapFromAddressInfo?.accountInfo?.account?.id,
    swapFromAddressInfo?.address,
    swapToAddressInfo?.address,
  ]);

  const incognitoRecipientInputComponent = useMemo(
    () => (
      <SwapIncognitoRecipientInput
        visible={shouldShowIncognitoRecipientInput}
        errorTranslationId={incognitoRecipientErrorTranslationId}
        inputText={incognitoRecipientInputText}
        loading={incognitoRecipientLoading}
        onAddRecipientAddressToAddressBook={
          handleAddRecipientAddressToAddressBook
        }
        onOpenRecipientAddress={onOpenRecipientAddress}
        onInputChange={handleIncognitoRecipientInputChange}
        queryResult={incognitoRecipientQueryResult}
      />
    ),
    [
      handleIncognitoRecipientInputChange,
      handleAddRecipientAddressToAddressBook,
      incognitoRecipientErrorTranslationId,
      incognitoRecipientInputText,
      incognitoRecipientLoading,
      incognitoRecipientQueryResult,
      onOpenRecipientAddress,
      shouldShowIncognitoRecipientInput,
    ],
  );

  const showRecipientInMetaRow = useMemo(
    () =>
      !md &&
      swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
      swapTypeSwitch !== ESwapTabSwitchType.STOCK,
    [md, swapTypeSwitch],
  );

  const shouldShowRecipientInMetaRow = useMemo(
    () => showRecipientInMetaRow && shouldShowRecipient,
    [showRecipientInMetaRow, shouldShowRecipient],
  );

  const shouldShowRecipientInActionRow = useMemo(
    () => shouldShowRecipient && !showRecipientInMetaRow,
    [shouldShowRecipient, showRecipientInMetaRow],
  );

  const applyIncognitoModeChange = useCallback(
    (value: boolean) => {
      const nextSettings = buildSwapIncognitoSettingsUpdate(
        {
          swapEnableRecipientAddress,
          swapIncognitoMode,
          swapToAnotherAccountSwitchOn,
        },
        value,
      );

      setSettings((settings) => {
        if (settings.swapIncognitoMode === value) return settings;
        const update = buildSwapIncognitoSettingsUpdate(settings, value);
        return {
          ...update,
          swapToAnotherAccountSwitchOn: settings.swapToAnotherAccountSwitchOn,
        };
      });
      setRecipientEnabled(nextSettings.swapToAnotherAccountSwitchOn);

      cleanQuoteInterval();
      closeQuoteEvent(quoteActionLock.quoteRequestId);
      setSwapManualSelectQuoteProvider(undefined);
      setSwapQuoteEventTotalCount({ count: 0 });
      setSwapQuoteList([]);

      if (
        swapToAnotherAccountSwitchOn &&
        !nextSettings.swapToAnotherAccountSwitchOn
      ) {
        return;
      }

      void quoteAction(
        swapSlippageRef.current,
        swapFromAddressInfo?.address,
        swapFromAddressInfo?.accountInfo?.account?.id,
        undefined,
        undefined,
        currentQuoteRes?.kind ?? ESwapQuoteKind.SELL,
        true,
        swapToAddressInfo?.address,
        value,
      );
    },
    [
      cleanQuoteInterval,
      closeQuoteEvent,
      currentQuoteRes?.kind,
      quoteAction,
      quoteActionLock.quoteRequestId,
      setSettings,
      setRecipientEnabled,
      setSwapManualSelectQuoteProvider,
      setSwapQuoteEventTotalCount,
      setSwapQuoteList,
      swapEnableRecipientAddress,
      swapFromAddressInfo?.accountInfo?.account?.id,
      swapFromAddressInfo?.address,
      swapIncognitoMode,
      swapToAnotherAccountSwitchOn,
      swapToAddressInfo.address,
    ],
  );

  const shouldRefreshAfterRegionCheck = useRef(false);
  useLayoutEffect(() => {
    if (!isPrivacyModeActive) {
      shouldRefreshAfterRegionCheck.current = false;
    } else if (
      privacyRegionStatus === 'restricted' ||
      privacyRegionStatus === 'failed'
    ) {
      shouldRefreshAfterRegionCheck.current = true;
    } else if (
      !isPrivacyRegionBlocked &&
      shouldRefreshAfterRegionCheck.current
    ) {
      shouldRefreshAfterRegionCheck.current = false;
      applyIncognitoModeChange(true);
    }
  }, [
    applyIncognitoModeChange,
    isPrivacyModeActive,
    isPrivacyRegionBlocked,
    privacyRegionStatus,
  ]);

  const onIncognitoModeChange = useCallback(
    (value: boolean) => {
      applyIncognitoModeChange(value);
    },
    [applyIncognitoModeChange],
  );

  const incognitoComponent = useMemo(
    () =>
      swapTypeSwitch === ESwapTabSwitchType.LIMIT ||
      swapTypeSwitch === ESwapTabSwitchType.STOCK ? null : (
        <XStack alignItems="center" gap="$2">
          <XStack alignItems="center" gap="$1.5">
            <Icon
              name="AnonymousHiddenOutline"
              size="$5"
              color="$iconSubdued"
            />
            {!platformEnv.isNative && gtMd ? (
              <Tooltip
                placement="top"
                hovering
                renderTrigger={
                  <DashText
                    size="$bodyMd"
                    color="$textSubdued"
                    dashThickness={0.5}
                    cursor="help"
                  >
                    {incognitoTitle}
                  </DashText>
                }
                renderContent={incognitoTooltipContent}
              />
            ) : (
              <Popover
                title={incognitoTitle}
                renderTrigger={
                  <DashText
                    size="$bodyMd"
                    color="$textSubdued"
                    dashThickness={0.5}
                    cursor="help"
                  >
                    {incognitoTitle}
                  </DashText>
                }
                renderContent={incognitoPopoverContent}
              />
            )}
          </XStack>
          <Stack ml={platformEnv.isNative ? '$-2' : undefined}>
            <Switch
              testID={SwapTestIDs.incognitoModeSwitch}
              size={ESwitchSize.extraSmall}
              value={swapIncognitoMode}
              onChange={onIncognitoModeChange}
            />
          </Stack>
        </XStack>
      ),
    [
      gtMd,
      incognitoPopoverContent,
      incognitoTooltipContent,
      incognitoTitle,
      onIncognitoModeChange,
      swapIncognitoMode,
      swapTypeSwitch,
    ],
  );

  const recipientAccountLabel = useMemo(() => {
    if (!swapRecipientAddressInfo?.showAddress) {
      return '';
    }

    if (swapRecipientAddressInfo?.isExtAccount) {
      return intl.formatMessage({
        id: ETranslations.swap_page_recipient_external_account,
      });
    }

    const rawRecipientAccountLabel = [
      swapRecipientAddressInfo?.accountInfo?.walletName,
      swapRecipientAddressInfo?.accountInfo?.accountName,
    ]
      .filter((item): item is string => Boolean(item))
      .join('-');

    if (!rawRecipientAccountLabel) {
      return '';
    }

    return rawRecipientAccountLabel;
  }, [
    intl,
    swapRecipientAddressInfo?.accountInfo?.accountName,
    swapRecipientAddressInfo?.accountInfo?.walletName,
    swapRecipientAddressInfo?.isExtAccount,
    swapRecipientAddressInfo?.showAddress,
  ]);

  const recipientSendToLabel = intl.formatMessage({
    id: ETranslations.swap_page_recipient_send_to,
  });

  const recipientAddLabel = intl.formatMessage({
    id: ETranslations.swap_page_recipient_add,
  });

  const recipientAddressDisplayLabel =
    swapRecipientAddressInfo?.showAddress ?? recipientAddLabel;

  const recipientAccountDisplayLabel =
    swapRecipientAddressInfo?.showAddress && recipientAccountLabel
      ? `(${recipientAccountLabel})`
      : null;

  const recipientAccountComponent = useMemo(
    () =>
      recipientAccountDisplayLabel ? (
        <XStack flexShrink={1} minWidth={0}>
          <SizableText
            testID="swap-recipient-account"
            flexShrink={1}
            minWidth={0}
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {`(${recipientAccountLabel}`}
          </SizableText>
          <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
            )
          </SizableText>
        </XStack>
      ) : null,
    [recipientAccountDisplayLabel, recipientAccountLabel],
  );

  const recipientComponent = useMemo(() => {
    const recipientRow = (
      <XStack
        testID="swap-recipient-action-row"
        gap="$1.5"
        minWidth={0}
        {...(isDesktopModalPage ? { flex: 1 } : { pb: '$4' })}
      >
        <Stack>
          <Icon name="AddedPeopleOutline" size="$5" color="$iconSubdued" />
        </Stack>
        <XStack flex={1} gap="$1.5" minWidth={0}>
          <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
            {recipientSendToLabel}
          </SizableText>
          <SizableText
            flexShrink={0}
            size="$bodyMd"
            cursor="pointer"
            textDecorationLine="underline"
            onPress={onOpenRecipientAddress}
          >
            {recipientAddressDisplayLabel}
          </SizableText>
          {recipientAccountComponent}
        </XStack>
      </XStack>
    );
    if (isDesktopModalPage) {
      return shouldShowRecipientInActionRow ? recipientRow : null;
    }
    // OK-58977: provider support for a custom recipient varies per token, so
    // this row mounts/unmounts on token switches; reveal it smoothly. Its
    // spacing (pb) sits inside the measured content, so no gap offset needed.
    return (
      <SwapSmoothReveal
        visible={shouldShowRecipientInActionRow}
        snapshotKey={
          swapTypeSwitch === ESwapTabSwitchType.STOCK
            ? 'stock-recipient'
            : undefined
        }
        snapshotPending={
          swapEnableRecipientAddress && !stockRecipientSnapshotScope
        }
        snapshotScope={stockRecipientSnapshotScope}
      >
        {recipientRow}
      </SwapSmoothReveal>
    );
  }, [
    recipientAccountComponent,
    recipientAddressDisplayLabel,
    recipientSendToLabel,
    onOpenRecipientAddress,
    isDesktopModalPage,
    shouldShowRecipientInActionRow,
    swapTypeSwitch,
    swapEnableRecipientAddress,
    stockRecipientSnapshotScope,
  ]);

  const recipientFooterComponent = useMemo(() => {
    if (!isDesktopModalPage || !shouldShowRecipient) {
      return null;
    }

    return (
      <XStack
        gap="$1.5"
        flex={1}
        flexShrink={1}
        minWidth={0}
        alignItems="center"
        overflow="hidden"
      >
        <Stack flexShrink={0}>
          <Icon name="AddedPeopleOutline" size="$5" color="$iconSubdued" />
        </Stack>
        <XStack
          flex={1}
          minWidth={0}
          gap="$1.5"
          alignItems="center"
          overflow="hidden"
        >
          <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
            {recipientSendToLabel}
          </SizableText>
          <SizableText
            flexShrink={1}
            minWidth={0}
            size="$bodyMd"
            cursor="pointer"
            textDecorationLine="underline"
            onPress={onOpenRecipientAddress}
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            {recipientAddressDisplayLabel}
          </SizableText>
          {recipientAccountDisplayLabel ? (
            <SizableText
              flexShrink={1}
              minWidth={0}
              size="$bodyMd"
              color="$textSubdued"
              numberOfLines={1}
              ellipsizeMode="middle"
            >
              {recipientAccountDisplayLabel}
            </SizableText>
          ) : null}
        </XStack>
      </XStack>
    );
  }, [
    isDesktopModalPage,
    onOpenRecipientAddress,
    recipientAccountDisplayLabel,
    recipientAddressDisplayLabel,
    recipientSendToLabel,
    shouldShowRecipient,
  ]);

  const recipientMetaRowComponent = useMemo(() => {
    if (!shouldShowRecipientInMetaRow) {
      return null;
    }

    return (
      <XStack testID="swap-recipient-meta-row" flex={1} minWidth={0}>
        <XStack
          flex={1}
          minWidth={0}
          gap="$1.5"
          alignItems="center"
          justifyContent="flex-start"
          maxWidth="100%"
        >
          <Stack>
            <Icon name="AddedPeopleOutline" size="$5" color="$iconSubdued" />
          </Stack>
          <XStack
            flex={1}
            alignItems="center"
            justifyContent="flex-start"
            gap="$1.5"
            minWidth={0}
          >
            <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
              {recipientSendToLabel}
            </SizableText>
            <SizableText
              flexShrink={0}
              size="$bodyMd"
              cursor="pointer"
              textDecorationLine="underline"
              onPress={onOpenRecipientAddress}
            >
              {recipientAddressDisplayLabel}
            </SizableText>
            {recipientAccountComponent}
          </XStack>
        </XStack>
      </XStack>
    );
  }, [
    onOpenRecipientAddress,
    recipientAccountComponent,
    recipientAddressDisplayLabel,
    recipientSendToLabel,
    shouldShowRecipientInMetaRow,
  ]);

  const costSavingsComponent = useMemo(() => {
    const hasCostSavings =
      currentQuoteRes?.fee?.costSavings &&
      new BigNumber(currentQuoteRes?.fee?.costSavings || 0).gt(0);

    if (hasCostSavings) {
      const isLoadingQuote = quoteEventFetching || quoteLoading;
      const shouldShow = hasEverShownCostSavingsRef.current || !isLoadingQuote;

      if (shouldShow) {
        if (!hasEverShownCostSavingsRef.current) {
          hasEverShownCostSavingsRef.current = true;
        }

        const formattedFee = numberFormat(
          currentQuoteRes.fee?.costSavings ?? '0',
          {
            formatter: 'value',
            formatterOptions: {
              currency: settingsPersistAtom.currencyInfo.symbol,
            },
          },
        );

        return (
          <Badge
            badgeSize="sm"
            badgeType="success"
            alignSelf="center"
            gap="$1.5"
          >
            <Icon name="PartyCelebrateSolid" size="$3" color="$iconSuccess" />
            <SizableText size="$bodySmMedium" color="$textSuccess">
              {intl.formatMessage(
                { id: ETranslations.swap_fee_save },
                { fee: formattedFee },
              )}
            </SizableText>
          </Badge>
        );
      }
    } else {
      hasEverShownCostSavingsRef.current = false;
    }
    return null;
  }, [
    currentQuoteRes?.fee?.costSavings,
    settingsPersistAtom.currencyInfo.symbol,
    quoteEventFetching,
    quoteLoading,
    intl,
  ]);

  // OK-58846: reveal the fee-save badge smoothly instead of letting it shove
  // the surrounding layout; height is measured so localized or wrapped badge
  // content can never be clipped. parentGap offsets the hosting Stack gap
  // ("$2" = 8), which sits below the badge when it renders above the button.
  const costSavingsAboveButtonComponent = useMemo(
    () => (
      <SwapSmoothReveal
        visible={!!costSavingsComponent}
        parentGap={8}
        gapSide="bottom"
      >
        {costSavingsComponent}
      </SwapSmoothReveal>
    ),
    [costSavingsComponent],
  );

  const costSavingsBelowButtonComponent = useMemo(
    () => (
      <SwapSmoothReveal visible={!!costSavingsComponent} parentGap={8}>
        {costSavingsComponent}
      </SwapSmoothReveal>
    ),
    [costSavingsComponent],
  );

  useEffect(() => {
    if (!costSavingsComponent) {
      setDesktopActionWidth(undefined);
    }
  }, [costSavingsComponent]);

  const onDesktopActionTagLayout = useCallback(
    (event: { nativeEvent: { layout: { width: number } } }) => {
      const nextWidth = event?.nativeEvent?.layout?.width;

      if (typeof nextWidth !== 'number' || Number.isNaN(nextWidth)) {
        return;
      }

      setDesktopActionWidth((prevWidth) =>
        prevWidth === nextWidth ? prevWidth : nextWidth,
      );
    },
    [],
  );

  let actionLabel = swapActionState.label;
  if (noConnectWallet) {
    actionLabel = intl.formatMessage({
      id: ETranslations.global_connect_wallet,
    });
  } else if (shouldRetryTokenDetails) {
    actionLabel = intl.formatMessage({
      id: ETranslations.swap_page_button_refresh_quotes,
    });
  }
  // The button shows either the quote dots or a label; each change rises in.
  const actionContentKey = shouldShowQuoteActionLoading ? null : actionLabel;
  const actionButtonRef = useActionContentMotion(
    actionContentKey,
    !!isActionDisabled,
  );
  const desktopActionButtonRef = useActionContentMotion(
    actionContentKey,
    !!isActionDisabled,
  );
  // The pay amount's keypad keeps clear of the button: it learns where the
  // button ends on screen, and holds a copy of it where it can't (the page's
  // own is hidden meanwhile)
  const amountKeypadStore = useSwapAmountKeypadStore();
  const keypadSlotActive = useSwapAmountKeypadSelector(
    amountKeypadStore,
    (state) => state.slotActive,
  );
  const actionButtonElement = useRef<IElement | null>(null);
  const setActionButtonElement = useCallback(
    (node: IElement | null) => {
      actionButtonRef(node as HTMLElement | null);
      actionButtonElement.current = node;
    },
    [actionButtonRef],
  );
  const measureActionForKeypad = useCallback(() => {
    if (!amountKeypadStore) return;
    actionButtonElement.current?.measureInWindow((_x, y, _width, height) => {
      amountKeypadStore.setState({ actionBottom: Math.round(y + height) });
    });
  }, [amountKeypadStore]);
  useEffect(
    () => amountKeypadStore?.registerActionMeasurer(measureActionForKeypad),
    [amountKeypadStore, measureActionForKeypad],
  );

  const actionButtonChildren = useMemo(
    () =>
      shouldShowQuoteActionLoading ? (
        <LottieView
          // The dots sit on the disabled fill, so each theme takes the file
          // drawn for the other theme's primary button: black dots in light,
          // white in dark.
          source={
            themeVariant === 'light'
              ? require('@onekeyhq/kit/assets/animations/swap_quote_loading_dark.json')
              : require('@onekeyhq/kit/assets/animations/swap_quote_loading_light.json')
          }
          autoPlay
          loop
          style={{
            width: 40,
            height: 24,
          }}
        />
      ) : (
        <SizableText
          flex={platformEnv.isNativeAndroid ? 1 : undefined}
          flexShrink={1}
          minWidth={0}
          maxWidth="100%"
          size="$bodyLgMedium"
          color={
            isActionDisabled ? BUTTON_DISABLED_COLORS.color : '$textInverse'
          }
          textAlign="center"
        >
          {actionLabel}
        </SizableText>
      ),
    [actionLabel, isActionDisabled, shouldShowQuoteActionLoading, themeVariant],
  );

  const xmrFromAmount = isXmrSource ? fromTokenAmount.value : undefined;
  const xmrPrivacyNotice = useMemo(
    () =>
      shouldShowXmrPrivacyNotice && xmrNetworkId && xmrAccountId ? (
        <SwapXmrPrivacyNotice
          accountId={xmrAccountId}
          networkId={xmrNetworkId}
          fromAmount={xmrFromAmount}
          onBalanceVerified={requestSelectedTokenBalanceRefresh}
        />
      ) : null,
    [
      requestSelectedTokenBalanceRefresh,
      shouldShowXmrPrivacyNotice,
      xmrAccountId,
      xmrFromAmount,
      xmrNetworkId,
    ],
  );

  // The copy speaks once an amount is typed, or when the button acts
  // rather than asks for one (Deposit to Trade)
  useEffect(() => {
    if (!amountKeypadStore) return undefined;
    amountKeypadStore.setState({
      slotAction: (
        <Button
          testID={SwapTestIDs.keypadSlotAction}
          onPress={() => {
            amountKeypadStore.lower();
            void onActionHandlerBefore();
          }}
          size="large"
          variant="primary"
          disabled={isActionDisabled}
          {...(isActionDisabled && ACTION_BUTTON_DISABLED_STYLE)}
          borderRadius="$full"
          childrenAsText={false}
        >
          {actionButtonChildren}
        </Button>
      ),
      slotWanted: !isActionDisabled || Number(fromTokenAmount.value) > 0,
    });
    return () =>
      amountKeypadStore.setState({ slotAction: null, slotWanted: false });
  }, [
    actionButtonChildren,
    amountKeypadStore,
    fromTokenAmount.value,
    isActionDisabled,
    onActionHandlerBefore,
  ]);

  const actionRowComponent = useMemo(
    () => (
      <Stack
        flex={1}
        {...(isDesktopModalPage
          ? {
              flexDirection: 'row',
              justifyContent: shouldShowRecipientInActionRow
                ? 'space-between'
                : 'flex-end',
              alignItems: 'center',
            }
          : {})}
      >
        {recipientComponent}
        <Stack gap="$2">
          {/* In desktop modal: show savings above button; otherwise show below */}
          {isDesktopModalPage ? costSavingsAboveButtonComponent : null}
          {xmrPrivacyNotice}
          <Button
            ref={setActionButtonElement}
            testID={SwapTestIDs.swapButton}
            onPress={onActionHandlerBefore}
            size={isDesktopModalPage ? 'medium' : 'large'}
            variant="primary"
            disabled={isActionDisabled}
            {...(isActionDisabled && ACTION_BUTTON_DISABLED_STYLE)}
            borderRadius="$full"
            childrenAsText={false}
            {...(keypadSlotActive && {
              opacity: 0,
              pointerEvents: 'none' as const,
              // Its copy in the keypad slot is the one screen readers get
              accessibilityElementsHidden: true,
              importantForAccessibility: 'no-hide-descendants' as const,
            })}
          >
            <SwapActionContentMotion
              contentKey={actionContentKey}
              fillKey={!!isActionDisabled}
            >
              {actionButtonChildren}
            </SwapActionContentMotion>
          </Button>
          {/* In regular pages and non-desktop modal: show savings below button */}
          {!isDesktopModalPage ? costSavingsBelowButtonComponent : null}
        </Stack>
      </Stack>
    ),
    [
      onActionHandlerBefore,
      actionButtonChildren,
      actionContentKey,
      setActionButtonElement,
      keypadSlotActive,
      isActionDisabled,
      isDesktopModalPage,
      recipientComponent,
      shouldShowRecipientInActionRow,
      costSavingsAboveButtonComponent,
      costSavingsBelowButtonComponent,
      xmrPrivacyNotice,
    ],
  );

  const actionComponent = useMemo(() => {
    let metaRow = incognitoComponent;

    if (showRecipientInMetaRow && incognitoComponent) {
      metaRow = isDesktopModalPage ? (
        <XStack gap="$6" alignItems="center" width="100%">
          {incognitoComponent}
          {recipientMetaRowComponent}
        </XStack>
      ) : (
        <XStack
          gap="$4"
          alignItems="center"
          justifyContent="space-between"
          width="100%"
        >
          {incognitoComponent}
          {recipientMetaRowComponent}
        </XStack>
      );
    }

    return (
      <Stack
        gap="$4"
        onLayout={amountKeypadStore ? measureActionForKeypad : undefined}
        {...(showRecipientInMetaRow
          ? {
              flex: 1,
              width: '100%',
            }
          : {})}
      >
        {metaRow}
        {incognitoRecipientInputComponent}
        {actionRowComponent}
      </Stack>
    );
  }, [
    actionRowComponent,
    incognitoRecipientInputComponent,
    incognitoComponent,
    showRecipientInMetaRow,
    isDesktopModalPage,
    recipientMetaRowComponent,
    amountKeypadStore,
    measureActionForKeypad,
  ]);

  const desktopModalRecipientSection = useMemo(() => {
    if (!incognitoComponent && !incognitoRecipientInputComponent) {
      return null;
    }

    return (
      <Stack gap="$4">
        {incognitoComponent}
        {incognitoRecipientInputComponent}
      </Stack>
    );
  }, [incognitoComponent, incognitoRecipientInputComponent]);

  const desktopFooterComponent = useMemo(
    () => (
      <Page.Footer>
        <Stack p="$5" bg="$bgApp" gap="$2">
          <SwapSmoothReveal
            visible={!!costSavingsComponent}
            parentGap={8}
            gapSide="bottom"
          >
            <XStack width="100%" justifyContent="flex-end">
              <Stack flexShrink={0} alignItems="stretch">
                <Stack alignItems="center" onLayout={onDesktopActionTagLayout}>
                  {costSavingsComponent}
                </Stack>
              </Stack>
            </XStack>
          </SwapSmoothReveal>
          {xmrPrivacyNotice}
          <XStack width="100%" alignItems="center" gap="$4">
            <XStack
              flex={1}
              minWidth={0}
              gap="$6"
              alignItems="center"
              overflow="hidden"
            >
              {recipientFooterComponent}
            </XStack>
            <Stack
              flexShrink={0}
              alignItems="stretch"
              gap="$2"
              minWidth={desktopActionWidth}
            >
              <Button
                ref={desktopActionButtonRef}
                testID={SwapTestIDs.actionPrimaryButton}
                onPress={onActionHandlerBefore}
                size="medium"
                variant="primary"
                disabled={isActionDisabled}
                {...(isActionDisabled && ACTION_BUTTON_DISABLED_STYLE)}
                borderRadius="$full"
                childrenAsText={false}
              >
                <SwapActionContentMotion
                  contentKey={actionContentKey}
                  fillKey={!!isActionDisabled}
                >
                  {actionButtonChildren}
                </SwapActionContentMotion>
              </Button>
            </Stack>
          </XStack>
        </Stack>
        {!platformEnv.isNativeIOS ? (
          <PercentageStageOnKeyboard
            disabled={multiplierStatus !== 'ready'}
            onSelectPercentageStage={onSelectPercentageStage}
          />
        ) : null}
      </Page.Footer>
    ),
    [
      actionButtonChildren,
      actionContentKey,
      costSavingsComponent,
      desktopActionButtonRef,
      desktopActionWidth,
      isActionDisabled,
      multiplierStatus,
      onActionHandlerBefore,
      onDesktopActionTagLayout,
      onSelectPercentageStage,
      recipientFooterComponent,
      xmrPrivacyNotice,
    ],
  );

  const actionComponentCoverFooter = useMemo(
    () => (
      <>
        {actionComponent}
        {!platformEnv.isNativeIOS ? (
          <Page.Footer>
            <PercentageStageOnKeyboard
              disabled={multiplierStatus !== 'ready'}
              onSelectPercentageStage={onSelectPercentageStage}
            />
          </Page.Footer>
        ) : null}
      </>
    ),
    [actionComponent, multiplierStatus, onSelectPercentageStage],
  );

  return (
    <>
      {privacyRegionStatus === 'restricted' ? (
        <PrivacyRegionNotice
          feature="swap"
          isChecking={privacyRegion.isChecking}
          onRedetect={privacyRegion.redetect}
        />
      ) : null}
      {isDesktopModalPage ? (
        <>
          {desktopModalRecipientSection}
          {desktopFooterComponent}
        </>
      ) : (
        actionComponentCoverFooter
      )}
    </>
  );
};

export default memo(SwapActionsState);
