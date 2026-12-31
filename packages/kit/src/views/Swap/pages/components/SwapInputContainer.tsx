import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import {
  type StyleProp,
  StyleSheet,
  TextInput,
  type TextStyle,
} from 'react-native';

import { XStack, YStack, getFontSize } from '@onekeyhq/components';
import { DESKTOP_MODE_UI_PAGE_BORDER_WIDTH } from '@onekeyhq/components/src/utils/sidebar';
import moneroSymbol from '@onekeyhq/kit/assets/monero-symbol.png';
import { AmountInput } from '@onekeyhq/kit/src/components/AmountInput';
import { AmountRejectShake } from '@onekeyhq/kit/src/components/AmountKeypad';
import { SwapFromTokenHighlightContext } from '@onekeyhq/kit/src/components/SwapFromTokenHighlight';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  useRateDifferenceAtom,
  useSwapActions,
  useSwapAlertsAtom,
  useSwapBalanceDisplayCacheAtom,
  useSwapFromTokenAmountAtom,
  useSwapInitialSelectedTokensSyncedAtom,
  useSwapNetworksIncludeAllNetworkAtom,
  useSwapQuoteActionLockAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedFromTokenBalanceAtom,
  useSwapSelectedFromTokenMultiplierStatusAtom,
  useSwapSelectedTokenBalanceMetaAtom,
  useSwapSelectedTokenMultiplierStatusAtom,
  useSwapSelectedTokensColdStartContextAtom,
  useSwapStockFundingSourceLoadingAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { checkWrappedTokenPair } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapAmountKeyboardBar,
  useSwapAmountKeyboardBarID,
} from '../../components/SwapAmountKeyboardBar';
import { SwapRateDifferenceText } from '../../components/SwapRateDifferenceText';
import { getTokenIdentityKey } from '../../hooks/swapStockChannelUtils';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapAmountEditor } from '../../hooks/useSwapAmountEditor';
import {
  getSwapBalanceDisplayEntryFromGlobalSnapshot,
  useSwapColdStartDisplayTokens,
} from '../../hooks/useSwapColdStartDisplayTokens';
import { useSwapPercentageBarFlag } from '../../hooks/useSwapPercentageBarFlag';
import {
  useSwapInputFocus,
  useSwapSystemInput,
} from '../../hooks/useSwapSystemInput';
import { useSwapSelectedTokenInfo } from '../../hooks/useSwapTokens';
import { useSwapXmrBalanceDetails } from '../../hooks/useSwapXmrBalanceDetails';
import { SwapTestIDs } from '../../testIDs';
import {
  getSwapDisplayAmount,
  getSwapDisplayDecimals,
  getSwapRawInputAmount,
} from '../../utils/swapAmountUtils';
import { getSwapBalanceActionProps } from '../../utils/swapBalanceActionUtils';
import {
  resolveSwapBalanceDisplayAccountKey,
  resolveSwapBalanceDisplayCacheEntry,
  resolveSwapInputDisplayBalance,
} from '../../utils/swapBalanceDisplayCacheUtils';
import {
  buildSwapBalanceAccountIdentity,
  isSwapBalanceScaleUnknown,
  resolveVerifiedSwapBalance,
} from '../../utils/swapBalanceOwnerUtils';
import { isSwapBalanceLoadedZero } from '../../utils/swapDepositActionUtils';
import { getSwapTokenDisplayFiatValue } from '../../utils/swapDisplayFiatValue';

import SwapAccountAddressContainer from './SwapAccountAddressContainer';
import { SwapAmountKeypad } from './SwapAmountKeypad';
import {
  SwapKeypadFormContext,
  useSwapAmountKeypadStore,
  useSwapUsesAmountKeypad,
} from './SwapAmountKeypadContext';
import { SwapInitialSelectionTimeoutContext } from './SwapHistoryTradeAgainContext';
import SwapInputActions from './SwapInputActions';

export { PercentageStageOnKeyboard } from '../../components/PercentageStageOnKeyboard';

// Both cards set their amount in one size and line height, so the space
// around it matches; the pay card stands out by its raised surface instead of
// a larger amount.
const SWAP_AMOUNT_INPUT_HEIGHT = 40;

// The amount keeps one size however long it gets: an amount that changes size
// while it is typed is harder to read than one that scrolls. This size shows
// about nine characters beside the token selector on a 375pt phone, which
// covers the amounts the percentage stages fill in.
const SWAP_AMOUNT_FONT_SIZE_TOKEN = '$heading4xl';

// A raised surface: a crisp hairline and a shadow that falls only below. On
// dark surfaces the black shadow fades out and the theme-aware hairline
// remains. Native has no CSS variables, so it draws the hairline itself and
// takes only the drop shadow.
export const SWAP_RAISED_DROP_SHADOW =
  '0 1px 1px -0.5px rgba(0, 0, 0, 0.05), 0 3px 4px -3px rgba(0, 0, 0, 0.07)';
export const SWAP_RAISED_SHADOW = `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--borderSubdued), ${SWAP_RAISED_DROP_SHADOW}`;
// The token pill's edge: the same hairline as the pay card.
const SWAP_TOKEN_PILL_EDGE = platformEnv.isNative
  ? ({
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: '$borderSubdued',
    } as const)
  : ({
      boxShadow: `0 0 0 ${DESKTOP_MODE_UI_PAGE_BORDER_WIDTH}px var(--borderSubdued)`,
    } as const);
const SWAP_RECEIVE_CARD_SURFACE = {
  bg: '$bgSubdued',
  borderWidth: '$0',
} as const;
// In dark mode the pay card's shadow is lost against the surface and $bg sits
// only two steps above the receive card, so a lighter fill does the lifting.
const SWAP_PAY_CARD_DARK_BG = '$gray3';

// The pay card's own controls keep their presses; anywhere else on the card a
// press goes to the amount.
const SWAP_PAY_CARD_CONTROLS =
  'button, a, input, textarea, select, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="slider"], [tabindex]:not([tabindex="-1"])';

// Lets the page transition settle before the input takes the focus.
const SWAP_AMOUNT_AUTO_FOCUS_DELAY_MS = 350;

// The text field that holds the caret right now, if any.
function getFocusedTextInput(): unknown {
  if (platformEnv.isNative) {
    return TextInput.State.currentlyFocusedInput();
  }
  if (typeof document === 'undefined') {
    return null;
  }
  const element = document.activeElement;
  return element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
    ? element
    : null;
}

interface ISwapInputContainerProps {
  direction: ESwapDirectionType;
  token?: ISwapToken;
  onAmountChange?: (value: string) => void;
  amountValue: string;
  onSelectToken: (type: ESwapDirectionType) => void;
  balance: string;
  balanceLoading?: boolean;
  address?: string;
  inputLoading?: boolean;
  selectTokenLoading?: boolean;
  onBalanceMaxPress?: () => void;
  onSelectPercentageStage?: (stage: number) => void;
  // Focuses the amount input each time the page gains focus with no amount
  // entered yet, so the user can type without tapping the input first.
  autoFocusOnPageFocus?: boolean;
}

const SwapInputContainer = ({
  onAmountChange,
  direction,
  token,
  amountValue,
  selectTokenLoading,
  inputLoading,
  onSelectToken,
  onBalanceMaxPress,
  onSelectPercentageStage,
  balance,
  balanceLoading,
  autoFocusOnPageFocus,
}: ISwapInputContainerProps) => {
  useSwapSelectedTokenInfo({
    token,
    type: direction,
  });
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [alerts] = useSwapAlertsAtom();
  const swapAddressInfo = useSwapAddressInfo(direction);
  const {
    address,
    accountInfo,
    activeAccount,
    isAddressInfoReady,
    isImportedSourceAccountUnresolved,
  } = swapAddressInfo;
  const isScopedSource =
    direction === ESwapDirectionType.FROM &&
    isImportedSourceAccountUnresolved !== undefined;
  const [rateDifference] = useRateDifferenceAtom();
  const amountPrice = useMemo(() => {
    return getSwapTokenDisplayFiatValue({
      token,
      amount: amountValue ?? '',
      targetCurrency: settingsPersistAtom.currencyInfo.id,
      currencyMap,
    });
  }, [amountValue, currencyMap, settingsPersistAtom.currencyInfo.id, token]);

  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [fromTokenBalance] = useSwapSelectedFromTokenBalanceAtom();
  const [swapSelectedTokenBalanceMeta] = useSwapSelectedTokenBalanceMetaAtom();
  const [multiplierStatus] = useSwapSelectedTokenMultiplierStatusAtom();
  const [fromMultiplierStatus] = useSwapSelectedFromTokenMultiplierStatusAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [swapQuoteActionLock] = useSwapQuoteActionLockAtom();
  const [initialSelectedTokensSynced] =
    useSwapInitialSelectedTokensSyncedAtom();
  const [selectedTokensColdStartContext] =
    useSwapSelectedTokensColdStartContextAtom();
  const [stockFundingSourceLoading] = useSwapStockFundingSourceLoadingAtom();
  const { fromTokenState, toTokenState } = useSwapColdStartDisplayTokens({
    allowInitialSelectionTimeout: useContext(
      SwapInitialSelectionTimeoutContext,
    ),
    fromToken,
    initialSelectedTokensSynced,
    swapType: swapTypeSwitch,
    toToken,
  });
  const tokenSelectionState =
    direction === ESwapDirectionType.FROM ? fromTokenState : toTokenState;
  const tokenSelectorDisplayToken =
    tokenSelectionState.status === 'ready'
      ? tokenSelectionState.token
      : undefined;
  const highlightFrom = useContext(SwapFromTokenHighlightContext);
  const selectedTokenImageRecyclingKey = platformEnv.isDesktop
    ? getTokenIdentityKey(tokenSelectorDisplayToken) || undefined
    : undefined;
  const isNativeXmr =
    isXmrSwapNetwork(tokenSelectorDisplayToken?.networkId) &&
    tokenSelectorDisplayToken?.isNative === true &&
    tokenSelectorDisplayToken.contractAddress === '';
  const balanceDisplayToken = token?.symbol ? token : tokenSelectorDisplayToken;
  const isXmrBalance = isXmrSwapNetwork(balanceDisplayToken?.networkId);
  const [balanceDisplayCache] = useSwapBalanceDisplayCacheAtom();
  const currentBalanceDisplayAccountKey =
    buildSwapSelectedTokensColdStartAccountKey(activeAccount ?? accountInfo);
  const balanceDisplayAccountKey = resolveSwapBalanceDisplayAccountKey({
    currentAccountKey: currentBalanceDisplayAccountKey,
    cachedAccountKey: selectedTokensColdStartContext?.accountKey,
    cachedNetworkId: selectedTokensColdStartContext?.networkId,
    tokenNetworkId: balanceDisplayToken?.networkId,
  });
  const coldStartBalanceDisplayEntry = useMemo(
    () =>
      getSwapBalanceDisplayEntryFromGlobalSnapshot({
        accountAddress: address,
        currentAccountKey: currentBalanceDisplayAccountKey,
        token: balanceDisplayToken,
      }),
    [address, balanceDisplayToken, currentBalanceDisplayAccountKey],
  );
  const [swapSupportAllNetwork] = useSwapNetworksIncludeAllNetworkAtom();
  // The network badge on the token icon is the only place the card names the
  // network, so it falls back through every source that may know the logo.
  // A badge says nothing to a screen reader, so the name is resolved with it
  // and read out by the selector.
  const {
    logoURI: tokenSelectorNetworkLogoURI,
    name: tokenSelectorNetworkName,
  } = useMemo(() => {
    const networkId = tokenSelectorDisplayToken?.networkId;
    if (!networkId) {
      return {};
    }
    const swapNetwork = swapSupportAllNetwork.find(
      (net) => net.networkId === networkId,
    );
    const localNetwork = networkUtils.getLocalNetworkInfo(networkId);
    return {
      logoURI:
        swapNetwork?.logoURI ??
        tokenSelectorDisplayToken?.networkLogoURI ??
        localNetwork?.logoURI,
      name: swapNetwork?.name ?? localNetwork?.name,
    };
  }, [
    swapSupportAllNetwork,
    tokenSelectorDisplayToken?.networkId,
    tokenSelectorDisplayToken?.networkLogoURI,
  ]);
  // A funding entry picks its pay token after opening; until it does, both
  // the selector and the amount stay skeletons rather than "Select token".
  const isSourceLookupPending =
    direction === ESwapDirectionType.FROM &&
    stockFundingSourceLoading &&
    !tokenSelectorDisplayToken?.symbol;
  const showTokenSelectorSkeleton =
    isSourceLookupPending ||
    (!tokenSelectorDisplayToken?.symbol &&
      (tokenSelectionState.status === 'loading' ||
        (selectTokenLoading && swapTypeSwitch !== ESwapTabSwitchType.SWAP)));
  const handleSelectToken = useCallback(() => {
    onSelectToken(direction);
  }, [direction, onSelectToken]);
  const tokenSelectorTriggerProps = useMemo(
    () => ({
      testID:
        direction === ESwapDirectionType.FROM
          ? SwapTestIDs.fromTokenSelector
          : SwapTestIDs.toTokenSelector,
      // Matches the 40pt amount row so the row stays compact.
      py: '$1.5' as const,
      // A pill that reads as its own control at rest, since a press anywhere
      // else on the pay card types into the amount. Its right edge sits on
      // the card's 14pt inset, and 6pt around the 28pt token keeps the icon
      // concentric with the rounded end.
      bg: '$bg' as const,
      borderRadius: '$full' as const,
      mr: '$3.5' as const,
      pl: '$1.5' as const,
      pr: '$2.5' as const,
      ...SWAP_TOKEN_PILL_EDGE,
      loading: showTokenSelectorSkeleton,
      selectedTokenImageUri: tokenSelectorDisplayToken?.logoURI,
      selectedTokenFallbackImageSource: isNativeXmr ? moneroSymbol : undefined,
      selectedTokenImageRecyclingKey,
      selectedNetworkImageUri: tokenSelectorNetworkLogoURI,
      selectedTokenSymbol: tokenSelectorDisplayToken?.symbol,
      // The same symbol can sit on two networks, and only the label can
      // tell a screen reader which one this is.
      ...(tokenSelectorDisplayToken?.symbol && tokenSelectorNetworkName
        ? {
            'aria-label': `${tokenSelectorDisplayToken.symbol}, ${tokenSelectorNetworkName}`,
          }
        : {}),
      onPress: handleSelectToken,
    }),
    [
      direction,
      handleSelectToken,
      isNativeXmr,
      selectedTokenImageRecyclingKey,
      showTokenSelectorSkeleton,
      tokenSelectorDisplayToken?.logoURI,
      tokenSelectorDisplayToken?.symbol,
      tokenSelectorNetworkLogoURI,
      tokenSelectorNetworkName,
    ],
  );
  const verifiedFromBalance =
    direction === ESwapDirectionType.FROM
      ? resolveVerifiedSwapBalance({
          balance: fromTokenBalance,
          balanceMeta: swapSelectedTokenBalanceMeta.from,
          token: fromToken,
          accountAddress: address,
          accountIdentity: buildSwapBalanceAccountIdentity(activeAccount),
          isAddressInfoReady,
          isSourceAccountUnresolved: isImportedSourceAccountUnresolved,
        })
      : undefined;
  const isScopedSourceBalanceUnavailable =
    isScopedSource && !verifiedFromBalance;
  const canRefreshScopedSourceBalance =
    isScopedSourceBalanceUnavailable && isAddressInfoReady && !!address;
  // The From row, whose number Max and percentage stages read, shows a number
  // only once the From token's multiplier is known; see
  // isSwapBalanceScaleUnknown. Until then it is a skeleton, or "--" with a
  // refresh once the lookup has failed and nothing is in flight.
  const isBalanceScaleUnknown =
    direction === ESwapDirectionType.FROM &&
    isSwapBalanceScaleUnknown(balanceDisplayToken, swapTypeSwitch);
  const isBalanceScaleUnavailable =
    isBalanceScaleUnknown && fromMultiplierStatus === 'failed' && !!address;
  const isPercentageInputBlocked =
    (isXmrBalance
      ? multiplierStatus !== 'ready'
      : fromMultiplierStatus !== 'ready' || isBalanceScaleUnknown) ||
    isScopedSourceBalanceUnavailable;
  const displayBalance = useMemo(() => {
    if (isBalanceScaleUnknown) return undefined;
    if (isScopedSource) {
      return verifiedFromBalance
        ? getSwapDisplayAmount(
            verifiedFromBalance,
            balanceDisplayToken?.balanceMultiplier,
          )
        : undefined;
    }
    if (isXmrBalance) {
      return resolveVerifiedSwapBalance({
        balance,
        token: balanceDisplayToken,
        balanceMeta:
          direction === ESwapDirectionType.FROM
            ? swapSelectedTokenBalanceMeta.from
            : swapSelectedTokenBalanceMeta.to,
        accountAddress: address,
        accountIdentity: buildSwapBalanceAccountIdentity(activeAccount),
        isAddressInfoReady: swapAddressInfo.isAddressInfoReady,
      });
    }
    const cachedBalance =
      resolveSwapBalanceDisplayCacheEntry({
        accountAddress: address,
        accountKey: balanceDisplayAccountKey,
        cache: balanceDisplayCache,
        token: balanceDisplayToken,
      })?.balance ?? coldStartBalanceDisplayEntry?.balance;
    const rawBalance = resolveSwapInputDisplayBalance({
      accountAddress: address,
      cachedBalance,
      selectedBalance: balance,
      tokenAccountAddress: token?.accountAddress,
      tokenBalance: token?.balanceParsed,
      tokenNetworkId: token?.networkId,
    });
    return rawBalance
      ? (getSwapDisplayAmount(
          rawBalance,
          balanceDisplayToken?.balanceMultiplier,
        ) ?? '')
      : rawBalance;
  }, [
    activeAccount,
    address,
    balance,
    balanceDisplayAccountKey,
    balanceDisplayCache,
    balanceDisplayToken,
    coldStartBalanceDisplayEntry?.balance,
    direction,
    isBalanceScaleUnknown,
    isScopedSource,
    isXmrBalance,
    swapAddressInfo.isAddressInfoReady,
    swapSelectedTokenBalanceMeta,
    token,
    verifiedFromBalance,
  ]);
  const showBalanceSkeleton = useMemo(
    () =>
      Boolean(
        balanceDisplayToken &&
        address &&
        !displayBalance &&
        !isBalanceScaleUnavailable &&
        (balanceLoading ||
          isBalanceScaleUnknown ||
          (!isScopedSource && !isXmrBalance && !balance)),
      ),
    [
      address,
      balance,
      balanceDisplayToken,
      balanceLoading,
      displayBalance,
      isBalanceScaleUnavailable,
      isBalanceScaleUnknown,
      isScopedSource,
      isXmrBalance,
    ],
  );
  // The pay side shows spendable XMR only, which can sit below the wallet
  // total; the info icon after Max opens the wallet's own breakdown.
  const xmrBalanceDetails = useSwapXmrBalanceDetails({
    enabled:
      direction === ESwapDirectionType.FROM &&
      isXmrBalance &&
      !!displayBalance &&
      // Until the lookup settles the account may be the previous network's.
      swapAddressInfo.isAddressInfoReady &&
      swapAddressInfo.networkId === balanceDisplayToken?.networkId,
    accountId: accountInfo?.account?.id,
    networkId: swapAddressInfo.networkId,
    balance: displayBalance,
  });

  const fromInputHasError = useMemo(() => {
    const accountError =
      (alerts?.states.some((item) => item.inputShowError) &&
        direction === ESwapDirectionType.FROM) ||
      (!address &&
        (accountUtils.isHdWallet({ walletId: accountInfo?.wallet?.id }) ||
          accountUtils.isHwWallet({ walletId: accountInfo?.wallet?.id }) ||
          accountUtils.isQrWallet({ walletId: accountInfo?.wallet?.id })));
    let fromBalance: string | number = fromTokenBalance ?? 0;
    if (isScopedSource) {
      fromBalance = verifiedFromBalance ?? NaN;
    } else if (direction === ESwapDirectionType.FROM && isXmrBalance) {
      fromBalance = displayBalance ?? NaN;
    }
    const balanceBN = new BigNumber(fromBalance);
    const amountValueBN = new BigNumber(
      fromToken
        ? (getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down') ??
            'NaN')
        : '0',
    );
    const hasBalanceError =
      direction === ESwapDirectionType.FROM &&
      !!fromToken &&
      !!address &&
      balanceBN.lt(amountValueBN);
    return {
      accountError,
      hasBalanceError,
    };
  }, [
    alerts?.states,
    direction,
    address,
    accountInfo?.wallet?.id,
    displayBalance,
    fromTokenBalance,
    fromTokenAmount,
    fromToken,
    isScopedSource,
    isXmrBalance,
    verifiedFromBalance,
  ]);
  const valueMoreComponent = useMemo(() => {
    if (
      rateDifference &&
      direction === ESwapDirectionType.TO &&
      swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
      swapTypeSwitch !== ESwapTabSwitchType.TWAP
    ) {
      return (
        <SwapRateDifferenceText
          loading={inputLoading}
          rateDifference={rateDifference}
        />
      );
    }
    return null;
  }, [direction, inputLoading, rateDifference, swapTypeSwitch]);

  const [percentageInputStageShow, setPercentageInputStageShow] =
    useState(false);
  const intl = useIntl();
  // All forms using the in-app keypad share the pay field's focus and
  // caret rules, regardless of the order type or where the form opened.
  const amountKeypadStore = useSwapAmountKeypadStore();
  const shortForm = useContext(SwapKeypadFormContext) === 'short';
  const usesAmountKeypad = useSwapUsesAmountKeypad();
  const isPayField = direction === ESwapDirectionType.FROM;
  const keypadApplies = usesAmountKeypad && isPayField;
  const [amountFocused, setAmountFocused] = useSwapInputFocus(
    keypadApplies ? 'keypad' : 'system',
  );
  const swapEditor = useSwapAmountEditor({
    value: amountValue ?? '',
    maxAmountSnapshot: isPayField
      ? fromTokenAmount.maxAmountSnapshot
      : undefined,
    focused: amountFocused,
    enabled: keypadApplies,
    onCardTouch: amountKeypadStore?.markPayCardTouch,
  });
  const { editor, focus: focusKeypadInput } = swapEditor;
  // Bumped when the keypad refuses a key, which shakes the amount
  const [keypadRejectTick, setKeypadRejectTick] = useState(0);
  const handleKeypadChange = useCallback(
    (value: string) => onAmountChange?.(value),
    [onAmountChange],
  );
  const handleKeypadReject = useCallback(
    () => setKeypadRejectTick((tick) => tick + 1),
    [],
  );
  // iPhones carry the percentage stages on a bar attached to the pay amount's
  // keyboard; the in-app keypad has its own.
  const keyboardBarID = useSwapAmountKeyboardBarID(
    isPayField && !keypadApplies,
  );

  const { ref: amountInputRef, onTouchStart } = useSwapSystemInput({
    enabled: !keypadApplies,
    focused: amountFocused,
    value: amountValue,
    maxAmountSnapshot: isPayField
      ? fromTokenAmount.maxAmountSnapshot
      : undefined,
  });
  const activeInputRef = keypadApplies ? editor.fieldRef : amountInputRef;
  // Set each render: true while the amount can't be typed, e.g. while a quote
  // works it out from the receive amount.
  const amountLockedRef = useRef(false);
  // A press anywhere on the pay card types into its amount. On web it lands
  // on mousedown, so the amount never blurs on the way to it.
  const handlePayCardPress = useCallback(() => {
    if (amountLockedRef.current) return;
    if (keypadApplies) focusKeypadInput();
    else amountInputRef.current?.focus();
  }, [amountInputRef, focusKeypadInput, keypadApplies]);
  const handlePayCardMouseDown = useCallback(
    (event: {
      button: number;
      target: unknown;
      currentTarget: unknown;
      preventDefault: () => void;
    }) => {
      const { target, currentTarget } = event;
      if (
        amountLockedRef.current ||
        event.button !== 0 ||
        !(target instanceof Element) ||
        !(currentTarget instanceof HTMLElement) ||
        target.closest(SWAP_PAY_CARD_CONTROLS)
      ) {
        return;
      }
      const input = currentTarget.querySelector('input');
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    },
    [],
  );
  const isRouteFocused = useRouteIsFocused();
  const hasAmountValueRef = useRef(!!amountValue);
  hasAmountValueRef.current = !!amountValue;
  useEffect(() => {
    // An amount already on screen means the user is reviewing a quote, not
    // about to type one.
    // The amount is a skeleton while the source loads; this runs again once
    // the input is back.
    if (
      !autoFocusOnPageFocus ||
      !isRouteFocused ||
      isSourceLookupPending ||
      hasAmountValueRef.current
    ) {
      return;
    }
    const focusedInputAtStart = getFocusedTextInput();
    const timer = setTimeout(() => {
      // A preset amount (a jump from Market, a resumed approval) lands just
      // after the page opens, so it is checked again when the delay ends.
      if (hasAmountValueRef.current) {
        return;
      }
      // A field the user picked during the delay keeps the caret. A field
      // that was focused before the delay (a closing screen's search box) is
      // not the user's choice on this page, so it does not block the focus.
      const focusedInput = getFocusedTextInput();
      if (focusedInput && focusedInput !== focusedInputAtStart) {
        return;
      }
      activeInputRef.current?.focus();
    }, SWAP_AMOUNT_AUTO_FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    activeInputRef,
    autoFocusOnPageFocus,
    isRouteFocused,
    isSourceLookupPending,
  ]);

  const { raisePercentageBar, lowerPercentageBar } = useSwapPercentageBarFlag();

  const onFromInputFocus = () => {
    if (keypadApplies) swapEditor.onFocus();
    setPercentageInputStageShow(true);
    if (keypadApplies || platformEnv.isNativeAndroid) setAmountFocused(true);
    if (keypadApplies) {
      if (!amountFocused) {
        amountKeypadStore?.revealForm();
      }
      return;
    }
    if (isPayField) raisePercentageBar();
  };

  const onFromInputBlur = () => {
    if (keypadApplies) swapEditor.onBlur();
    setAmountFocused(false);
    // delay to avoid blur when select percentage stage
    if (isPayField) lowerPercentageBar();
    setTimeout(() => {
      setPercentageInputStageShow(false);
    }, 200);
  };

  const inputIsLoading = useMemo(() => {
    if (direction === ESwapDirectionType.TO) {
      return (
        inputLoading &&
        (!swapQuoteActionLock.kind ||
          swapQuoteActionLock.kind === ESwapQuoteKind.SELL)
      );
    }
    if (direction === ESwapDirectionType.FROM) {
      return inputLoading && swapQuoteActionLock.kind === ESwapQuoteKind.BUY;
    }
    return inputLoading;
  }, [direction, inputLoading, swapQuoteActionLock.kind]);

  const showPercentageInput = useMemo(
    () =>
      direction === ESwapDirectionType.FROM &&
      (percentageInputStageShow || !!amountValue),
    [direction, percentageInputStageShow, amountValue],
  );

  const showPercentageInputDebounce = useDebounce(showPercentageInput, 100, {
    leading: true,
  });

  // A loaded zero balance keeps the Top up chip visible and turns Max into a
  // refresh action so the user can re-check the balance after depositing.
  // The balance atom holds '' until it loads and keeps its last value through
  // a same-token refresh, so the chip and the refresh control stay put while
  // it reloads. A fallback figure, or one still belonging to the previous
  // token or account, is not this row's zero, same as for the action button.
  const isFromBalanceLoadedZero = isSwapBalanceLoadedZero(verifiedFromBalance);
  const { loadSwapSelectTokenDetail } = useSwapActions().current;
  // Forced reload of this row's balance, used by the refresh control and when
  // the deposit modal closes.
  const refreshTokenBalance = useCallback(() => {
    void loadSwapSelectTokenDetail(direction, swapAddressInfo, true);
  }, [direction, loadSwapSelectTokenDetail, swapAddressInfo]);
  const balanceActionProps =
    direction === ESwapDirectionType.FROM
      ? getSwapBalanceActionProps({
          isLoadedZero: isFromBalanceLoadedZero,
          isUnavailable:
            canRefreshScopedSourceBalance ||
            isBalanceScaleUnavailable ||
            (isXmrBalance && !!address && !displayBalance),
          refreshing: !!balanceLoading,
          onRefresh: refreshTokenBalance,
          onMax:
            isScopedSourceBalanceUnavailable || isBalanceScaleUnknown
              ? undefined
              : onBalanceMaxPress,
        })
      : undefined;

  const showActionBuy = useMemo(
    () =>
      direction === ESwapDirectionType.FROM &&
      !isScopedSourceBalanceUnavailable &&
      !!accountInfo?.account?.id &&
      !!fromToken &&
      (fromInputHasError.hasBalanceError || isFromBalanceLoadedZero),
    [
      direction,
      isScopedSourceBalanceUnavailable,
      accountInfo?.account?.id,
      fromToken,
      fromInputHasError,
      isFromBalanceLoadedZero,
    ],
  );
  const readOnly = useMemo(() => {
    if (direction === ESwapDirectionType.TO) {
      return (
        checkWrappedTokenPair({
          fromToken,
          toToken,
        }) || swapTypeSwitch !== ESwapTabSwitchType.LIMIT
      );
    }
    return false;
  }, [direction, swapTypeSwitch, fromToken, toToken]);
  amountLockedRef.current = !!(readOnly || inputIsLoading);
  // Subdued only while the receive amount is a computed result; in Limit mode
  // it is editable and must not look disabled.
  const amountInputColor =
    direction === ESwapDirectionType.TO && readOnly
      ? '$textSubdued'
      : undefined;
  const themeVariant = useThemeVariant();
  const payCardBg = themeVariant === 'dark' ? SWAP_PAY_CARD_DARK_BG : '$bg';
  const payCardProps = platformEnv.isNative
    ? {
        bg: payCardBg,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '$borderSubdued',
        style: { boxShadow: SWAP_RAISED_DROP_SHADOW },
        onPress: handlePayCardPress,
      }
    : {
        bg: payCardBg,
        borderWidth: '$0',
        boxShadow: SWAP_RAISED_SHADOW,
        onMouseDown: handlePayCardMouseDown,
      };
  // Without the From / To row, its address type selector and, short of
  // balance, its Top up sit before the balance; at zero balance the page's
  // button already reads Deposit to Trade
  const balanceLeading = usesAmountKeypad ? (
    <XStack alignItems="center" gap="$1">
      {direction === ESwapDirectionType.FROM &&
      showActionBuy &&
      !isFromBalanceLoadedZero ? (
        <SwapInputActions
          isTwap={swapTypeSwitch === ESwapTabSwitchType.TWAP}
          fromToken={fromToken}
          accountInfo={
            swapAddressInfo.isAddressInfoReady ? accountInfo : undefined
          }
          activeAccount={activeAccount}
          // As in the From row: Receive keeps the address type being paid
          // from, and the chip stays subdued but for a stock token
          preserveAccountForNetwork={isScopedSource}
          showPercentageInput={false}
          showActionBuy
          actionBuyHighlighted={Boolean(fromToken?.isStock)}
          onDepositClose={refreshTokenBalance}
        />
      ) : null}
      <SwapAccountAddressContainer type={direction} hideLabel />
    </XStack>
  ) : undefined;
  const isBalanceUnavailable =
    canRefreshScopedSourceBalance || isBalanceScaleUnavailable;
  const amountInput = (
    <AmountInput
      useNativeSelection={swapTypeSwitch === ESwapTabSwitchType.LIMIT}
      keypad={
        keypadApplies
          ? {
              editor,
              maxDecimals:
                getSwapDisplayDecimals(
                  token?.decimals,
                  token?.balanceMultiplier,
                ) ?? 6,
              onTouchStart:
                readOnly || inputIsLoading
                  ? undefined
                  : swapEditor.onTouchStart,
              onFocus: onFromInputFocus,
              onBlur: onFromInputBlur,
            }
          : undefined
      }
      borderRadius="$0"
      borderWidth="$0"
      // The value, balance and Max share the label's size.
      footerSize="medium"
      balanceLeading={balanceLeading}
      onChange={onAmountChange}
      value={amountValue}
      hasError={
        fromInputHasError.accountError || fromInputHasError.hasBalanceError
      }
      balanceProps={{
        value: isBalanceUnavailable ? '--' : displayBalance,
        valueText: isBalanceUnavailable ? '--' : undefined,
        loading: showBalanceSkeleton,
        ...balanceActionProps,
      }}
      balanceHelperProps={xmrBalanceDetails}
      valueProps={{
        value: amountPrice,
        color:
          inputLoading && direction === ESwapDirectionType.TO
            ? '$textPlaceholder'
            : undefined,
        currency: settingsPersistAtom.currencyInfo.symbol,
        moreComponent: valueMoreComponent,
      }}
      inputProps={{
        loading: isSourceLookupPending,
        ref: amountInputRef,
        autoScrollToTop: swapTypeSwitch !== ESwapTabSwitchType.LIMIT,
        onTouchStart: readOnly || inputIsLoading ? undefined : onTouchStart,
        height: SWAP_AMOUNT_INPUT_HEIGHT,
        fontSize: getFontSize(SWAP_AMOUNT_FONT_SIZE_TOKEN),
        // Native text fields clip the amount to the box inside their
        // padding, and the Input's vertical padding leaves that shorter
        // than the digits.
        ...(platformEnv.isNative ? { py: '$0' } : {}),
        placeholder: '0.0',
        // The receive amount is worked out from the pay amount, so its
        // empty 0.0 sits lighter than the pay placeholder until a quote
        // fills it. In Limit mode it is typed in and keeps the usual one.
        ...(direction === ESwapDirectionType.TO && readOnly
          ? { placeholderTextColor: '$neutral7' }
          : {}),
        readonly: readOnly || inputIsLoading,
        color: inputIsLoading ? '$textPlaceholder' : amountInputColor,
        style:
          !platformEnv.isNative && readOnly
            ? ({
                caretColor: 'transparent',
              } as unknown as StyleProp<TextStyle>)
            : undefined,
        inputAccessoryViewID: keyboardBarID,
        // The card's label, without its From / To row
        ...(usesAmountKeypad
          ? {
              'aria-label': intl.formatMessage({
                id:
                  direction === ESwapDirectionType.FROM
                    ? ETranslations.swap_page_from
                    : ETranslations.swap_page_to,
              }),
            }
          : {}),
        autoCorrect: false,
        spellCheck: false,
        autoComplete: 'off',
        onFocus: onFromInputFocus,
        onBlur: onFromInputBlur,
        testID:
          direction === ESwapDirectionType.FROM
            ? SwapTestIDs.fromAmountInput
            : SwapTestIDs.toAmountInput,
      }}
      tokenSelectorTriggerProps={tokenSelectorTriggerProps}
      enableMaxAmount={
        direction === ESwapDirectionType.FROM &&
        !(isScopedSourceBalanceUnavailable && showBalanceSkeleton)
      }
      // The keypad's 100% is Max; a tap on the balance still fills it
      hideMaxLabel={keypadApplies}
    />
  );
  return (
    <YStack
      borderRadius="$3"
      // An even 14pt inset: the header row's top padding, and under the
      // footer row its own 8pt plus this.
      pb={shortForm ? '$0' : '$1.5'}
      {...(direction === ESwapDirectionType.FROM
        ? payCardProps
        : SWAP_RECEIVE_CARD_SURFACE)}
      // Without the From / To row, 8pt on top puts the token pill 14pt in,
      // as on its right. The receive amount needs this space under the arrow.
      {...(usesAmountKeypad && !(shortForm && keypadApplies)
        ? { pt: '$2' }
        : {})}
      // The keypad's 44pt switch arrow reaches 18pt up into the pay card, so
      // 22pt under the balance row keeps a Top up or address chip there, which
      // grows toward the middle with the balance, clear of it
      // Keep 18pt below the balance even on short phones.
      {...(keypadApplies ? { pb: shortForm ? '$2.5' : '$3.5' } : {})}
      // The whole pay card focuses its input. Keep that edit alive for
      // balance/Max presses, including Limit with a hardware keyboard.
      onTouchStart={
        isPayField && (keypadApplies || amountFocused)
          ? swapEditor.onCardTouch
          : undefined
      }
      onTouchCancel={keypadApplies ? swapEditor.onTouchCancel : undefined}
    >
      {direction === ESwapDirectionType.FROM
        ? highlightFrom?.(
            fromToken,
            tokenSelectorDisplayToken,
            themeVariant === 'dark',
          )
        : null}
      {usesAmountKeypad ? null : (
        <XStack
          pt="$3.5"
          px="$3.5"
          alignItems="center"
          justifyContent="space-between"
        >
          <SwapAccountAddressContainer type={direction} />
          {direction === ESwapDirectionType.FROM ? (
            <SwapInputActions
              isTwap={swapTypeSwitch === ESwapTabSwitchType.TWAP}
              fromToken={fromToken}
              // Withheld while the cross-network account lookup is pending so
              // the chip cannot open Receive for the previous network's account;
              // a tap in that window resolves the account from activeAccount
              // instead.
              accountInfo={
                swapAddressInfo.isAddressInfoReady ? accountInfo : undefined
              }
              activeAccount={activeAccount}
              preserveAccountForNetwork={isScopedSource}
              showPercentageInput={showPercentageInputDebounce}
              percentageInputDisabled={isPercentageInputBlocked}
              showActionBuy={showActionBuy}
              // The chip shows for a zero or short balance, where the action
              // button is already the top-up entry, so it stays subdued. Selling
              // a stock token keeps the disabled insufficient-balance button,
              // which leaves the chip as the only way to top up.
              actionBuyHighlighted={Boolean(fromToken?.isStock)}
              onDepositClose={refreshTokenBalance}
              onSelectStage={onSelectPercentageStage}
            />
          ) : null}
        </XStack>
      )}
      {keypadApplies ? (
        <AmountRejectShake trigger={keypadRejectTick}>
          {amountInput}
        </AmountRejectShake>
      ) : (
        amountInput
      )}
      <SwapAmountKeyboardBar
        nativeID={keyboardBarID}
        disabled={isPercentageInputBlocked}
        onSelectPercentageStage={onSelectPercentageStage}
      />
      {keypadApplies && isRouteFocused ? (
        <SwapAmountKeypad
          editor={editor}
          visible={amountFocused}
          token={token}
          value={amountValue ?? ''}
          onChange={handleKeypadChange}
          onReject={handleKeypadReject}
          disabled={readOnly || inputIsLoading}
          stagesDisabled={isPercentageInputBlocked}
          onSelectStage={onSelectPercentageStage}
        />
      ) : null}
    </YStack>
  );
};

export default memo(SwapInputContainer);
