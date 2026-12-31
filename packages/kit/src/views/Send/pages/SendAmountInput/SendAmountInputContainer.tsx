import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isEmpty, isNil } from 'lodash';
import { useIntl } from 'react-intl';
import {
  type GestureResponderEvent,
  InputAccessoryView,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  LinearTransition,
  ReduceMotion,
} from 'react-native-reanimated';

import {
  Accordion,
  Badge,
  Button,
  DashText,
  Dialog,
  Form,
  Haptics,
  HeightTransition,
  Icon,
  IconButton,
  Image,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  NATIVE_HIT_SLOP,
  Notice,
  NumberSizeableText,
  Page,
  ScrollView,
  Select,
  SizableText,
  Skeleton,
  Stack,
  TextArea,
  TextAreaInput,
  XStack,
  YStack,
  getFontToken,
  getTokenValue,
  useMedia,
} from '@onekeyhq/components';
import type { IAutoSizeExternalInput } from '@onekeyhq/components/src/forms/AutoSizeInput/AutoSizeInput.types';
import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { confirmCexDepositIfUnsupported } from '@onekeyhq/kit/src/components/AddressInput/confirmCexDepositIfUnsupported';
import AddressTypeSelector from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelector';
import AddressTypeSelectorTrigger from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelectorTrigger';
import {
  AutoSizeAmountInput,
  type IAutoSizeAmountInputRef,
} from '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput';
import {
  AmountKeypad,
  AmountKeypadPanel,
  AmountKeypadShortcut,
  AmountRejectShake,
  useAmountKeypadFit,
  useKeyboardOverKeypad,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { calcPercentBalance } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import { PrivacyRegionNotice } from '@onekeyhq/kit/src/components/PrivacyRegionNotice';
import { useReviewControl } from '@onekeyhq/kit/src/components/ReviewControl';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { LightningUnitSwitch } from '@onekeyhq/kit/src/components/UnitSwitch';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useDeriveTypesCollapseState } from '@onekeyhq/kit/src/hooks/useDeriveTypesCollapseState';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { usePrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import {
  useSelectedUTXOsAtom,
  useSendConfirmActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/sendConfirm';
import { convertTokenFiatToCurrency } from '@onekeyhq/kit/src/utils/fiatConvert';
import {
  MOTION_BLOCK_ENTERING,
  MOTION_EASE_IN_OUT,
  MOTION_ENTER_MS,
  MOTION_MICRO_ENTERING_AFTER_EXIT,
  MOTION_MICRO_EXITING,
} from '@onekeyhq/kit/src/utils/motionTokens';
import { formatPrivacyChainPoolKindLabel } from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import { confirmLocalWalletVerify } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/LocalWalletFrozenLines';
import { LocalWalletPasswordAlert } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/LocalWalletPasswordAlert';
import { tryOpenHeadlessBuy } from '@onekeyhq/kit/src/views/FiatCrypto/utils/openFiatCryptoOrHeadless';
import { SendTestIDs } from '@onekeyhq/kit/src/views/Send/testIDs';
import type { IStarknetPrivateBalances } from '@onekeyhq/kit/src/views/StarknetPrivacy/hooks/useStarknetPrivacy';
import { useStarknetPrivateBalances } from '@onekeyhq/kit/src/views/StarknetPrivacy/hooks/useStarknetPrivacy';
import {
  getStarknetPrivacyAmountError,
  getStarknetPrivateBalanceParsed,
} from '@onekeyhq/kit/src/views/StarknetPrivacy/utils/starknetPrivacyUtils';
import SwapProviderInfoItem, {
  SwapProviderInfoItemTitleContentMemo,
} from '@onekeyhq/kit/src/views/Swap/components/SwapProviderInfoItem';
import SwapQuoteResultRate from '@onekeyhq/kit/src/views/Swap/components/SwapQuoteResultRate';
import { SwapRefreshButtonBase } from '@onekeyhq/kit/src/views/Swap/components/SwapRefreshButton';
import {
  getSwapQuoteLimitMessage,
  isSwapQuoteAvailable,
} from '@onekeyhq/kit/src/views/Swap/utils/swapErrorUtils';
import {
  EJotaiContextStoreNames,
  useCurrencyPersistAtom,
  useInscriptionProtectionStateAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IAccountDeriveInfo,
  ITransferInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import {
  PQ_ETH_LIMIT,
  PQ_MUSDC_LIMIT,
  PQ_PAYMENT_ADDRESS,
  PQ_SEPOLIA_CHAIN_ID,
  PQ_SEPOLIA_NETWORK_ID,
  getPqDemoPresetDeployment,
} from '@onekeyhq/shared/src/config/pqDemo';
import { POLLING_INTERVAL_FOR_TOKEN } from '@onekeyhq/shared/src/consts/walletConsts';
import {
  IMPL_STARKNET,
  IMPL_ZCASH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  blurFocusedInput,
  hideKeyboardKeepingFocus,
} from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalSendRoutes,
  EModalSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  EModalSignatureConfirmRoutes,
  IModalSignatureConfirmParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  getBadgeQueryTokenAddress,
  getCexDepositWarningFacts,
} from '@onekeyhq/shared/src/utils/cexDepositSupportUtils';
import chainValueUtils from '@onekeyhq/shared/src/utils/chainValueUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  openFiatCryptoUrl,
  openUrlExternal,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { formatSwapQuoteDuration } from '@onekeyhq/shared/src/utils/swapQuoteDurationUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { UNAVAILABLE_DISPLAY } from '@onekeyhq/shared/src/utils/tokenValueUtils';
import { encodeZcashMemo } from '@onekeyhq/shared/src/utils/zcashMemo';
import type { IAddressValidateStatus } from '@onekeyhq/shared/types/address';
import { EHeadlessBuyEntry } from '@onekeyhq/shared/types/fiatCrypto';
import { ELightningUnit } from '@onekeyhq/shared/types/lightning';
import type { IAccountNFT } from '@onekeyhq/shared/types/nft';
import { ENFTType } from '@onekeyhq/shared/types/nft';
import { EStrk20ErrorCode } from '@onekeyhq/shared/types/starknetPrivacy';
import {
  privateSendHelpCenterUrl,
  privateSendProvider,
  swapDefaultSetTokens,
  swapQuoteFetchInterval,
  swapSlippageAutoValue,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchQuoteInfo,
  IFetchQuoteResult,
  ISwapNativeTokenConfig,
  ISwapQuoteEvent,
  ISwapQuoteEventAutoSlippage,
  ISwapQuoteEventData,
  ISwapQuoteEventError,
  ISwapQuoteEventInfo,
  ISwapQuoteEventPayload,
  ISwapQuoteEventQuoteResult,
  ISwapToken,
  ISwapTxHistory,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapQuoteKind,
  ESwapSource,
  ESwapTabSwitchType,
  ESwapTradeSource,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken, ITokenFiat } from '@onekeyhq/shared/types/token';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { useSupportToken } from '../../../FiatCrypto/hooks';
import { showBalanceDetailsDialog } from '../../../Home/components/BalanceDetailsDialog';
import { HomeTokenListProviderMirror } from '../../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror';
import { showSimilarAddressDialog } from '../../../SignatureConfirm/components/SimilarAddressDialog/SimilarAddressDialog';
import { buildBinanceDepositSendHooks } from '../../components/BinanceDeposit/binanceDepositSendHooks';
import CoinControlBadge from '../../components/CoinControlBadge';
import { SendConfirmProviderMirror } from '../../components/SendConfirmProvider/SendConfirmProviderMirror';

import { AttentionPulse } from './components/AttentionPulse';
import { showPrivateSendGuideDialog } from './components/PrivateSendGuideDialog';
import { PrivateSendSwitch } from './components/PrivateSendSwitch';
import { SepoliaPaymentDetails } from './components/SepoliaPaymentDetails';
import { UnfoldOnMount } from './components/UnfoldOnMount';
import { useAutoSwitchDeriveType } from './hooks/useAutoSwitchDeriveType';
import { useSendTxMessageComposition } from './hooks/useSendTxMessageComposition';
import {
  type ISiblingDeriveBalance,
  useSiblingDeriveBalances,
} from './hooks/useSiblingDeriveBalances';
import {
  estimatePrivateSendQuoteCardHeight,
  getMobilePrivateSendAmountTopOffset,
} from './privateSendAmountLayoutUtils';
import {
  calcPrivateSendNativeTokenMaxAmount,
  getMaxSendStateAfterModeChange,
} from './privateSendMaxAmountUtils';
import { selectPrivateSendQuote } from './privateSendQuoteUtils';
import {
  ESendTxMessageFormat,
  getSendTxMessageOtherFormat,
  parseSendTxMessage,
} from './sendTxMessageUtils';
import { useLocalWalletSendPool } from './useLocalWalletSendPool';
import {
  useLocalWalletSendPrewarm,
  useLocalWalletSendReadiness,
} from './useLocalWalletSendReadiness';

import type { RouteProp } from '@react-navigation/core';

export const amountInputAccessoryViewID = 'send-amount-input-accessory-view';

const IOS_AUTO_FOCUS_FALLBACK_MS = 500;

// Layout tokens shared by the regular and private mobile amount skeletons.
// The mobile private amount padding derives its numbers from these same
// tokens (see privateSendAmountLayoutUtils.ts), so JSX and math cannot drift.
const MOBILE_AMOUNT_BODY_PADDING_Y_TOKEN = '$5';
// Regular mobile only: gap between the centered amount area and bottom info.
const MOBILE_AMOUNT_BODY_GAP_TOKEN = '$5';
// Gap inside the bottom info stack (regular body) and the private footer info
// stack. In the regular stack the hidden hex-data `HeightTransition` still
// renders a zero-height container, so this gap always sits above the card.
const MOBILE_AMOUNT_BOTTOM_INFO_GAP_TOKEN = '$3';
// The room the amount keeps above the keypad before the keys get shorter:
// what an iPhone SE has with 48pt keys, where the amount still has room
// above and below it
const KEYPAD_MIN_AMOUNT_ROOM = 240;
// The system keyboard typing the message carries the slot and the amount card
// (68pt): the message stops 20pt above the card, where it sits without it
const KEYPAD_SCROLL_BOTTOM_OFFSET = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 100;
// Keeps the hint row's height with nothing in it
const EMPTY_HINT_ROW = '\u200B';
// MOTION_EASE_IN_OUT as CSS: turning private send on (large screens) unfolds
// what it adds above the balance row, timed like the phone's amount glide
const PRIVATE_SEND_UNFOLD_EASING_CSS = 'cubic-bezier(0.77, 0, 0.175, 1)';
// The amount re-centering, timed like the buy page's
const AMOUNT_GLIDE_TRANSITION =
  LinearTransition.duration(MOTION_ENTER_MS).easing(MOTION_EASE_IN_OUT);
// The native sheet resizes on a critically damped
// spring of about 30 rad/s (measured on iOS), starting about a frame after
// the new layout lands (it waits for the height to settle). Content under a
// part that grows follows the same spring the other way, so it holds still
// on screen; it runs with Reduce Motion on too, since its job is to keep it
// from moving.
const SHEET_RESIZE_FOLLOW_TRANSITION = LinearTransition.springify()
  .mass(1)
  .stiffness(900)
  .damping(60)
  .delay(16)
  .reduceMotion(ReduceMotion.Never);
const AMOUNT_INFO_CARD_PADDING_Y_TOKEN = '$2.5';
// Fallback for the regular balance card height before it has been measured:
// the token icon is its tallest child.
const BALANCE_CARD_ICON_SIZE_TOKEN = '$10';
// The `Token` size drawn at BALANCE_CARD_ICON_SIZE_TOKEN.
const BALANCE_CARD_TOKEN_SIZE = 'lg';
const PRIVATE_SEND_FOOTER_ACTIONS_GAP_TOKEN = '$2.5';
// Lines on the large-screen amount card: on its $bgStrong surface the usual
// $borderSubdued is about twice as strong as the card's own edge (both
// themes), so they take a step lighter and stay under the content
const AMOUNT_CARD_DIVIDER_COLOR = '$neutral4' as const;
const PRIVATE_SEND_QUOTE_DIVIDER_HEIGHT_TOKEN = '$px';
const PRIVATE_SEND_QUOTE_DIVIDER_MARGIN_Y_TOKEN = '$2';
const PRIVATE_SEND_QUOTE_SUMMARY_ROW_MIN_HEIGHT = 48;
const PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT = 28;
const PRIVATE_SEND_QUOTE_DETAIL_ROW_COUNT = 2;
const PRIVATE_SEND_QUOTE_BALANCE_ROW_HEIGHT = 48;

type ILayoutToken = Parameters<typeof getTokenValue>[0];
// Read lazily: the tamagui config is not available at module evaluation.
const spaceValue = (token: ILayoutToken) =>
  getTokenValue(token, 'space') as number;
const sizeValue = (token: ILayoutToken) =>
  getTokenValue(token, 'size') as number;

const PRIVATE_SEND_FOOTER_HELP_GAP_TOKEN = '$1';

// Height of the footer help (one notice line plus the "How it works" link),
// used only before its first onLayout. Read from the font token so it follows
// the platform text scale.
function getPrivateSendFooterHelpFallbackHeight() {
  const token = getFontToken('$bodySm');
  const lineHeight =
    typeof token === 'object' && typeof token?.lineHeight === 'number'
      ? token.lineHeight
      : 16;
  return lineHeight * 2 + spaceValue(PRIVATE_SEND_FOOTER_HELP_GAP_TOKEN);
}

// Measures a node's laid-out height. The handler is stable, so it can live in
// memo dependency lists without invalidating them.
function useMeasuredHeight() {
  const [height, setHeight] = useState<number>();
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setHeight(event.nativeEvent.layout.height);
  }, []);
  return [height, onLayout] as const;
}

// The private send quote sheet keeps the fee note folded under a dashed
// "Estimated received" (the regular layout shows it as that label's tooltip)
// and unfolds it in place rather than stacking a second sheet.
function EstimatedReceivedBlock({
  title,
  note,
  after,
  children,
}: {
  title: string;
  note: string;
  after: ReactNode;
  children: ReactNode;
}) {
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [foldCount, setFoldCount] = useState(0);
  return (
    <YStack>
      <XStack
        alignSelf="flex-start"
        // The figures below come later in the tree, so without this their
        // text takes touches in the slop under the label
        zIndex={1}
        role="button"
        aria-expanded={isNoteOpen}
        // 20pt line → 44pt target
        hitSlop={{ top: 8, bottom: 16, left: 8, right: 8 }}
        pressStyle={{ opacity: 0.6 }}
        onPress={() => {
          if (isNoteOpen) setFoldCount((count) => count + 1);
          setIsNoteOpen((open) => !open);
        }}
      >
        <DashText
          size="$bodyMd"
          color="$textSubdued"
          dashColor="$textSubdued"
          dashThickness={0.5}
        >
          {title}
        </DashText>
      </XStack>
      {children}
      {isNoteOpen ? (
        <Animated.View entering={MOTION_BLOCK_ENTERING}>
          <SizableText mt="$3" size="$bodySm" color="$textSubdued">
            {note}
          </SizableText>
        </Animated.View>
      ) : null}
      {/* Painted like the sheet and drawn over the note, which slides out
          from under these rows as the sheet grows. Folding remounts them
          (new key) instead of following the sheet: they would be drawn past
          its new bottom, which clips them until it catches up */}
      <Animated.View key={foldCount} layout={SHEET_RESIZE_FOLLOW_TRANSITION}>
        <YStack bg="$bg">{after}</YStack>
      </Animated.View>
    </YStack>
  );
}

// Neutral, non-empty hint used to keep the amount error suppressed while the
// user is typing on chains/tokens that have no min-amount hint (most EVM
// tokens, or BTC before tokenMinAmount loads). Form.Field only renders the
// subdued hint in place of the red error when `hint` is truthy, so an empty
// string would not work — a non-breaking space renders blank while reserving
// the row height (OK-55683).
const NEUTRAL_AMOUNT_HINT = '\u00A0';

interface IAmountFormValues {
  accountId: string;
  networkId: string;
  amount: string;
  nftAmount: string;
  txMessage: string;
}

// Floor a fiat-derived token amount to the precision the chain can actually
// send. Lightning amounts are in sats (smallest unit, 0 decimals) — fractional
// sats cause OK-53396. Other chains floor to `tokenDetails.info.decimals` so
// the value stays representable. Keeping this in one place ensures the value
// shown in the input, the value used by validation, and the value submitted
// to the vault stay strictly equal.
function floorFiatDerivedTokenAmount({
  amount,
  isLightningNetwork,
  decimals,
}: {
  amount: BigNumber;
  isLightningNetwork: boolean;
  decimals: number | undefined;
}): BigNumber {
  if (isLightningNetwork) {
    return amount.integerValue(BigNumber.ROUND_FLOOR);
  }
  if (
    typeof decimals === 'number' &&
    Number.isInteger(decimals) &&
    decimals >= 0
  ) {
    return amount.decimalPlaces(decimals, BigNumber.ROUND_FLOOR);
  }
  return amount;
}

enum ESendMode {
  PUBLIC = 'public',
  PRIVATE = 'private',
}

const PRIVATE_SEND_QUOTE_ACCORDION_VALUE = 'private-send-quote-details';

type IPrivateSendQuoteResult = {
  selectedQuote?: IFetchQuoteResult;
  quotes: IFetchQuoteResult[];
  scopeKey: string;
  quoteError?: string;
};

type IPrivateSendProviderSelection = Pick<
  IFetchQuoteInfo,
  'provider' | 'providerName'
> & {
  scopeKey: string;
};

type IPrivateSendQuoteRecipientResult = {
  inputAddress: string;
  recipientAddress?: string;
  errorTranslationId?: ETranslations;
};

type IPrivateSendBuildCtx = {
  rocketXOrderId?: unknown;
};

type IPrivateSendQuoteEvent = ISwapQuoteEventPayload;

type IPrivateSendQuoteEventRequest = {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromTokenAmount: string;
  userAddress: string;
  receivingAddress: string;
  accountId?: string;
};

type IPrivateSendQuoteEventsResult = {
  quotes: IFetchQuoteResult[];
  quoteError?: string;
};

let privateSendQuoteEventsSessionId = 0;
let stopPrivateSendQuoteEventsSession: (() => void) | undefined;

async function cancelPrivateSendQuoteEvents() {
  const stopSession = stopPrivateSendQuoteEventsSession;
  if (!stopSession) return;

  privateSendQuoteEventsSessionId += 1;
  stopPrivateSendQuoteEventsSession = undefined;
  stopSession();
  await backgroundApiProxy.serviceSwap.cancelFetchQuoteEvents();
}

const privateSendValueDropWarningPercent = 5;
const privateSendValueDropCountdownSeconds = 5;

function convertBaseTokenToSwapToken({
  networkId,
  tokenInfo,
}: {
  networkId: string;
  tokenInfo?: IToken | null;
}): ISwapToken | undefined {
  if (!tokenInfo) return undefined;
  return {
    networkId,
    contractAddress: tokenInfo.address,
    isNative: tokenInfo.isNative,
    symbol: tokenInfo.symbol,
    decimals: tokenInfo.decimals,
    name: tokenInfo.name,
    logoURI: tokenInfo.logoURI,
  };
}

function convertTokenToSwapToken({
  networkId,
  tokenDetails,
}: {
  networkId: string;
  tokenDetails?: { info: IToken } & ITokenFiat;
}): ISwapToken | undefined {
  if (!tokenDetails) return undefined;
  const swapToken = convertBaseTokenToSwapToken({
    networkId,
    tokenInfo: tokenDetails.info,
  });
  if (!swapToken) return undefined;
  return {
    ...swapToken,
    balanceParsed: tokenDetails.balanceParsed,
    price: tokenDetails.price?.toString(),
    fiatValue: tokenDetails.fiatValue,
  };
}

function getSendSwapDefaultFromToken({
  networkId,
  targetToken,
}: {
  networkId: string;
  targetToken?: ISwapToken;
}): ISwapToken | undefined {
  if (!targetToken) return undefined;
  const defaultTokens = swapDefaultSetTokens[networkId];
  const candidates = [
    defaultTokens?.fromToken,
    defaultTokens?.toToken,
    defaultTokens?.limitFromToken,
    defaultTokens?.limitToToken,
  ];
  return candidates.find(
    (candidate) =>
      candidate &&
      !equalTokenNoCaseSensitive({
        token1: candidate,
        token2: targetToken,
      }),
  );
}

function buildPrivateSendQuoteScopeKey({
  accountId,
  accountAddress,
  recipientAddress,
  token,
  amount,
  sendMode,
}: {
  accountId?: string;
  accountAddress?: string;
  recipientAddress?: string;
  token?: ISwapToken;
  amount?: string;
  sendMode: ESendMode;
}) {
  const amountBN = new BigNumber(amount || 0);
  const normalizedAmount = amountBN.isNaN() ? '' : amountBN.toFixed();
  return [
    sendMode,
    accountId ?? '',
    accountAddress ?? '',
    recipientAddress ?? '',
    token?.networkId ?? '',
    token?.isNative ? 'native' : (token?.contractAddress ?? ''),
    `${token?.decimals ?? ''}`,
    normalizedAmount,
  ].join('|');
}

function getPrivateSendValueDropPercent(quote?: IFetchQuoteResult) {
  const valueDropPercent = Number(
    quote?.valueDropPercent ?? quote?.quoteShowTip?.priceImpact,
  );
  return Number.isFinite(valueDropPercent) ? valueDropPercent : undefined;
}

function getPositiveAmount(amount?: string | number) {
  const amountBN = new BigNumber(amount ?? 0);
  return amountBN.isFinite() && amountBN.isGreaterThan(0)
    ? amountBN.toFixed()
    : undefined;
}

function getPrivateSendQuoteProvider(quote?: IFetchQuoteResult) {
  return (
    quote?.info.provider || quote?.info.providerName || privateSendProvider
  );
}

function getPrivateSendQuoteArrivalEta(quote?: IFetchQuoteResult) {
  const arrivalEta = quote?.estimatedTime ?? quote?.estTime;
  return typeof arrivalEta === 'string' || typeof arrivalEta === 'number'
    ? arrivalEta
    : undefined;
}

function buildPrivateSendQuoteAnalyticsKey({
  scopeKey,
  quote,
  status,
  message,
}: {
  scopeKey: string;
  quote?: IFetchQuoteResult;
  status: 'success' | 'failed';
  message?: string;
}) {
  return [
    scopeKey,
    quote?.eventId ?? '',
    getPrivateSendQuoteProvider(quote),
    quote?.fromAmount ?? '',
    quote?.toAmount ?? '',
    status,
    message ?? '',
  ].join('|');
}

function getPrivateSendSendValue({
  amount,
  token,
}: {
  amount?: string | number;
  token?: ISwapToken;
}) {
  const amountBN = new BigNumber(amount ?? 0);
  const priceBN = new BigNumber(token?.price ?? 0);
  if (
    amountBN.isNaN() ||
    priceBN.isNaN() ||
    !amountBN.isFinite() ||
    !priceBN.isFinite() ||
    amountBN.isLessThan(0) ||
    priceBN.isLessThan(0)
  ) {
    return undefined;
  }
  return amountBN.multipliedBy(priceBN).toFixed();
}

function isPositivePrivateSendAmount(amount?: string | number) {
  return Boolean(getPositiveAmount(amount));
}

function isPrivateSendQuoteEventMatched({
  event,
  request,
}: {
  event: IPrivateSendQuoteEvent;
  request: IPrivateSendQuoteEventRequest;
}) {
  return (
    event.accountId === request.accountId &&
    event.params.protocol === EProtocolOfExchange.PRIVATE_SEND &&
    event.params.fromTokenAmount === request.fromTokenAmount &&
    event.params.userAddress === request.userAddress &&
    event.params.receivingAddress === request.receivingAddress &&
    event.params.kind === ESwapQuoteKind.SELL &&
    equalTokenNoCaseSensitive({
      token1: event.tokenPairs.fromToken,
      token2: request.fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: event.tokenPairs.toToken,
      token2: request.toToken,
    })
  );
}

function parsePrivateSendQuoteEventData(event: ISwapQuoteEvent) {
  const data = (event as { data?: unknown }).data;
  if (typeof data !== 'string' || !data) {
    return undefined;
  }
  try {
    return JSON.parse(data) as ISwapQuoteEventData;
  } catch {
    return undefined;
  }
}

function applyPrivateSendAutoSlippage({
  quote,
  autoSlippage,
}: {
  quote: IFetchQuoteResult;
  autoSlippage?: ISwapQuoteEventAutoSlippage;
}) {
  if (
    !autoSlippage ||
    quote.autoSuggestedSlippage ||
    quote.eventId !== autoSlippage.eventId ||
    !equalTokenNoCaseSensitive({
      token1: quote.fromTokenInfo,
      token2: {
        networkId: autoSlippage.fromNetworkId,
        contractAddress: autoSlippage.fromTokenAddress,
      },
    }) ||
    !equalTokenNoCaseSensitive({
      token1: quote.toTokenInfo,
      token2: {
        networkId: autoSlippage.toNetworkId,
        contractAddress: autoSlippage.toTokenAddress,
      },
    })
  ) {
    return quote;
  }
  return {
    ...quote,
    autoSuggestedSlippage: autoSlippage.autoSuggestedSlippage,
  };
}

function normalizePrivateSendQuoteEventResults({
  quotes,
  request,
  eventId,
  autoSlippage,
}: {
  quotes: IFetchQuoteResult[];
  request: IPrivateSendQuoteEventRequest;
  eventId?: string;
  autoSlippage?: ISwapQuoteEventAutoSlippage;
}) {
  return quotes
    .map((quote) => applyPrivateSendAutoSlippage({ quote, autoSlippage }))
    .filter(
      (quote) =>
        quote.info.provider &&
        quote.protocol === EProtocolOfExchange.PRIVATE_SEND &&
        (!eventId || quote.eventId === eventId) &&
        equalTokenNoCaseSensitive({
          token1: quote.fromTokenInfo,
          token2: request.fromToken,
        }) &&
        equalTokenNoCaseSensitive({
          token1: quote.toTokenInfo,
          token2: request.toToken,
        }),
    );
}

function mergePrivateSendQuoteEventResults({
  current,
  next,
  request,
  eventId,
  autoSlippage,
}: {
  current: IFetchQuoteResult[];
  next: IFetchQuoteResult[];
  request: IPrivateSendQuoteEventRequest;
  eventId?: string;
  autoSlippage?: ISwapQuoteEventAutoSlippage;
}) {
  const normalizedNext = normalizePrivateSendQuoteEventResults({
    quotes: next,
    request,
    eventId,
    autoSlippage,
  });
  const updated = current.map((oldQuote) => {
    const nextQuote = normalizedNext.find(
      (quote) =>
        quote.info.provider === oldQuote.info.provider &&
        quote.info.providerName === oldQuote.info.providerName,
    );
    return nextQuote ?? oldQuote;
  });
  const additions = normalizedNext.filter(
    (quote) =>
      !current.some(
        (oldQuote) =>
          quote.info.provider === oldQuote.info.provider &&
          quote.info.providerName === oldQuote.info.providerName,
      ),
  );
  return normalizePrivateSendQuoteEventResults({
    quotes: [...updated, ...additions],
    request,
    eventId,
    autoSlippage,
  });
}

async function fetchPrivateSendQuotesEvents({
  request,
  quoteError,
}: {
  request: IPrivateSendQuoteEventRequest;
  quoteError: string;
}): Promise<IPrivateSendQuoteEventsResult> {
  await cancelPrivateSendQuoteEvents();

  privateSendQuoteEventsSessionId += 1;
  const sessionId = privateSendQuoteEventsSessionId;

  await backgroundApiProxy.serviceSwap.cancelFetchQuoteEvents();

  return new Promise<IPrivateSendQuoteEventsResult>((resolve) => {
    let settled = false;
    let quotes: IFetchQuoteResult[] = [];
    let eventId: string | undefined;
    let totalQuoteCount: number | undefined;
    let autoSlippage: ISwapQuoteEventAutoSlippage | undefined;
    let cleanup = (_cancelEventSource: boolean) => {};

    const isCurrentSession = () =>
      privateSendQuoteEventsSessionId === sessionId;

    const settle = (
      result: IPrivateSendQuoteEventsResult,
      options?: { cancelEventSource?: boolean },
    ) => {
      if (settled) return;
      settled = true;
      cleanup((options?.cancelEventSource ?? true) && isCurrentSession());
      resolve(result);
    };

    const maybeSetEventId = (nextEventId?: string) => {
      if (!nextEventId) return true;
      if (eventId && eventId !== nextEventId) return false;
      eventId = nextEventId;
      return true;
    };

    const quoteEventHandler = (event: IPrivateSendQuoteEvent) => {
      if (!isCurrentSession()) {
        return;
      }
      if (!isPrivateSendQuoteEventMatched({ event, request })) {
        return;
      }

      if (event.type === 'message') {
        const data = parsePrivateSendQuoteEventData(event.event);
        if (!data) return;

        const errorData = data as ISwapQuoteEventError;
        if (errorData.errorMessage) {
          if (!maybeSetEventId(errorData.eventId)) return;
          settle({ quotes: [], quoteError: errorData.errorMessage });
          return;
        }

        const autoSlippageData = data as ISwapQuoteEventAutoSlippage;
        if (autoSlippageData.autoSuggestedSlippage !== undefined) {
          if (!maybeSetEventId(autoSlippageData.eventId)) return;
          autoSlippage = autoSlippageData;
          quotes = normalizePrivateSendQuoteEventResults({
            quotes,
            request,
            eventId,
            autoSlippage,
          });
          return;
        }

        if (
          (data as ISwapQuoteEventInfo).totalQuoteCount ||
          (data as ISwapQuoteEventInfo).totalQuoteCount === 0
        ) {
          const infoData = data as ISwapQuoteEventInfo;
          if (!maybeSetEventId(infoData.eventId)) return;
          totalQuoteCount = infoData.totalQuoteCount;
          if (totalQuoteCount === 0) {
            settle({ quotes: [] });
          }
          return;
        }

        const quoteResultData = data as ISwapQuoteEventQuoteResult;
        if (quoteResultData.data?.length) {
          const quoteEventId = quoteResultData.data[0]?.eventId;
          if (!maybeSetEventId(quoteEventId)) return;
          quotes = mergePrivateSendQuoteEventResults({
            current: quotes,
            next: quoteResultData.data,
            request,
            eventId,
            autoSlippage,
          });
          if (
            totalQuoteCount !== undefined &&
            quotes.length >= totalQuoteCount
          ) {
            settle({ quotes });
          }
        }
        return;
      }

      if (event.type === 'done' || event.type === 'close') {
        settle({ quotes });
        return;
      }

      if (event.type === 'error') {
        settle(quotes.length ? { quotes } : { quotes, quoteError });
      }
    };

    const timeoutId = setTimeout(() => {
      settle(quotes.length ? { quotes } : { quotes, quoteError });
    }, swapQuoteFetchInterval);
    const stopCurrentSession = () => {
      settle({ quotes: [] }, { cancelEventSource: false });
    };
    cleanup = (cancelEventSource: boolean) => {
      clearTimeout(timeoutId);
      appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
      if (stopPrivateSendQuoteEventsSession === stopCurrentSession) {
        stopPrivateSendQuoteEventsSession = undefined;
      }
      if (cancelEventSource) {
        void backgroundApiProxy.serviceSwap.cancelFetchQuoteEvents();
      }
    };
    stopPrivateSendQuoteEventsSession = stopCurrentSession;

    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    appEventBus.on(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);

    void backgroundApiProxy.serviceSwap
      .fetchQuotesEvents({
        fromToken: request.fromToken,
        toToken: request.toToken,
        fromTokenAmount: request.fromTokenAmount,
        userAddress: request.userAddress,
        receivingAddress: request.receivingAddress,
        slippagePercentage: swapSlippageAutoValue,
        protocol: ESwapTabSwitchType.PRIVATE_SEND,
        kind: ESwapQuoteKind.SELL,
        accountId: request.accountId,
      })
      .catch(() => {
        settle({ quotes: [], quoteError });
      });
  });
}

function PrivateSendValueDropWarningContent({
  valueDropPercent,
  onConfirm,
}: {
  valueDropPercent?: number;
  onConfirm: () => void;
}) {
  const intl = useIntl();
  const [countdown, setCountdown] = useState(
    privateSendValueDropCountdownSeconds,
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((value) => Math.max(value - 1, 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <YStack gap="$6">
      <YStack gap="$3">
        <SizableText size="$bodyMdMedium" color="$textCritical">
          {intl.formatMessage(
            { id: ETranslations.private_send_value_drop_amount },
            {
              amount:
                typeof valueDropPercent === 'number'
                  ? new BigNumber(valueDropPercent).toFixed(2)
                  : intl.formatMessage({ id: ETranslations.global_unknown }),
            },
          )}
        </SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.private_send_value_drop_message,
          })}
        </SizableText>
      </YStack>
      <Button
        testID="private-send-value-drop-confirm"
        variant="primary"
        disabled={countdown > 0}
        onPress={onConfirm}
      >
        {countdown > 0
          ? `${intl.formatMessage({
              id: ETranslations.global_continue,
            })} (${countdown})`
          : intl.formatMessage({ id: ETranslations.global_continue })}
      </Button>
    </YStack>
  );
}

type ISendAmountParams =
  IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.TxAmountInput];

function SendAmountInputContainer({
  params,
  privateBalance,
}: {
  params: ISendAmountParams;
  privateBalance?: IStarknetPrivateBalances;
}) {
  const intl = useIntl();
  const media = useMedia();
  const isRouteFocused = useRouteIsFocused();

  const [isUseFiat, setIsUseFiat] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMaxSend, setIsMaxSend] = useState(false);
  const [settings, setSettings] = useSettingsPersistAtom();
  const [inscriptionProtectionState] = useInscriptionProtectionStateAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [selectedUTXOs] = useSelectedUTXOsAtom();
  const sendConfirmActions = useSendConfirmActions();

  const {
    networkId,
    accountId,
    isNFT,
    token,
    nfts,
    recipientAddress,
    recipientMemo,
    recipientMemoEncoding,
    recipientPaymentId,
    recipientNote,
    recipientIsContract,
    onSuccess,
    onFail,
    onCancel,
    amount: prefillAmount,
    isInvoiceAmountLocked,
    hasAcknowledgedCexDepositWarning,
    binanceDeposit,
    localWalletSourcePool,
    starknetPrivacyKind,
  } = params;
  const usesPrivateBalance = Boolean(privateBalance);

  const nft = nfts?.[0];
  const [tokenInfo] = useState(token);

  const onSubmitRef = useRef<() => Promise<void>>(undefined);
  const mounted = useIsMounted();
  const navigation = useAppNavigation();

  const [currentAccountId, setCurrentAccountId] = useState(accountId);

  const { account, network, wallet, vaultSettings, deriveInfo, deriveType } =
    useAccountData({
      accountId: currentAccountId,
      networkId,
    });
  // Binary memo input must not be saved as UTF-8 text in recent recipients.
  const recipientTextMemo =
    network?.impl === IMPL_ZCASH && recipientMemoEncoding === 'hex'
      ? undefined
      : recipientMemo;
  const badgeQueryTokenAddress = getBadgeQueryTokenAddress({
    isNFT,
    isNative: tokenInfo?.isNative,
    tokenAddress: tokenInfo?.address,
    nativeTokenAddress:
      vaultSettings?.networkInfo[networkId]?.nativeTokenAddress ??
      vaultSettings?.networkInfo.default.nativeTokenAddress,
  });

  const walletId = useMemo(
    () =>
      accountUtils.getWalletIdFromAccountId({ accountId: currentAccountId }),
    [currentAccountId],
  );

  const signatureConfirm = useSignatureConfirm({
    accountId: currentAccountId,
    networkId,
  });

  const form = useForm<IAmountFormValues>({
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      accountId,
      networkId,
      // Seed an empty amount and let the placeholder draw the "0": a literal
      // "0" is real text, so the first keystroke lands as "01" natively and
      // is only normalized to "1" after the JS round trip (visible flash).
      amount: prefillAmount || '',
      nftAmount: isNFT && nft?.collectionType === ENFTType.ERC1155 ? '' : '1',
      txMessage: '',
    },
  });

  const amount = form.watch('amount');
  const amountEditor = useAmountEditor(amount ?? '');
  const resetSelection = amountEditor.reset;
  const nftAmount = form.watch('nftAmount');
  const currentSendIntent = useRef({ accountId: currentAccountId, amount });
  currentSendIntent.current = { accountId: currentAccountId, amount };
  const privateAvailable =
    token && currentAccountId === accountId
      ? getStarknetPrivateBalanceParsed({
          balances: privateBalance?.balances,
          tokenAddress: token.address,
          decimals: token.decimals,
        })
      : undefined;
  const isPrivateBalanceLoading =
    privateBalance?.isLoading || privateBalance?.isRefreshing;
  const isPrivateBalanceUnavailable =
    usesPrivateBalance && privateAvailable === undefined;
  const balanceRetryLabel =
    isPrivateBalanceUnavailable && privateBalance?.errorCode
      ? intl.formatMessage({
          id:
            privateBalance.errorCode === EStrk20ErrorCode.Locked
              ? ETranslations.privacy_balance_verify__action
              : ETranslations.global_retry,
        })
      : undefined;
  const isStarknetNativeDeposit =
    starknetPrivacyKind === 'deposit' && Boolean(token?.isNative);
  const canUseMax = !isPrivateBalanceUnavailable && !isStarknetNativeDeposit;
  const hasAmountError = !!form.formState.errors.amount;
  const amountErrorMessage = form.formState.errors.amount?.message;
  const txMessage = form.watch('txMessage');

  const { serviceToken, serviceNFT } = backgroundApiProxy;

  const {
    result: [
      tokenDetailsUsdBasis,
      nftDetails,
      hasFrozenBalance,
      balanceAccountId,
    ] = [],
    isLoading: isLoadingAssets,
    run: refreshTokenDetails,
  } = usePromiseResult(
    async () => {
      if (!account?.id || !network?.id) return;
      if (!token && !nft) return;

      let nftResp: IAccountNFT[] | undefined;
      let tokenResp:
        | ({
            info: IToken;
          } & ITokenFiat)[]
        | undefined;

      if (isNFT && nft) {
        nftResp = await serviceNFT.fetchNFTDetails({
          accountId: account.id,
          networkId: network.id,
          nfts: [
            {
              collectionAddress: nft.collectionAddress,
              itemId: nft.itemId,
            },
          ],
        });
      } else if (!isNFT && tokenInfo) {
        const withCheckInscription =
          await backgroundApiProxy.serviceSetting.getEffectiveInscriptionProtection(
            {
              networkId: network.id,
              accountId: account.id,
            },
          );
        tokenResp = await serviceToken.fetchTokensDetails({
          networkId: network.id,
          accountId: account.id,
          contractList: [tokenInfo.address],
          withFrozenBalance: true,
          withCheckInscription,
        });
      }

      const frozenBalanceSettings =
        await backgroundApiProxy.serviceSend.getFrozenBalanceSetting({
          networkId: network.id,
          tokenDetails: tokenResp?.[0],
        });

      // `account.id` is returned so consumers can tell which account the
      // balance was fetched for — it lags `currentAccountId` after a switch.
      return [tokenResp?.[0], nftResp?.[0], frozenBalanceSettings, account.id];
    },
    // The policy state is an intentional invalidation signal; bg computes the final value.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      account,
      isNFT,
      network,
      nft,
      serviceNFT,
      serviceToken,
      token,
      tokenInfo,
      inscriptionProtectionState.localEnabled,
      inscriptionProtectionState.serverEnabled,
    ],
    {
      watchLoading: true,
      alwaysSetState: true,
      // Keep the balance fresh while the user lingers on this page: poll on the
      // standard token interval and refetch when the page regains focus. The
      // event subscription below adds second-level refresh on tx/push updates.
      pollingInterval: POLLING_INTERVAL_FOR_TOKEN,
      revalidateOnFocus: true,
    },
  );

  // fetchTokensDetails responses are normalized to USD basis for caching
  // (ServiceToken tags them currency:'usd'), but this page both renders fiat
  // amounts under settings.currencyInfo.symbol and does math on them against
  // user input entered in the display currency (fiat-mode division, Max fill,
  // balance checks), so convert once at the data layer rather than wrapping
  // every render site with <Currency>.
  const tokenDetails = useMemo(() => {
    if (!tokenDetailsUsdBasis) return tokenDetailsUsdBasis;
    let converted = convertTokenFiatToCurrency({
      tokenFiat: tokenDetailsUsdBasis,
      targetCurrency: settings.currencyInfo.id,
      currencyMap,
    });
    // If the basis still differs from the display currency (rate map not
    // hydrated yet), zero out the price so the page's existing "no usable
    // price" gates keep fiat mode unreachable, rather than silently doing
    // math on USD numbers under the display-currency symbol. Untagged
    // (pre-migration) data is already in the display currency and passes.
    if (converted.currency && converted.currency !== settings.currencyInfo.id) {
      converted = { ...converted, price: 0 };
    }
    // Derive balanceParsed here rather than mutating the memo result during
    // render.
    if (isNil(converted.balanceParsed)) {
      converted = {
        ...converted,
        balanceParsed: new BigNumber(converted.balance)
          .shiftedBy(converted.info.decimals * -1)
          .toFixed(),
      };
    }
    return converted;
  }, [tokenDetailsUsdBasis, settings.currencyInfo.id, currencyMap]);

  // Balance can change elsewhere (incoming transfer, a tx the user just sent, a
  // push notification) while the user stays on this amount page. Polling and
  // revalidateOnFocus cover the slow / return-to-page paths; subscribing to the
  // balance-refresh events makes the displayed available balance update within
  // seconds of those changes too. The input value is intentionally left
  // untouched here — only the available balance display and the validation
  // react to the new balance.
  useEffect(() => {
    const refresh = () => {
      void refreshTokenDetails({ alwaysSetState: true });
    };
    appEventBus.on(EAppEventBusNames.RefreshTokenList, refresh);
    appEventBus.on(EAppEventBusNames.LocalPendingTxConfirmed, refresh);
    appEventBus.on(EAppEventBusNames.AccountDataUpdate, refresh);
    return () => {
      appEventBus.off(EAppEventBusNames.RefreshTokenList, refresh);
      appEventBus.off(EAppEventBusNames.LocalPendingTxConfirmed, refresh);
      appEventBus.off(EAppEventBusNames.AccountDataUpdate, refresh);
    };
  }, [refreshTokenDetails]);

  const [lnUnit, setLnUnit] = useState<ELightningUnit>(ELightningUnit.SATS);

  const isLightningNetwork = useMemo(
    () => networkUtils.isLightningNetworkByNetworkId(networkId),
    [networkId],
  );
  const enableAllowListValidation = !isLightningNetwork;
  const [sendMode, setSendMode] = useState<ESendMode>(ESendMode.PUBLIC);
  const hasOpenedPrivateSendGuideRef = useRef(false);
  const trackedPrivateSendQuoteKeysRef = useRef(new Set<string>());
  const trackedPrivateSendValueDropQuoteKeysRef = useRef(new Set<string>());
  const shouldUsePrivateSendQuoteCollapse = sendMode === ESendMode.PRIVATE;
  const [
    isPrivateSendQuoteDetailsExpanded,
    setIsPrivateSendQuoteDetailsExpanded,
  ] = useState(false);
  const [privateSendProviderSelection, setPrivateSendProviderSelection] =
    useState<IPrivateSendProviderSelection>();

  const privateSendToken = useMemo(
    () => convertTokenToSwapToken({ networkId, tokenDetails }),
    [networkId, tokenDetails],
  );
  // Token details are refreshed when the amount page regains focus. Keep the
  // quote input stable across those balance/price updates so returning from
  // the provider selector does not issue a duplicate quote request for the
  // same token identity.
  const privateSendQuoteTokenNetworkId = privateSendToken?.networkId;
  const privateSendQuoteTokenContractAddress =
    privateSendToken?.contractAddress;
  const privateSendQuoteTokenIsNative = privateSendToken?.isNative;
  const privateSendQuoteTokenSymbol = privateSendToken?.symbol;
  const privateSendQuoteTokenDecimals = privateSendToken?.decimals;
  const privateSendQuoteTokenName = privateSendToken?.name;
  const privateSendQuoteTokenLogoURI = privateSendToken?.logoURI;
  const privateSendQuoteToken = useMemo(() => {
    if (
      !privateSendQuoteTokenNetworkId ||
      !privateSendQuoteTokenSymbol ||
      privateSendQuoteTokenDecimals === undefined ||
      (!privateSendQuoteTokenIsNative && !privateSendQuoteTokenContractAddress)
    ) {
      return undefined;
    }
    return {
      networkId: privateSendQuoteTokenNetworkId,
      contractAddress: privateSendQuoteTokenContractAddress ?? '',
      isNative: privateSendQuoteTokenIsNative,
      symbol: privateSendQuoteTokenSymbol,
      decimals: privateSendQuoteTokenDecimals,
      name: privateSendQuoteTokenName,
      logoURI: privateSendQuoteTokenLogoURI,
    };
  }, [
    privateSendQuoteTokenContractAddress,
    privateSendQuoteTokenDecimals,
    privateSendQuoteTokenIsNative,
    privateSendQuoteTokenLogoURI,
    privateSendQuoteTokenName,
    privateSendQuoteTokenNetworkId,
    privateSendQuoteTokenSymbol,
  ]);
  const isPrivateSendNativeToken =
    sendMode === ESendMode.PRIVATE && privateSendToken?.isNative === true;
  const privateSendNativeTokenNetworkId = isPrivateSendNativeToken
    ? privateSendToken.networkId
    : undefined;
  const {
    result: privateSendNativeTokenConfig,
    isLoading: isPrivateSendNativeTokenConfigLoading,
  } = usePromiseResult<ISwapNativeTokenConfig | undefined>(
    async () => {
      if (!privateSendNativeTokenNetworkId) {
        return undefined;
      }
      return backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
        networkId: privateSendNativeTokenNetworkId,
        throwOnError: true,
      });
    },
    [privateSendNativeTokenNetworkId],
    {
      watchLoading: true,
      undefinedResultIfError: true,
      undefinedResultIfReRun: true,
    },
  );
  const isPrivateSendNativeTokenConfigReady =
    !isPrivateSendNativeToken ||
    privateSendNativeTokenConfig?.networkId === privateSendNativeTokenNetworkId;
  const sendSwapTargetToken = useMemo(
    () =>
      privateSendToken ??
      convertBaseTokenToSwapToken({
        networkId,
        tokenInfo,
      }),
    [networkId, privateSendToken, tokenInfo],
  );
  const sendSwapFromToken = useMemo(
    () =>
      getSendSwapDefaultFromToken({
        networkId,
        targetToken: sendSwapTargetToken,
      }),
    [networkId, sendSwapTargetToken],
  );

  const { result: isPrivateSendSupported = false } = usePromiseResult(
    async () => {
      if (
        starknetPrivacyKind ||
        isNFT ||
        isLightningNetwork ||
        !tokenInfo ||
        !account?.address ||
        !currentAccountId
      ) {
        return false;
      }
      try {
        // Keyed identically to the recipient-page prefetch, so this resolves
        // from the ServiceSwap memo cache (or joins the in-flight request)
        // instead of chaining behind the token-details fetch above.
        return await backgroundApiProxy.serviceSwap.checkTokenPrivateSendSupported(
          {
            networkId,
            contractAddress: tokenInfo.address,
            accountAddress: account.address,
            accountId: currentAccountId,
          },
        );
      } catch {
        return false;
      }
    },
    [
      account?.address,
      currentAccountId,
      isLightningNetwork,
      isNFT,
      networkId,
      starknetPrivacyKind,
      tokenInfo,
    ],
    { watchLoading: true, alwaysSetState: true },
  );

  // A private send pays a swap provider, never the Binance deposit address.
  const showPrivateSendModeSwitch =
    isPrivateSendSupported && !isNFT && !binanceDeposit && !starknetPrivacyKind;
  const privateSendRegion = usePrivacyRegionCheck(
    showPrivateSendModeSwitch && sendMode === ESendMode.PRIVATE,
  );
  const {
    allowedCheckId: privateSendAllowedRegionCheckId,
    checkBeforeAction: checkPrivateSendRegionBeforeAction,
    getPendingCheck: getPendingPrivateSendRegionCheck,
    isActionAllowed: isPrivateSendRegionActionAllowed,
    isBlocked: isPrivateSendRegionBlocked,
    status: privateSendRegionStatus,
  } = privateSendRegion;
  const hasAllowedPrivateSendRegion =
    privateSendAllowedRegionCheckId !== undefined;
  const privateSendAllowedRegionCheckIdRef = useRef(
    privateSendAllowedRegionCheckId,
  );
  privateSendAllowedRegionCheckIdRef.current = privateSendAllowedRegionCheckId;

  useEffect(() => {
    if (!showPrivateSendModeSwitch && sendMode === ESendMode.PRIVATE) {
      setIsMaxSend((currentIsMaxSend) =>
        getMaxSendStateAfterModeChange({
          isMaxSend: currentIsMaxSend,
          isCurrentModePrivate: true,
          isNextModePrivate: false,
        }),
      );
      setSendMode(ESendMode.PUBLIC);
    }
  }, [sendMode, showPrivateSendModeSwitch]);

  useEffect(() => {
    if (!shouldUsePrivateSendQuoteCollapse) {
      setIsPrivateSendQuoteDetailsExpanded(false);
    }
  }, [shouldUsePrivateSendQuoteCollapse]);

  const currencySymbol = settings.currencyInfo.symbol;
  const tokenSymbol = useMemo(() => {
    if (isNFT) return nft?.metadata?.name ?? '';
    if (isLightningNetwork && lnUnit === ELightningUnit.BTC) return 'BTC';
    if (isLightningNetwork && lnUnit === ELightningUnit.SATS) return 'sats';
    return tokenInfo?.symbol ?? '';
  }, [
    isNFT,
    isLightningNetwork,
    lnUnit,
    tokenInfo?.symbol,
    nft?.metadata?.name,
  ]);

  const currentSelectedUtxoInfo = useMemo(() => {
    if (
      selectedUTXOs &&
      selectedUTXOs.networkId === networkId &&
      selectedUTXOs.accountId === currentAccountId &&
      selectedUTXOs.selectedUtxoKeys.length > 0
    ) {
      return {
        keys: selectedUTXOs.selectedUtxoKeys,
        totalValue: selectedUTXOs.selectedUtxoTotalValue,
        strategy: selectedUTXOs.utxoSelectionStrategy,
      };
    }
    return undefined;
  }, [selectedUTXOs, networkId, currentAccountId]);

  // Coin-control subtotal in token units, threaded to the confirm page via
  // transferPayload so its balance checks run against what the tx can
  // actually spend (find-address claimed UTXOs are excluded from the
  // account-level balance the confirm page fetches).
  const selectedUtxoTotalAmount = useMemo(() => {
    if (currentSelectedUtxoInfo?.totalValue && tokenDetails?.info) {
      return new BigNumber(
        chainValueUtils.convertTokenChainValueToAmount({
          value: currentSelectedUtxoInfo.totalValue,
          token: tokenDetails.info,
        }),
      ).toFixed();
    }
    return undefined;
  }, [currentSelectedUtxoInfo?.totalValue, tokenDetails?.info]);

  // Scaled-UI (rebase) token multiplier shared by every display-basis leaf
  // (maxBalance, the fiat-overflow rewrite) and the display->raw submit
  // conversion. A scaled-UI multiplier is a Token-2022 / jetton feature and
  // can never legitimately appear on a native coin, so native resolves to
  // undefined here; guarding once at the source keeps multiply and divide
  // symmetric — a hypothetical bad server value on a native coin must not
  // inflate the display while the submit conversion refuses to divide.
  const rebaseMultiplier = useMemo(
    () =>
      tokenDetails && !tokenDetails.info.isNative
        ? tokenRebaseUtils.pickBalanceMultiplier(tokenDetails)
        : undefined,
    [tokenDetails],
  );

  const {
    pools: sendPools,
    selectedPool: selectedSendPool,
    selectPool: selectSendPool,
    isReady: isSendPoolReady,
    isPrivacyPaused,
    isBalanceUnavailable: isSendPoolBalanceUnavailable,
    reload: reloadSendPools,
  } = useLocalWalletSendPool({
    enabled: !isNFT && (vaultSettings?.localWallet?.pools.length ?? 0) > 1,
    accountId: currentAccountId,
    networkId,
    recipientAddress,
    initialPool:
      currentAccountId === accountId ? localWalletSourcePool : undefined,
    poolDescriptors: vaultSettings?.localWallet?.pools,
  });
  const hasLocalWallet = !isNFT && !!vaultSettings?.localWallet;
  const sendSourcePool = selectedSendPool?.key;
  const { isWaitingForSync, statusText: sendSyncStatusText } =
    useLocalWalletSendReadiness({
      enabled: hasLocalWallet,
      networkId,
      accountId: currentAccountId,
      sourcePool: sendSourcePool,
    });
  useLocalWalletSendPrewarm({
    enabled: isRouteFocused && hasLocalWallet,
    networkId,
    accountId: currentAccountId,
    sourcePool: sendSourcePool,
    toAddress: recipientAddress,
    isWaitingForSync,
  });
  // Funds a view-only scan cannot prove unspent are not spendable until the
  // password confirms them, so ask before the amount, not after it fails.
  useEffect(() => {
    if (!hasLocalWallet || !currentAccountId) return;
    void backgroundApiProxy.servicePrivacyChain
      .maybeVerifyLocalWalletOnSend({ networkId, accountId: currentAccountId })
      .catch(() => undefined);
  }, [hasLocalWallet, networkId, currentAccountId]);
  const sourcePoolSpendableParsed = isSendPoolReady
    ? selectedSendPool?.spendableParsed
    : '0';

  const { result: pqDevice } = usePromiseResult(async () => {
    if (
      networkId !== PQ_SEPOLIA_NETWORK_ID ||
      !accountUtils.isHwWallet({ walletId })
    )
      return undefined;
    const device = await backgroundApiProxy.serviceAccount.getWalletDeviceSafe({
      walletId,
    });
    return { walletId, pro2: device?.deviceType === EDeviceType.Pro2 };
  }, [networkId, walletId]);
  const pqWalletId = pqDevice?.pro2 ? pqDevice.walletId : undefined;
  const resolvingPQDevice =
    platformEnv.isDesktop &&
    networkId === PQ_SEPOLIA_NETWORK_ID &&
    accountUtils.isHwWallet({ walletId }) &&
    tokenDetails?.info.address?.toLowerCase() ===
      getPqDemoPresetDeployment(
        PQ_SEPOLIA_CHAIN_ID,
      )?.tokenAddress?.toLowerCase() &&
    pqDevice?.walletId !== walletId;
  const pqLimit = useMemo(() => {
    if (
      !walletId ||
      walletId !== pqWalletId ||
      networkId !== PQ_SEPOLIA_NETWORK_ID ||
      isNFT ||
      !tokenDetails ||
      sendMode !== ESendMode.PUBLIC ||
      txMessage
    )
      return undefined;
    const preset = getPqDemoPresetDeployment(PQ_SEPOLIA_CHAIN_ID);
    if (tokenDetails.info.isNative) {
      return recipientAddress?.toLowerCase() ===
        preset?.relayerAddress?.toLowerCase()
        ? undefined
        : PQ_ETH_LIMIT;
    }
    return tokenDetails.info.address?.toLowerCase() ===
      preset?.tokenAddress?.toLowerCase()
      ? PQ_MUSDC_LIMIT
      : undefined;
  }, [
    walletId,
    pqWalletId,
    networkId,
    isNFT,
    tokenDetails,
    sendMode,
    txMessage,
    recipientAddress,
  ]);

  const pqDualSign = Boolean(
    platformEnv.isDesktop &&
    pqLimit &&
    tokenDetails &&
    !tokenDetails.info.isNative,
  );
  const maxBalance = useMemo(() => {
    if (pqLimit) return pqLimit;
    if (usesPrivateBalance) return privateAvailable ?? '0';
    if (!tokenDetails) return '0';
    // `??` (not `||`) so a genuine "0" subtotal is kept, not replaced by the
    // account balance.
    const balance =
      selectedUtxoTotalAmount ??
      sourcePoolSpendableParsed ??
      tokenDetails.balanceParsed;

    // Lightning balanceParsed is already in sats (decimals=0)
    if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
      return chainValueUtils.convertSatsToBtc(balance);
    }

    // Scaled-UI (rebase) tokens: show the multiplied display balance. UTXO
    // subtotals and Lightning never belong to such tokens, so applying
    // unconditionally is a no-op for every other chain.
    return (
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: balance,
        balanceMultiplier: rebaseMultiplier,
      }) ?? balance
    );
  }, [
    pqLimit,
    privateAvailable,
    usesPrivateBalance,
    selectedUtxoTotalAmount,
    sourcePoolSpendableParsed,
    isLightningNetwork,
    lnUnit,
    tokenDetails,
    rebaseMultiplier,
  ]);

  const maxBalanceFiat = useMemo(() => {
    if (!tokenDetails) return '0';
    // Backend may report "--" for an unknown price, which parses to NaN. Guard
    // the multiplication so an unknown price cannot produce a NaN fiat amount.
    const priceBN = new BigNumber(tokenDetails.price ?? 0);
    const spendable =
      pqLimit || usesPrivateBalance
        ? maxBalance
        : (selectedUtxoTotalAmount ?? sourcePoolSpendableParsed);
    if (
      spendable !== undefined &&
      priceBN.isFinite() &&
      priceBN.isGreaterThan(0)
    ) {
      return new BigNumber(spendable).times(priceBN).toFixed();
    }
    if (
      pqLimit ||
      usesPrivateBalance ||
      sourcePoolSpendableParsed !== undefined
    )
      return '0';
    return tokenDetails.fiatValue ?? '0';
  }, [
    tokenDetails,
    selectedUtxoTotalAmount,
    sourcePoolSpendableParsed,
    usesPrivateBalance,
    pqLimit,
    maxBalance,
  ]);

  const privateSendMaxTokenAmount = useMemo(() => {
    if (!isPrivateSendNativeToken || !isPrivateSendNativeTokenConfigReady) {
      return undefined;
    }
    return calcPrivateSendNativeTokenMaxAmount({
      balance: maxBalance,
      reserveGas: privateSendNativeTokenConfig?.reserveGas,
      decimals: privateSendToken?.decimals,
    });
  }, [
    isPrivateSendNativeToken,
    isPrivateSendNativeTokenConfigReady,
    maxBalance,
    privateSendNativeTokenConfig?.reserveGas,
    privateSendToken?.decimals,
  ]);

  const privateSendMaxInputAmount = useMemo(() => {
    if (privateSendMaxTokenAmount === undefined) {
      return undefined;
    }
    if (!isUseFiat) {
      return privateSendMaxTokenAmount;
    }
    const priceBN = new BigNumber(tokenDetails?.price ?? '');
    if (!priceBN.isFinite() || priceBN.lte(0)) {
      return undefined;
    }
    return new BigNumber(privateSendMaxTokenAmount)
      .multipliedBy(priceBN)
      .toFixed();
  }, [isUseFiat, privateSendMaxTokenAmount, tokenDetails?.price]);

  const linkedAmount = useMemo(() => {
    const amountBN = new BigNumber(amount || 0);
    // For Lightning in BTC mode, the input is in BTC but price is per-sat.
    // Convert BTC→sats first to match the price unit.
    const amountForPrice =
      isLightningNetwork && lnUnit === ELightningUnit.BTC
        ? new BigNumber(chainValueUtils.convertBtcToSats(amountBN.toFixed()))
        : amountBN;

    // Backend returns "--" (and 0) for "no price"; new BigNumber("--") is NaN.
    // Treat any non-finite / non-positive price as unusable so neither the
    // fiat→token division nor the token→fiat multiplication can yield NaN.
    const price = new BigNumber(tokenDetails?.price ?? 0);
    const hasPrice = price.isFinite() && price.isGreaterThan(0);

    if (isUseFiat) {
      if (!hasPrice) {
        return { originalAmount: '0', linkedAmount: '0' };
      }
      // fiat / pricePerSat = sats. Convert to BTC if lnUnit is BTC.
      let originalAmt = floorFiatDerivedTokenAmount({
        amount: amountBN.dividedBy(price),
        isLightningNetwork,
        decimals: tokenDetails?.info.decimals,
      });
      if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
        originalAmt = new BigNumber(
          chainValueUtils.convertSatsToBtc(originalAmt.toFixed()),
        );
      }
      return {
        originalAmount: originalAmt.toFixed(),
        linkedAmount: amountBN.toFixed(),
      };
    }
    if (!hasPrice) {
      return { originalAmount: amountBN.toFixed(), linkedAmount: '0' };
    }
    const linkedAmountValue = amountForPrice.multipliedBy(price);
    return {
      originalAmount: amountBN.toFixed(),
      linkedAmount: linkedAmountValue.toFixed(),
    };
  }, [
    amount,
    isLightningNetwork,
    isUseFiat,
    lnUnit,
    tokenDetails?.info.decimals,
    tokenDetails?.price,
  ]);

  // Usable price gate for the fiat/token toggle. Defined here (before the
  // toggle handler) so handleToggleFiatMode can guard on it. Backend may send
  // "--" for an unknown price, which parses to NaN downstream.
  const hasUsablePrice = useMemo(() => {
    // Match the finite + positive check used by linkedAmount / maxBalanceFiat so
    // the three "is the price usable" gates can't drift apart. "--" parses to
    // NaN (non-finite), so it is correctly treated as unusable.
    const priceBN = new BigNumber(tokenDetails?.price ?? 0);
    return priceBN.isFinite() && priceBN.isGreaterThan(0);
  }, [tokenDetails?.price]);

  const privateSendAmount = useMemo(
    () => (isUseFiat ? linkedAmount.originalAmount : amount),
    [amount, isUseFiat, linkedAmount.originalAmount],
  );
  const privateSendAmountBN = useMemo(
    () => new BigNumber(privateSendAmount || 0),
    [privateSendAmount],
  );
  const shouldApplyPrivateSendNativeMax = isPrivateSendNativeToken && isMaxSend;
  const isPrivateSendNativeMaxAmountReady = useMemo(() => {
    if (!shouldApplyPrivateSendNativeMax) {
      return true;
    }
    if (
      !isPrivateSendNativeTokenConfigReady ||
      privateSendMaxTokenAmount === undefined ||
      privateSendAmountBN.isNaN()
    ) {
      return false;
    }
    return privateSendAmountBN.lte(privateSendMaxTokenAmount);
  }, [
    isPrivateSendNativeTokenConfigReady,
    privateSendAmountBN,
    privateSendMaxTokenAmount,
    shouldApplyPrivateSendNativeMax,
  ]);

  useEffect(() => {
    if (
      !shouldApplyPrivateSendNativeMax ||
      privateSendMaxInputAmount === undefined ||
      privateSendMaxTokenAmount === undefined ||
      privateSendAmountBN.lte(privateSendMaxTokenAmount)
    ) {
      return;
    }
    form.setValue('amount', privateSendMaxInputAmount, {
      shouldValidate: true,
    });
  }, [
    form,
    privateSendAmountBN,
    privateSendMaxInputAmount,
    privateSendMaxTokenAmount,
    shouldApplyPrivateSendNativeMax,
  ]);
  const {
    result: privateSendQuoteRecipientResult,
    isLoading: isPrivateSendRecipientResolving,
  } = usePromiseResult<IPrivateSendQuoteRecipientResult | undefined>(
    async () => {
      if (
        starknetPrivacyKind ||
        sendMode !== ESendMode.PRIVATE ||
        !recipientAddress ||
        !currentAccountId
      ) {
        return undefined;
      }

      try {
        const queryResult =
          await backgroundApiProxy.serviceAccountProfile.queryAddress({
            networkId,
            accountId: currentAccountId,
            address: recipientAddress,
            enableAddressBook: true,
            enableAddressContract: true,
            enableVerifySendFundToSelf: true,
            enableWalletName: true,
            enableAllowListValidation,
            ignoreSimilarAddressInAddressBook: true,
            enableCheckSimilarAddressInAddressBook: false,
            tokenAddress: badgeQueryTokenAddress,
          });

        const validationStatus = queryResult.validStatus ?? 'unknown';
        if (validationStatus !== 'valid') {
          return {
            inputAddress: recipientAddress,
            errorTranslationId: ETranslations.send_recipient_invalid,
          };
        }

        return {
          inputAddress: recipientAddress,
          recipientAddress:
            queryResult.resolveAddress ??
            queryResult.validAddress ??
            recipientAddress,
        };
      } catch {
        return {
          inputAddress: recipientAddress,
          errorTranslationId: ETranslations.global_network_error,
        };
      }
    },
    [
      badgeQueryTokenAddress,
      currentAccountId,
      enableAllowListValidation,
      networkId,
      recipientAddress,
      sendMode,
      starknetPrivacyKind,
    ],
    { watchLoading: true, alwaysSetState: true, debounced: 300 },
  );
  const privateSendQuoteRecipientAddress =
    privateSendQuoteRecipientResult?.inputAddress === recipientAddress
      ? privateSendQuoteRecipientResult.recipientAddress
      : undefined;
  const privateSendQuoteRecipientErrorTranslationId =
    privateSendQuoteRecipientResult?.inputAddress === recipientAddress
      ? privateSendQuoteRecipientResult.errorTranslationId
      : undefined;
  const hasPrivateSendQuoteRequestInput = useMemo(
    () =>
      sendMode === ESendMode.PRIVATE &&
      showPrivateSendModeSwitch &&
      !!privateSendQuoteToken &&
      !!account?.address &&
      !!recipientAddress &&
      isPrivateSendNativeMaxAmountReady &&
      !privateSendAmountBN.isNaN() &&
      privateSendAmountBN.isGreaterThan(0),
    [
      account?.address,
      isPrivateSendNativeMaxAmountReady,
      showPrivateSendModeSwitch,
      privateSendAmountBN,
      privateSendQuoteToken,
      recipientAddress,
      sendMode,
    ],
  );
  const canFetchPrivateSendQuote =
    hasPrivateSendQuoteRequestInput &&
    hasAllowedPrivateSendRegion &&
    !isPrivateSendRecipientResolving &&
    !!privateSendQuoteRecipientAddress;
  const [privateSendQuoteRefreshNonce, setPrivateSendQuoteRefreshNonce] =
    useState(0);
  const privateSendQuoteScopeKey = useMemo(
    () =>
      buildPrivateSendQuoteScopeKey({
        accountId: currentAccountId,
        accountAddress: account?.address,
        recipientAddress: privateSendQuoteRecipientAddress,
        token: privateSendToken,
        amount: privateSendAmount,
        sendMode,
      }),
    [
      account?.address,
      currentAccountId,
      privateSendAmount,
      privateSendQuoteRecipientAddress,
      privateSendToken,
      sendMode,
    ],
  );
  const privateSendQuoteRequestKey = useMemo(
    () =>
      `${privateSendQuoteScopeKey}:${privateSendAllowedRegionCheckId ?? ''}:${privateSendQuoteRefreshNonce}`,
    [
      privateSendAllowedRegionCheckId,
      privateSendQuoteRefreshNonce,
      privateSendQuoteScopeKey,
    ],
  );

  const {
    result: privateSendQuoteResult,
    isLoading: isPrivateSendQuoteLoading,
  } = usePromiseResult<IPrivateSendQuoteResult | undefined>(
    async () => {
      if (
        sendMode !== ESendMode.PRIVATE ||
        !hasAllowedPrivateSendRegion ||
        !isPrivateSendSupported ||
        !privateSendQuoteToken ||
        !account?.address ||
        !privateSendQuoteRecipientAddress
      ) {
        return undefined;
      }
      const amountBN = new BigNumber(privateSendAmount || 0);
      if (amountBN.isNaN() || amountBN.isLessThanOrEqualTo(0)) {
        return undefined;
      }
      const scopeKey = privateSendQuoteRequestKey;
      try {
        const { quotes, quoteError } = await fetchPrivateSendQuotesEvents({
          request: {
            fromToken: privateSendQuoteToken,
            toToken: privateSendQuoteToken,
            fromTokenAmount: amountBN.toFixed(),
            userAddress: account.address,
            receivingAddress: privateSendQuoteRecipientAddress,
            accountId: currentAccountId,
          },
          quoteError: intl.formatMessage({
            id: ETranslations.global_network_error,
          }),
        });
        if (quoteError) {
          return {
            selectedQuote: undefined,
            quotes,
            scopeKey,
            quoteError,
          };
        }
        const selectedQuote = selectPrivateSendQuote(
          quotes,
          amountBN.toFixed(),
        );

        return {
          selectedQuote,
          quotes,
          scopeKey,
        };
      } catch {
        return {
          selectedQuote: undefined,
          quotes: [],
          scopeKey,
          quoteError: intl.formatMessage({
            id: ETranslations.global_network_error,
          }),
        };
      }
    },
    [
      account?.address,
      currentAccountId,
      hasAllowedPrivateSendRegion,
      isPrivateSendSupported,
      privateSendAmount,
      privateSendQuoteToken,
      privateSendQuoteRequestKey,
      privateSendQuoteRecipientAddress,
      sendMode,
      intl,
    ],
    { watchLoading: true, alwaysSetState: true, debounced: 500 },
  );
  useEffect(() => {
    if (!canFetchPrivateSendQuote) {
      void cancelPrivateSendQuoteEvents();
    }
    return () => {
      void cancelPrivateSendQuoteEvents();
    };
  }, [canFetchPrivateSendQuote]);
  const isPrivateSendQuoteScopeMatched =
    hasAllowedPrivateSendRegion &&
    !!privateSendQuoteResult &&
    privateSendQuoteResult.scopeKey === privateSendQuoteRequestKey;
  const scopedPrivateSendQuoteResult = isPrivateSendQuoteScopeMatched
    ? privateSendQuoteResult
    : undefined;
  const isPrivateSendQuoteRefreshing =
    hasAllowedPrivateSendRegion &&
    hasPrivateSendQuoteRequestInput &&
    (isPrivateSendRecipientResolving ||
      isPrivateSendQuoteLoading ||
      (canFetchPrivateSendQuote && !isPrivateSendQuoteScopeMatched));
  const privateSendQuote = useMemo(() => {
    const quotes = scopedPrivateSendQuoteResult?.quotes ?? [];
    const selectedQuote =
      privateSendProviderSelection?.scopeKey === privateSendQuoteScopeKey
        ? quotes.find(
            (quote) =>
              quote.info.provider === privateSendProviderSelection.provider &&
              quote.info.providerName ===
                privateSendProviderSelection.providerName &&
              isSwapQuoteAvailable(quote, privateSendAmount),
          )
        : undefined;
    return selectedQuote ?? scopedPrivateSendQuoteResult?.selectedQuote;
  }, [
    privateSendProviderSelection,
    privateSendAmount,
    privateSendQuoteScopeKey,
    scopedPrivateSendQuoteResult,
  ]);
  const privateSendQuoteStateRef = useRef({
    requestKey: privateSendQuoteRequestKey,
    scopeKey: privateSendQuoteScopeKey,
    quotes: scopedPrivateSendQuoteResult?.quotes ?? [],
    selectedQuote: privateSendQuote,
    fromToken: privateSendToken,
    fromTokenAmount: privateSendAmount,
    currencySymbol: settings.currencyInfo.symbol,
    sendMode,
    isRefreshing: isPrivateSendQuoteRefreshing,
    isSubmitting,
  });
  privateSendQuoteStateRef.current = {
    requestKey: privateSendQuoteRequestKey,
    scopeKey: privateSendQuoteScopeKey,
    quotes: scopedPrivateSendQuoteResult?.quotes ?? [],
    selectedQuote: privateSendQuote,
    fromToken: privateSendToken,
    fromTokenAmount: privateSendAmount,
    currencySymbol: settings.currencyInfo.symbol,
    sendMode,
    isRefreshing: isPrivateSendQuoteRefreshing,
    isSubmitting,
  };
  useEffect(() => {
    if (
      sendMode !== ESendMode.PRIVATE ||
      !scopedPrivateSendQuoteResult ||
      !privateSendToken
    ) {
      return;
    }
    const quoteMessage =
      scopedPrivateSendQuoteResult.quoteError ??
      scopedPrivateSendQuoteResult.selectedQuote?.errorMessage;
    const isQuoteUsable = isSwapQuoteAvailable(
      privateSendQuote,
      privateSendAmount,
    );
    const status = isQuoteUsable && !quoteMessage ? 'success' : 'failed';
    const message =
      quoteMessage ??
      (status === 'failed'
        ? intl.formatMessage({
            id: ETranslations.swap_page_alert_no_provider_supports_trade,
          })
        : undefined);
    const analyticsKey = buildPrivateSendQuoteAnalyticsKey({
      scopeKey: scopedPrivateSendQuoteResult.scopeKey,
      quote: privateSendQuote,
      status,
      message,
    });
    if (trackedPrivateSendQuoteKeysRef.current.has(analyticsKey)) {
      return;
    }
    trackedPrivateSendQuoteKeysRef.current.add(analyticsKey);
    defaultLogger.transaction.send.sendPrivateQuote({
      status,
      provider: getPrivateSendQuoteProvider(privateSendQuote),
      network: privateSendToken.networkId,
      tokenSymbol: privateSendToken.symbol,
      receivedTokenSymbol:
        privateSendQuote?.toTokenInfo?.symbol ?? privateSendToken.symbol,
      sendAmount: privateSendQuote?.fromAmount ?? privateSendAmount,
      estimatedReceived: privateSendQuote?.toAmount,
      arrivalEta: getPrivateSendQuoteArrivalEta(privateSendQuote),
      message,
    });
  }, [
    intl,
    privateSendAmount,
    privateSendQuote,
    privateSendToken,
    scopedPrivateSendQuoteResult,
    sendMode,
  ]);
  const refreshPrivateSendQuote = useCallback(() => {
    if (
      !canFetchPrivateSendQuote ||
      isPrivateSendQuoteRefreshing ||
      isSubmitting
    ) {
      return;
    }
    setPrivateSendQuoteRefreshNonce((nonce) => nonce + 1);
  }, [canFetchPrivateSendQuote, isPrivateSendQuoteRefreshing, isSubmitting]);

  const privateSendQuoteError = useMemo(() => {
    if (sendMode !== ESendMode.PRIVATE) return undefined;
    const amountBN = new BigNumber(privateSendAmount || 0);
    if (amountBN.isNaN() || amountBN.isLessThanOrEqualTo(0)) return undefined;
    if (isPrivateSendRecipientResolving) return undefined;
    if (privateSendQuoteRecipientErrorTranslationId) {
      return intl.formatMessage({
        id: privateSendQuoteRecipientErrorTranslationId,
      });
    }
    if (isPrivateSendQuoteLoading) return undefined;
    if (!isPrivateSendQuoteScopeMatched) return undefined;
    if (scopedPrivateSendQuoteResult?.quoteError) {
      return scopedPrivateSendQuoteResult.quoteError;
    }
    const limitMessage = getSwapQuoteLimitMessage({
      intl,
      limit: privateSendQuote?.limit,
      fromTokenAmount: privateSendAmount,
      fromTokenSymbol: privateSendToken?.symbol,
    });
    if (limitMessage) return limitMessage;
    if (privateSendQuote?.errorMessage) return privateSendQuote.errorMessage;
    if (!isSwapQuoteAvailable(privateSendQuote, privateSendAmount)) {
      return intl.formatMessage({
        id: ETranslations.swap_page_alert_no_provider_supports_trade,
      });
    }
    return undefined;
  }, [
    intl,
    isPrivateSendRecipientResolving,
    isPrivateSendQuoteLoading,
    isPrivateSendQuoteScopeMatched,
    privateSendAmount,
    privateSendQuote,
    privateSendToken?.symbol,
    privateSendQuoteRecipientErrorTranslationId,
    scopedPrivateSendQuoteResult?.quoteError,
    sendMode,
  ]);

  // Set from `isInAppKeypad` further down, for the effect below that needs it
  const isInAppKeypadRef = useRef(false);
  const handleToggleFiatMode = useCallback(() => {
    // No usable price → the fiat conversion is NaN. Refuse to ENTER fiat mode
    // so NaN is never written into the input. Exiting fiat mode stays allowed:
    // polling can drop the price mid-session while the user sits in fiat mode,
    // and without this escape hatch they'd be locked there until the price
    // recovers. The exit path is NaN-safe — `linkedAmount.originalAmount`
    // collapses to '0' when the price is unusable.
    if (!hasUsablePrice && !isUseFiat) return;
    // When currently in fiat mode (isUseFiat=true), switching to token mode -> use originalAmount
    // When currently in token mode (isUseFiat=false), switching to fiat mode -> use linkedAmount
    let amountValue = isUseFiat
      ? linkedAmount.originalAmount
      : linkedAmount.linkedAmount;
    // Truncate decimal places when switching back to crypto mode
    if (isUseFiat && amountValue) {
      // Lightning BTC mode: originalAmount is in BTC, use BTC decimals (8)
      // Lightning native decimals is 0 (sats), which would truncate BTC values to 0
      let decimals = tokenDetails?.info.decimals ?? 8;
      if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
        decimals = chainValueUtils.getLightningAmountDecimals({
          lnUnit,
          decimals,
        });
      }
      const valueBN = new BigNumber(amountValue);
      if (!valueBN.isNaN() && (valueBN.decimalPlaces() ?? 0) > decimals) {
        amountValue = valueBN.toFixed(decimals, BigNumber.ROUND_FLOOR);
      }
    }
    resetSelection();
    setIsUseFiat((prev) => !prev);
    // Don't validate here — the validator closes over the stale isUseFiat
    // value, causing false min-amount errors (OK-52679). A useEffect below
    // re-triggers validation after isUseFiat state has propagated.
    // An empty amount stays empty: `linkedAmount` treats '' as 0 on both
    // sides, and writing that '0' back would re-seed the literal text that
    // makes the next keystroke flash as "01" on native.
    form.setValue('amount', amount ? amountValue : '');
  }, [
    resetSelection,
    amount,
    form,
    hasUsablePrice,
    isLightningNetwork,
    isUseFiat,
    linkedAmount.linkedAmount,
    linkedAmount.originalAmount,
    lnUnit,
    tokenDetails?.info.decimals,
  ]);

  // Re-validate amount after isUseFiat state propagates so the validator
  // reads the correct mode. Fixes false min-amount errors on toggle (OK-52679).
  const isUseFiatRef = useRef(isUseFiat);
  useEffect(() => {
    if (isUseFiatRef.current !== isUseFiat) {
      isUseFiatRef.current = isUseFiat;
      // An empty amount has nothing to re-validate;
      // the `required` error row would shift the amount up (as OK-63409)
      if (isInAppKeypadRef.current && !form.getValues('amount')) return;
      void form.trigger('amount');
    }
  }, [isUseFiat, form]);

  const sendModeRef = useRef(sendMode);
  useEffect(() => {
    if (sendModeRef.current !== sendMode) {
      sendModeRef.current = sendMode;
      // An empty amount has nothing mode-specific to re-validate. Running the
      // `required` rule here only surfaces the deferred (blank) hint row under
      // the input, which grows the centered amount block and shifts it up on
      // the very first tab toggle (OK-63409). Leave the field state as-is.
      if (!form.getValues('amount')) return;
      form.clearErrors('amount');
      void form.trigger('amount');
    }
  }, [form, sendMode]);

  const isIntegerAmount = useMemo(() => {
    if (!isUseFiat && isLightningNetwork && lnUnit === ELightningUnit.SATS) {
      return true;
    }
    return false;
  }, [isLightningNetwork, isUseFiat, lnUnit]);

  const tokenMinAmount = useMemo(() => {
    const decimals = tokenDetails?.info.decimals;
    if (decimals === undefined || Number.isNaN(decimals)) {
      return undefined;
    }
    return new BigNumber(1).shiftedBy(-decimals).toFixed();
  }, [tokenDetails?.info.decimals]);

  // A Binance deposit below Binance's minimum may never be credited, so that
  // minimum is shown and enforced like the chain's own.
  // Binance can raise its minimum while the session lasts; the check before
  // signing hands the latest one back.
  const [binanceDepositLatestMinAmount, setBinanceDepositLatestMinAmount] =
    useState<string>();
  const binanceDepositMinAmount = isLightningNetwork
    ? undefined
    : getPositiveAmount(
        binanceDepositLatestMinAmount ?? binanceDeposit?.minAmount,
      );
  const tokenMinTransferAmount = useMemo(() => {
    const isNative = tokenDetails?.info.isNative;
    const chainMinTransferAmount = isNative
      ? (vaultSettings?.nativeMinTransferAmount ??
        vaultSettings?.minTransferAmount ??
        '0')
      : (vaultSettings?.minTransferAmount ?? '0');
    return binanceDepositMinAmount
      ? BigNumber.max(chainMinTransferAmount, binanceDepositMinAmount).toFixed()
      : chainMinTransferAmount;
  }, [
    binanceDepositMinAmount,
    tokenDetails?.info.isNative,
    vaultSettings?.minTransferAmount,
    vaultSettings?.nativeMinTransferAmount,
  ]);

  const privateSendProviderMinAmount = useMemo(() => {
    if (sendMode !== ESendMode.PRIVATE) return undefined;
    return getPositiveAmount(privateSendQuote?.limit?.min);
  }, [privateSendQuote?.limit?.min, sendMode]);

  const chainEffectiveMinAmount = useMemo(() => {
    if (tokenMinAmount === undefined) return undefined;
    return BigNumber.max(tokenMinAmount, tokenMinTransferAmount).toFixed();
  }, [tokenMinAmount, tokenMinTransferAmount]);

  const isPrivateSendMinAmountHintReady =
    sendMode !== ESendMode.PRIVATE ||
    (!!privateSendQuote &&
      !!scopedPrivateSendQuoteResult &&
      isPrivateSendQuoteScopeMatched &&
      !isPrivateSendQuoteLoading &&
      !isPrivateSendRecipientResolving);

  const validationEffectiveMinAmount =
    sendMode === ESendMode.PRIVATE ? tokenMinAmount : chainEffectiveMinAmount;

  const displayEffectiveMinAmount =
    sendMode === ESendMode.PRIVATE
      ? privateSendProviderMinAmount
      : chainEffectiveMinAmount;

  const minAmountHint = useMemo(() => {
    if (!tokenSymbol || displayEffectiveMinAmount === undefined) {
      return undefined;
    }
    if (!isPrivateSendMinAmountHintReady) return undefined;
    // Only show the hint when the active send mode enforces a meaningful
    // minimum. Private Send gets this from the provider quote, not the
    // ordinary chain-level minimum used by normal Send.
    const shouldShowMinAmountHint =
      sendMode === ESendMode.PRIVATE
        ? !!privateSendProviderMinAmount
        : new BigNumber(tokenMinTransferAmount).isGreaterThan(0);
    if (!shouldShowMinAmountHint) {
      return undefined;
    }
    // Lightning BTC unit displays the min converted from sats.
    const displayMinAmount =
      isLightningNetwork && lnUnit === ELightningUnit.BTC
        ? chainValueUtils.convertSatsToBtc(displayEffectiveMinAmount)
        : displayEffectiveMinAmount;
    return intl.formatMessage(
      { id: ETranslations.send_error_minimum_amount },
      { amount: displayMinAmount, token: tokenSymbol },
    );
  }, [
    displayEffectiveMinAmount,
    intl,
    isPrivateSendMinAmountHintReady,
    isLightningNetwork,
    lnUnit,
    privateSendProviderMinAmount,
    sendMode,
    tokenMinTransferAmount,
    tokenSymbol,
  ]);

  const isPrivateSendAmountBelowMin = useMemo(() => {
    if (
      sendMode !== ESendMode.PRIVATE ||
      !isPrivateSendMinAmountHintReady ||
      displayEffectiveMinAmount === undefined ||
      privateSendAmountBN.isNaN() ||
      privateSendAmountBN.isLessThanOrEqualTo(0)
    ) {
      return false;
    }
    const displayEffectiveMinAmountBN = new BigNumber(
      displayEffectiveMinAmount,
    );
    return (
      displayEffectiveMinAmountBN.isGreaterThan(0) &&
      privateSendAmountBN.isLessThan(displayEffectiveMinAmountBN)
    );
  }, [
    displayEffectiveMinAmount,
    isPrivateSendMinAmountHintReady,
    privateSendAmountBN,
    sendMode,
  ]);

  // Scaled-UI (rebase) tokens: `displayAmount` is the multiplied display
  // amount, but ITransferInfo.amount carries the raw parsed amount. The
  // conversion (full-send threshold detection + truncating division) lives
  // in tokenRebaseUtils.convertDisplayAmountToRawAmount so it stays
  // unit-testable; it is shared by the submit path and the form validator
  // so the amount that gets validated is exactly the amount that gets sent.
  const convertDisplayAmountToRawAmount = useCallback(
    (displayAmount: string): { rawAmount: string; isFullSend: boolean } => {
      if (isNFT || !tokenDetails) {
        return { rawAmount: displayAmount, isFullSend: false };
      }
      return tokenRebaseUtils.convertDisplayAmountToRawAmount({
        displayAmount,
        balanceParsed: tokenDetails.balanceParsed,
        balanceMultiplier: rebaseMultiplier,
        decimals: tokenDetails.info.decimals,
      });
    },
    [isNFT, tokenDetails, rebaseMultiplier],
  );

  const handleValidateTokenAmount = useCallback(
    async (value: string): Promise<string | undefined> => {
      if (!value) {
        return intl.formatMessage({
          id: ETranslations.send_amount_invalid,
        });
      }

      const amountBN = new BigNumber(value);
      if (amountBN.isNaN() || amountBN.isNegative()) {
        return intl.formatMessage({
          id: ETranslations.send_amount_invalid,
        });
      }

      if (privateSendQuoteError) {
        return privateSendQuoteError;
      }

      const priceBN = new BigNumber(tokenDetails?.price ?? 0);
      // Mirror the flooring applied in `linkedAmount` so the value validated
      // here matches the value submitted to the vault. Without this, fiat
      // mode could pass min/balance checks against the raw fiat/price result
      // while the user actually sends a smaller, floored value.
      const tokenAmountBN =
        isUseFiat && priceBN.isGreaterThan(0)
          ? floorFiatDerivedTokenAmount({
              amount: amountBN.dividedBy(priceBN),
              isLightningNetwork,
              decimals: tokenDetails?.info.decimals,
            })
          : amountBN;

      if (starknetPrivacyKind) {
        if (isUseFiat && (!priceBN.isFinite() || !priceBN.gt(0))) {
          return intl.formatMessage({
            id: ETranslations.wallet_price_unavailable,
          });
        }
        const errorKey = getStarknetPrivacyAmountError({
          amount: tokenAmountBN.toFixed(),
          balance:
            isPrivateBalanceUnavailable || balanceAccountId !== currentAccountId
              ? undefined
              : maxBalance,
          decimals: tokenDetails?.info.decimals,
        });
        return errorKey
          ? intl.formatMessage(
              { id: errorKey },
              { decimals: tokenDetails?.info.decimals ?? 0 },
            )
          : undefined;
      }

      // For Lightning, normalize amount to sats for validation
      // (minTransferAmount and backend validation expect sats)
      // In fiat mode, tokenAmountBN = fiat/pricePerSat = already sats, skip conversion.
      // In token mode with BTC unit, convert BTC→sats.
      // In token mode with SATS unit, already sats.
      let amountBNForValidation = tokenAmountBN;
      if (isLightningNetwork && !isUseFiat) {
        amountBNForValidation =
          lnUnit === ELightningUnit.BTC
            ? new BigNumber(
                chainValueUtils.convertBtcToSats(tokenAmountBN.toFixed()),
              )
            : tokenAmountBN; // already in sats
      }

      // Block flow if token decimals is missing — server must return explicit decimals
      if (validationEffectiveMinAmount === undefined) {
        return intl.formatMessage({
          id: ETranslations.send_amount_invalid,
        });
      }

      const isNative = tokenDetails?.info.isNative;

      // Display min amount in the current unit (BTC or sats for Lightning)
      const displayMinAmount =
        isLightningNetwork && lnUnit === ELightningUnit.BTC
          ? chainValueUtils.convertSatsToBtc(validationEffectiveMinAmount)
          : validationEffectiveMinAmount;

      // A zero amount is left to the other checks, except for a Binance
      // deposit, where it is below the deposit minimum like any small amount.
      if (
        !isUseFiat &&
        !new BigNumber(validationEffectiveMinAmount).isZero() &&
        amountBNForValidation.isLessThan(validationEffectiveMinAmount) &&
        (!amountBNForValidation.isZero() || !!binanceDepositMinAmount)
      ) {
        return intl.formatMessage(
          { id: ETranslations.send_error_minimum_amount },
          { amount: displayMinAmount, token: tokenSymbol },
        );
      }

      if (
        isUseFiat &&
        priceBN.isGreaterThan(0) &&
        !new BigNumber(validationEffectiveMinAmount).isZero() &&
        tokenAmountBN.isLessThan(validationEffectiveMinAmount) &&
        (!tokenAmountBN.isZero() || !!binanceDepositMinAmount)
      ) {
        return intl.formatMessage(
          { id: ETranslations.send_error_minimum_amount },
          { amount: displayMinAmount, token: tokenSymbol },
        );
      }

      // A positive fiat input that floors to 0 token (sub-sat on Lightning,
      // or sub-decimal on other chains) would otherwise slip past the min
      // check above (which excludes isZero) and the native-only zero guard
      // below, letting the user submit a 0-amount transfer.
      if (
        isUseFiat &&
        priceBN.isGreaterThan(0) &&
        tokenAmountBN.isZero() &&
        !amountBN.isZero()
      ) {
        return intl.formatMessage({
          id: ETranslations.send_amount_too_small,
        });
      }

      // Scaled-UI (rebase) tokens: the checks above ran on the display-basis
      // amount, but the transfer carries display ÷ multiplier truncated
      // (ROUND_DOWN) at token decimals. An input at the minimal display unit
      // (e.g. 0.00000001 with multiplier 1.1) passes the display-basis min
      // check yet divides to a raw 0, which would build — and pay fees for —
      // a zero-amount transfer. Reject it here with the exact conversion the
      // submit path uses. Full sends are exempt: they bypass the division and
      // a zero raw balance is the insufficient-balance path's concern.
      if (
        !isNFT &&
        !tokenAmountBN.isZero() &&
        tokenRebaseUtils.isValidBalanceMultiplier(rebaseMultiplier)
      ) {
        try {
          const { rawAmount, isFullSend } = convertDisplayAmountToRawAmount(
            tokenAmountBN.toFixed(),
          );
          if (!isFullSend && new BigNumber(rawAmount).isZero()) {
            return intl.formatMessage({
              id: ETranslations.send_amount_too_small,
            });
          }
        } catch {
          // removeBalanceMultiplier fails closed on invalid token decimals;
          // surface it as an invalid amount instead of an unhandled rejection.
          return intl.formatMessage({
            id: ETranslations.send_amount_invalid,
          });
        }
      }

      // Zero native token transfer prevention
      if (
        !isNFT &&
        isNative &&
        tokenAmountBN.isZero() &&
        !vaultSettings?.transferZeroNativeTokenEnabled
      ) {
        return intl.formatMessage({
          id: ETranslations.send_cannot_send_amount_zero,
        });
      }

      // Vault-specific validation
      try {
        // For Lightning, amountBNForValidation is always in sats.
        // balanceParsed is also in sats (decimals=0). Use it directly
        // instead of maxBalance which may be in BTC when lnUnit=BTC.
        const validationBalance = isLightningNetwork
          ? (tokenDetails?.balanceParsed ?? '0')
          : maxBalance;
        await backgroundApiProxy.serviceValidator.validateSendAmount({
          accountId: currentAccountId,
          networkId,
          amount: amountBNForValidation.toFixed(),
          tokenBalance: validationBalance,
          to: recipientAddress ?? '',
          isNative,
        });
      } catch (e) {
        return (e as Error).message;
      }

      return undefined;
    },
    [
      intl,
      isLightningNetwork,
      lnUnit,
      validationEffectiveMinAmount,
      starknetPrivacyKind,
      isPrivateBalanceUnavailable,
      balanceAccountId,
      tokenDetails?.balanceParsed,
      tokenDetails?.info.decimals,
      tokenDetails?.info.isNative,
      tokenDetails?.price,
      vaultSettings?.transferZeroNativeTokenEnabled,
      isUseFiat,
      isNFT,
      tokenSymbol,
      privateSendQuoteError,
      currentAccountId,
      networkId,
      maxBalance,
      recipientAddress,
      rebaseMultiplier,
      convertDisplayAmountToRawAmount,
      binanceDepositMinAmount,
    ],
  );

  useEffect(() => {
    if (
      sendMode !== ESendMode.PRIVATE ||
      !isPositivePrivateSendAmount(privateSendAmount)
    ) {
      return;
    }
    void form.trigger('amount');
  }, [
    form,
    privateSendAmount,
    privateSendQuoteError,
    sendMode,
    validationEffectiveMinAmount,
  ]);

  // Balance just refreshed in the background (polling / events). Re-run the
  // field validator so the vault-level checks (gas-aware insufficient balance)
  // and form.isValid stay in sync with the new balance — the button-level
  // isInsufficientBalance memo updates on its own, but the form validator
  // otherwise only re-runs on user input. The trigger effect above covers
  // PRIVATE mode only. `maxBalance` / `balanceParsed` are stable strings, so
  // this only fires when the balance value actually changes, not on every poll.
  useEffect(() => {
    if (!form.getValues('amount')) return;
    void form.trigger('amount');
  }, [form, maxBalance, tokenDetails?.balanceParsed]);

  // The check before signing found a higher Binance minimum: the amount the
  // user comes back to is held against it right away.
  useEffect(() => {
    if (!binanceDepositLatestMinAmount || !form.getValues('amount')) return;
    void form.trigger('amount');
  }, [binanceDepositLatestMinAmount, form]);

  // Check if balance is insufficient (show on button instead of form error)
  const isInsufficientBalance = useMemo(() => {
    if (!amount || amount === '0' || isPrivateBalanceUnavailable) return false;
    const valueBN = new BigNumber(amount);
    if (valueBN.isNaN() || valueBN.isNegative()) return false;

    if (isUseFiat) {
      // No usable price → fiat can't convert to a sendable amount; block.
      if (!hasUsablePrice) {
        return true;
      }
      // Judge on the floored token amount actually submitted (same basis as
      // validation and the sibling comparison), not the raw fiat value — they
      // disagree at the sub-unit boundary. Both `originalAmount` and
      // `maxBalance` follow the same unit (incl. Lightning: sats when
      // lnUnit=SATS, BTC when lnUnit=BTC), so the comparison is unit-consistent.
      return new BigNumber(linkedAmount.originalAmount).isGreaterThan(
        maxBalance,
      );
    }
    const balance = new BigNumber(maxBalance);
    return valueBN.isGreaterThan(balance);
  }, [
    amount,
    isUseFiat,
    hasUsablePrice,
    isPrivateBalanceUnavailable,
    linkedAmount.originalAmount,
    maxBalance,
  ]);

  // Skip the `tokenInfo.address` truthiness check: for chains where
  // `vaultSettings.isNativeTokenContractAddressEmpty` is true (e.g. BTC), the
  // native token's contract address is the empty string — auto-switch must
  // still apply.
  const autoSwitchEnabled =
    !!vaultSettings?.mergeDeriveAssetsEnabled &&
    !isNFT &&
    !isLightningNetwork &&
    // Intentionally NOT gated on `hasUsablePrice` in fiat mode. The 0-balance
    // entry-case (land on an empty deriveType → switch to a funded sibling) is
    // price-independent and is the primary path this feature targets — on an
    // empty-balance BTC format `fetchTokensDetails()` returns [], so price is
    // missing exactly when we most need the switch. The amount-driven cascade
    // still can't misfire without a price: `linkedAmount.originalAmount` (fed
    // in as the token amount) collapses to '0' when price is 0, and a 0 amount
    // self-skips the cascade (it only runs the entry-case).
    // With coin control the user has hand-picked UTXOs and `maxBalance` is
    // the selected-UTXO subtotal, not the account balance — a subset
    // shortfall must not trigger a switch that also discards their selection.
    !currentSelectedUtxoInfo &&
    !!account?.indexedAccountId &&
    !!tokenInfo &&
    !accountUtils.isOthersWallet({ walletId });

  const { fetch: fetchSiblingBalances } = useSiblingDeriveBalances({
    networkId,
    indexedAccountId: account?.indexedAccountId ?? '',
    tokenAddress: tokenInfo?.address ?? '',
  });

  const performAutoSwitchToAccount = useCallback(
    (target: ISiblingDeriveBalance) => {
      setCurrentAccountId(target.accountId);
      sendConfirmActions.current.clearSelectedUTXOs();
    },
    [sendConfirmActions],
  );

  // Auto-switch compares against sibling token balances, so feed token units:
  // the converted originalAmount in fiat mode, the raw amount in token mode.
  const autoSwitchAmount = isUseFiat ? linkedAmount.originalAmount : amount;

  const {
    autoSwitchInfo,
    dismissAutoSwitchInfo,
    pulseSignal,
    allFormatsInsufficient,
  } = useAutoSwitchDeriveType({
    amount: autoSwitchAmount,
    // Raw form input + display mode, used only as the manual-switch lock basis.
    // The lock must release on a real user edit but NOT when the token-priced
    // `autoSwitchAmount` shifts on its own (async price load, account switch) —
    // so it compares the untouched input, not the derived value.
    userInputAmount: amount,
    isUseFiat,
    isInsufficientBalance,
    enabled: autoSwitchEnabled,
    currentAccountId,
    currentDeriveType: deriveType,
    currentDeriveInfo: deriveInfo,
    // True only when the balance query has settled *for the current account*.
    // `balanceAccountId` is the account the token query actually ran for; after
    // an auto-switch it lags `currentAccountId` by one or more renders, and
    // acting on that stale balance would switch again off an account we never
    // measured. We intentionally do NOT require `tokenDetails` here: a genuinely
    // empty address format makes `fetchTokensDetails` return [], so
    // `tokenDetails` is undefined while the balance is fully known to be 0
    // (`maxBalance` maps the absent detail to '0'). Gating on `!!tokenDetails`
    // would leave that — the primary auto-switch case — permanently "unloaded".
    isCurrentBalanceLoaded:
      !isLoadingAssets && balanceAccountId === currentAccountId,
    currentMaxBalance: maxBalance,
    fetchSiblings: fetchSiblingBalances,
    performSwitch: performAutoSwitchToAccount,
  });

  // Buy button support for insufficient balance
  const showReviewControl = useReviewControl();
  const { result: isBuySupported } = useSupportToken(
    networkId,
    tokenInfo?.address ?? '',
    'buy',
  );
  const isWatchingWallet = useMemo(
    () => accountUtils.isWatchingAccount({ accountId: currentAccountId }),
    [currentAccountId],
  );
  const showBuyButton = useMemo(
    () =>
      !pqLimit &&
      !starknetPrivacyKind &&
      isInsufficientBalance &&
      !isNFT &&
      showReviewControl &&
      isBuySupported &&
      !(isWatchingWallet && !platformEnv.isDev),
    [
      pqLimit,
      starknetPrivacyKind,
      isInsufficientBalance,
      isNFT,
      showReviewControl,
      isBuySupported,
      isWatchingWallet,
    ],
  );
  const showSwapButton = useMemo(
    () =>
      !pqLimit &&
      !starknetPrivacyKind &&
      isInsufficientBalance &&
      !isNFT &&
      showReviewControl &&
      !!sendSwapTargetToken &&
      !!sendSwapFromToken &&
      !(isWatchingWallet && !platformEnv.isDev),
    [
      pqLimit,
      starknetPrivacyKind,
      isInsufficientBalance,
      isNFT,
      showReviewControl,
      sendSwapTargetToken,
      sendSwapFromToken,
      isWatchingWallet,
    ],
  );
  const [isBuyLoading, setIsBuyLoading] = useState(false);
  const handleBuyToken = useCallback(async () => {
    setIsBuyLoading(true);
    try {
      if (
        await tryOpenHeadlessBuy({
          networkId,
          tokenAddress: tokenInfo?.address ?? '',
          accountId: currentAccountId,
          entryFrom: EHeadlessBuyEntry.SendInsufficientBalance,
        })
      ) {
        return;
      }
      const { url } =
        await backgroundApiProxy.serviceFiatCrypto.generateWidgetUrl({
          networkId,
          tokenAddress: tokenInfo?.address ?? '',
          accountId: currentAccountId,
          type: 'buy',
        });
      if (url) {
        if (platformEnv.isDesktop || platformEnv.isNative) {
          openFiatCryptoUrl(url);
        } else {
          openUrlExternal(url);
        }
      }
    } finally {
      setIsBuyLoading(false);
    }
  }, [networkId, tokenInfo?.address, currentAccountId]);
  const handleSwapToken = useCallback(() => {
    if (!sendSwapTargetToken) return;
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapMainLand,
      params: {
        importNetworkId: networkId,
        importDeriveType: deriveType,
        importFromToken: sendSwapFromToken,
        importToToken: sendSwapTargetToken,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.WALLET_TAB,
      },
    });
  }, [
    deriveType,
    navigation,
    networkId,
    sendSwapFromToken,
    sendSwapTargetToken,
  ]);

  const onSelectPercentageStage = useCallback(
    (stage: number) => {
      if (!canUseMax) return;
      if (stage === 100 && isPrivateSendNativeToken) {
        if (privateSendMaxInputAmount === undefined) {
          return;
        }
        form.setValue('amount', privateSendMaxInputAmount, {
          shouldValidate: true,
        });
        setIsMaxSend(true);
        return;
      }
      const balance = isUseFiat ? maxBalanceFiat : maxBalance;
      let decimals = tokenDetails?.info.decimals;
      if (isUseFiat) {
        decimals = 6;
      } else if (isIntegerAmount) {
        decimals = 0;
      } else if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
        decimals = chainValueUtils.getLightningAmountDecimals({
          lnUnit,
          decimals: decimals ?? 8,
        });
      }
      const result = calcPercentBalance({
        balance,
        percent: stage,
        decimals,
        compactResult: true,
      });
      form.setValue('amount', result, { shouldValidate: true });
      setIsMaxSend(stage === 100 && !starknetPrivacyKind);
    },
    [
      canUseMax,
      starknetPrivacyKind,
      form,
      isIntegerAmount,
      isLightningNetwork,
      isPrivateSendNativeToken,
      isUseFiat,
      lnUnit,
      maxBalance,
      maxBalanceFiat,
      privateSendMaxInputAmount,
      tokenDetails?.info.decimals,
    ],
  );

  const displayCoinControlButton = useMemo(
    () => !!vaultSettings?.coinControlEnabled,
    [vaultSettings?.coinControlEnabled],
  );

  const normalizeAmountInputValue = useCallback(
    (rawValue: string) => {
      let inputValue = (rawValue ?? '').replace(/\s/g, '');

      if (inputValue.startsWith('.')) {
        inputValue = `0${inputValue}`;
      }

      if (
        inputValue.length > 1 &&
        inputValue.startsWith('0') &&
        !inputValue.startsWith('0.')
      ) {
        inputValue = inputValue.replace(/^0+/, '') || '0';
        if (inputValue.startsWith('.')) {
          inputValue = `0${inputValue}`;
        }
      }

      let filteredValue = inputValue.replace(/[^\d.]/g, '');
      const parts = filteredValue.split('.');
      if (parts.length > 2) {
        filteredValue = `${parts[0]}.${parts.slice(1).join('')}`;
      }
      inputValue = filteredValue;

      const hadUserInput = (rawValue ?? '').trim().length > 0;
      if (!inputValue && hadUserInput) {
        return '0';
      }
      // A fully cleared field stays empty so the placeholder draws the "0";
      // the integer branch below would otherwise turn '' into a literal '0'
      // (Lightning sats) and bring back the "01" first-keystroke flash.
      if (!inputValue) {
        return '';
      }

      const valueBN = new BigNumber(inputValue);
      if (valueBN.isNaN()) {
        return '0';
      }

      if (isIntegerAmount) {
        return valueBN.toFixed(0);
      }

      if (!isUseFiat) {
        let decimals = tokenDetails?.info.decimals ?? 8;
        if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
          decimals = chainValueUtils.getLightningAmountDecimals({
            lnUnit,
            decimals,
          });
        }

        const decimalPlaces = valueBN.decimalPlaces();
        if (decimalPlaces && decimalPlaces > decimals) {
          return valueBN.toFixed(decimals, BigNumber.ROUND_FLOOR);
        }
      }

      return inputValue;
    },
    [
      isIntegerAmount,
      isLightningNetwork,
      isUseFiat,
      lnUnit,
      tokenDetails?.info.decimals,
    ],
  );

  const handleAmountInputChange = useCallback(
    (e: { target: { name: string; value: string } }) => {
      setIsMaxSend(false);
      const rawInputValue = e.target?.value ?? '';
      const normalizedInputValue = normalizeAmountInputValue(rawInputValue);
      if (normalizedInputValue !== rawInputValue) {
        form.setValue('amount', normalizedInputValue);
      }
    },
    [form, normalizeAmountInputValue],
  );

  // Track if amount input is focused
  const [isAmountInputFocused, setIsAmountInputFocused] = useState(false);
  // The confirm page is pushed on top of this screen in the same modal, and on
  // desktop/web this screen stays mounted, so a window-level Enter listener
  // would keep firing under the confirm page and start a second submit for the
  // same key press. Only answer shortcuts while this screen is the active one.
  const isScreenFocused = useIsFocused();

  // Ref for AmountInput to trigger button focus
  const amountInputRef = useRef<IAutoSizeAmountInputRef>(null);

  const dismissAmountInputKeyboardBeforeOverlayOpen = useCallback(async () => {
    if (!platformEnv.isNative) return;
    amountInputRef.current?.blur();
    await Keyboard.dismissWithDelay(80);
  }, []);

  const openPrivateSendProviderSelector = useCallback(async () => {
    const stateAtOpen = privateSendQuoteStateRef.current;
    if (
      stateAtOpen.sendMode !== ESendMode.PRIVATE ||
      stateAtOpen.quotes.length <= 1 ||
      stateAtOpen.isRefreshing ||
      stateAtOpen.isSubmitting
    ) {
      return;
    }

    await dismissAmountInputKeyboardBeforeOverlayOpen();

    const currentState = privateSendQuoteStateRef.current;
    if (
      currentState.scopeKey !== stateAtOpen.scopeKey ||
      currentState.sendMode !== ESendMode.PRIVATE ||
      currentState.quotes.length <= 1 ||
      currentState.isRefreshing ||
      currentState.isSubmitting
    ) {
      return;
    }

    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapProviderSelect,
      params: {
        storeName: EJotaiContextStoreNames.swapModal,
        providerSelect: {
          quotes: currentState.quotes,
          fromToken: currentState.fromToken,
          toToken: currentState.fromToken,
          fromTokenAmount: currentState.fromTokenAmount,
          selectedQuote: currentState.selectedQuote,
          currencySymbol: currentState.currencySymbol,
          onSelectQuote: (quote) => {
            setPrivateSendProviderSelection({
              scopeKey: currentState.scopeKey,
              provider: quote.info.provider,
              providerName: quote.info.providerName,
            });
          },
        },
      },
    });
  }, [dismissAmountInputKeyboardBeforeOverlayOpen, navigation]);

  const handleCoinControlPress = useCallback(() => {
    void (async () => {
      await dismissAmountInputKeyboardBeforeOverlayOpen();
      navigation.pushModal(EModalRoutes.SendModal, {
        screen: EModalSendRoutes.CoinControl,
        params: {
          accountId: currentAccountId,
          networkId,
        },
      });
    })();
  }, [
    currentAccountId,
    dismissAmountInputKeyboardBeforeOverlayOpen,
    navigation,
    networkId,
  ]);

  // Ref to track submit disabled state for keyboard shortcuts
  const isSubmitDisabledRef = useRef(true);

  // iOS uses a native slide-from-right push for modal stack screens. Wait for
  // that transition to finish before focusing so the keyboard rises from the
  // bottom instead of entering sideways with the screen. Keep this initial
  // focus one-shot so returning from a child route does not reopen the iOS
  // keyboard.
  const hasAutoFocusedAmountInputRef = useRef(false);
  const hasStartedIOSAutoFocusRef = useRef(false);
  const reactNavigation = useNavigation();

  // Android (react-native-screens) detaches this screen while the confirm page
  // is on top, which drops the native focus, so it re-focuses on every route
  // focus. Web and desktop keep the previous once-only delayed auto-focus.
  useFocusEffect(
    useCallback(() => {
      if (platformEnv.isNativeIOS) {
        if (
          hasStartedIOSAutoFocusRef.current ||
          hasAutoFocusedAmountInputRef.current
        ) {
          return undefined;
        }
        hasStartedIOSAutoFocusRef.current = true;

        let isActive = true;
        let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
        let removeTransitionEndListener: (() => void) | undefined;

        const clearFocusSchedule = () => {
          if (fallbackTimer !== undefined) {
            clearTimeout(fallbackTimer);
            fallbackTimer = undefined;
          }
          removeTransitionEndListener?.();
          removeTransitionEndListener = undefined;
        };

        const focusIfNeeded = () => {
          const amountInput = amountInputRef.current;
          if (
            !isActive ||
            hasAutoFocusedAmountInputRef.current ||
            !reactNavigation.isFocused() ||
            !amountInput
          ) {
            return;
          }
          clearFocusSchedule();
          hasAutoFocusedAmountInputRef.current = true;
          amountInput.focus();
        };

        removeTransitionEndListener = reactNavigation.addListener(
          'transitionEnd' as any,
          (event) => {
            if (event.data?.closing === false) {
              focusIfNeeded();
            }
          },
        );

        // A cold lazy load can attach after transitionEnd. Keep the fallback
        // beyond the native push window and cancel it as soon as focus is lost.
        fallbackTimer = setTimeout(focusIfNeeded, IOS_AUTO_FOCUS_FALLBACK_MS);

        return () => {
          isActive = false;
          clearFocusSchedule();
        };
      }
      if (
        hasAutoFocusedAmountInputRef.current &&
        !platformEnv.isNativeAndroid
      ) {
        return undefined;
      }
      hasAutoFocusedAmountInputRef.current = true;
      const timer = setTimeout(() => {
        amountInputRef.current?.focus();
      }, 300);
      return () => clearTimeout(timer);
    }, [reactNavigation]),
  );

  // Blur the amount input and dismiss the IME before this screen is popped.
  // The input is a Nitro HybridView that, unlike RN's TextInput, does not hide
  // the keyboard when Android clears its focus during the exit transition; the
  // focus recovery then hands the still-visible keyboard to the next focusable
  // input in the window, so header back with the keyboard up left it open on
  // the previous page. Blurring alone is not guaranteed to hide the IME for
  // this input, so follow it with the global `Keyboard.dismiss()`
  // (KeyboardController) like the overlay-open path does. `beforeRemove` fires
  // while the native view is still alive; by the time the unmount cleanup runs
  // the ref is already detached.
  useEffect(() => {
    if (!platformEnv.isNative) {
      return undefined;
    }
    return reactNavigation.addListener('beforeRemove', () => {
      amountInputRef.current?.blur();
      Keyboard.dismiss();
    });
  }, [reactNavigation]);

  const handleAmountInputFocus = useCallback(() => {
    setIsAmountInputFocused(true);
    // The amount is typed on the keypad: Android would leave the message's
    // keyboard up in its place, iOS puts it away
    if (platformEnv.isNativeAndroid && isInAppKeypadRef.current) {
      hideKeyboardKeepingFocus();
    }
    // Auto-collapse quote details only on small screens where vertical space
    // is limited; large screens keep the expanded state while typing.
    if (shouldUsePrivateSendQuoteCollapse && !media.gtMd) {
      setIsPrivateSendQuoteDetailsExpanded(false);
    }
  }, [media.gtMd, shouldUsePrivateSendQuoteCollapse]);

  const handleAmountInputBlur = useCallback(() => {
    setIsAmountInputFocused(false);
  }, []);

  const currentSelectedUtxoKeys = currentSelectedUtxoInfo?.keys;
  const currentUtxoSelectionStrategy = currentSelectedUtxoInfo?.strategy;

  // Handle hex data for EVM chains
  const {
    isComposing: isTxMessageComposing,
    inputProps: txMessageCompositionInputProps,
    commitComposition: commitTxMessageComposition,
  } = useSendTxMessageComposition();
  const parsedTxMessage = useMemo(
    () =>
      parseSendTxMessage({
        message: txMessage,
        isHexOnly: recipientIsContract,
        isComposing: isTxMessageComposing,
      }),
    [isTxMessageComposing, recipientIsContract, txMessage],
  );
  const isHexTxMessage = parsedTxMessage.format === ESendTxMessageFormat.Hex;
  const isInvalidHexTxMessage =
    parsedTxMessage.format === ESendTxMessageFormat.InvalidHex;

  const displayTxMessageForm = useMemo(() => {
    if (starknetPrivacyKind || sendMode !== ESendMode.PUBLIC) return false;
    if (!tokenInfo?.isNative) return false;
    return settings.isCustomTxMessageEnabled && !!vaultSettings?.withTxMessage;
  }, [
    starknetPrivacyKind,
    sendMode,
    settings.isCustomTxMessageEnabled,
    tokenInfo?.isNative,
    vaultSettings?.withTxMessage,
  ]);

  const validateTxMessage = useCallback(
    (value: string) => {
      // The field stays mounted while hidden, and a hidden message is never
      // sent, so it must not keep the form invalid.
      if (!displayTxMessageForm) return true;
      const { format } = parseSendTxMessage({
        message: value,
        isHexOnly: recipientIsContract,
        isComposing: isTxMessageComposing,
      });
      if (format === ESendTxMessageFormat.InvalidHex) {
        return intl.formatMessage({
          id: ETranslations.message_signing_message_invalid_hex,
        });
      }
      return true;
    },
    [displayTxMessageForm, intl, isTxMessageComposing, recipientIsContract],
  );

  // The validator only re-runs on input. Re-check a typed message when the
  // field is hidden or shown again, so its error and form.isValid follow.
  const displayTxMessageFormRef = useRef(displayTxMessageForm);
  useEffect(() => {
    if (displayTxMessageFormRef.current === displayTxMessageForm) return;
    displayTxMessageFormRef.current = displayTxMessageForm;
    if (!form.getValues('txMessage')) return;
    void form.trigger('txMessage');
  }, [displayTxMessageForm, form]);
  // Likewise when the input gains or loses focus on iOS: a message that held a
  // U+2006 is read differently from then on.
  useEffect(() => {
    if (!form.getValues('txMessage')) return;
    void form.trigger('txMessage');
  }, [form, isTxMessageComposing]);

  const txMessageDescription = useMemo(() => {
    if (recipientIsContract) return '';
    if (!txMessage || isInvalidHexTxMessage) return '';
    return intl.formatMessage(
      { id: ETranslations.current_input_format__desc },
      {
        format: isHexTxMessage
          ? intl.formatMessage({ id: ETranslations.raw_data__title })
          : 'UTF-8',
      },
    );
  }, [
    intl,
    isHexTxMessage,
    isInvalidHexTxMessage,
    recipientIsContract,
    txMessage,
  ]);

  const getTxMessageViewActionLabel = useCallback(
    (isHex: boolean) =>
      intl.formatMessage(
        { id: ETranslations.view_format__action },
        {
          format: isHex
            ? 'UTF-8'
            : intl.formatMessage({ id: ETranslations.raw_data__title }),
        },
      ),
    [intl],
  );
  const txMessageViewActionLabel = txMessage
    ? getTxMessageViewActionLabel(isHexTxMessage)
    : '';

  const showTxMessageRawData = useCallback(() => {
    if (!txMessage) return;
    void (async () => {
      // Opening the dialog takes the focus from the input, which commits a
      // composing message. Show the committed one, read as Preview sends it.
      await commitTxMessageComposition(() => form.getValues('txMessage'));
      await dismissAmountInputKeyboardBeforeOverlayOpen();
      const committedTxMessage = parseSendTxMessage({
        message: form.getValues('txMessage'),
        isHexOnly: recipientIsContract,
      });
      Dialog.show({
        title: getTxMessageViewActionLabel(
          committedTxMessage.format === ESendTxMessageFormat.Hex,
        ),
        renderContent: (
          <ScrollView maxHeight="$96">
            <SizableText
              size="$bodyLg"
              color="$textSubdued"
              selectable
              style={
                platformEnv.isNative ? undefined : { wordBreak: 'break-all' }
              }
            >
              {getSendTxMessageOtherFormat(committedTxMessage)}
            </SizableText>
          </ScrollView>
        ),
        showCancelButton: false,
        onConfirmText: intl.formatMessage({ id: ETranslations.global_ok }),
      });
    })();
  }, [
    commitTxMessageComposition,
    dismissAmountInputKeyboardBeforeOverlayOpen,
    form,
    getTxMessageViewActionLabel,
    intl,
    recipientIsContract,
    txMessage,
  ]);

  const showTxMessageFaq = useCallback(() => {
    void (async () => {
      await dismissAmountInputKeyboardBeforeOverlayOpen();
      Dialog.show({
        title: intl.formatMessage({
          id: recipientIsContract
            ? ETranslations.global_hex_data_default
            : ETranslations.global_hex_data,
        }),
        icon: 'ConsoleOutline',
        description: intl.formatMessage({
          id: ETranslations.global_hex_data_faq_desc,
        }),
        showCancelButton: false,
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_ok,
        }),
      });
    })();
  }, [dismissAmountInputKeyboardBeforeOverlayOpen, intl, recipientIsContract]);

  const getRecipientValidateMessage = useCallback(
    (status?: Exclude<IAddressValidateStatus, 'valid'>) => {
      if (!status) return;
      const message: Record<
        Exclude<IAddressValidateStatus, 'valid'>,
        ETranslations
      > = {
        unknown: ETranslations.send_check_request_error,
        'prohibit-send-to-self': ETranslations.send_cannot_send_to_self,
        invalid: ETranslations.send_address_invalid,
        'address-not-allowlist': ETranslations.send_address_not_allowlist_error,
      };
      return message[status];
    },
    [],
  );

  const validateRecipientBeforeSubmit = useCallback(async () => {
    if (!recipientAddress) {
      return undefined;
    }

    const queryResult =
      await backgroundApiProxy.serviceAccountProfile.queryAddress({
        networkId,
        accountId: currentAccountId,
        address: recipientAddress,
        enableAddressBook: true,
        enableAddressContract: true,
        recipientOnlyBadges: Boolean(starknetPrivacyKind),
        enableVerifySendFundToSelf: true,
        enableWalletName: true,
        enableAllowListValidation,
        ignoreSimilarAddressInAddressBook: true,
        enableCheckSimilarAddressInAddressBook: true,
        tokenAddress: badgeQueryTokenAddress,
      });

    const validationStatus = queryResult.validStatus ?? 'unknown';
    if (validationStatus !== 'valid') {
      const translationId = getRecipientValidateMessage(validationStatus);
      throw new OneKeyLocalError({
        key: translationId,
        message: translationId
          ? intl.formatMessage({ id: translationId })
          : undefined,
      });
    }

    const resolvedRecipientAddress =
      queryResult.resolveAddress ??
      queryResult.validAddress ??
      recipientAddress;

    if (queryResult.similarAddress) {
      try {
        await showSimilarAddressDialog({
          similarAddress: queryResult.similarAddress,
          currentAddress: resolvedRecipientAddress,
        });
      } catch {
        return undefined;
      }
    }

    const { canProceed } = await confirmCexDepositIfUnsupported({
      intl,
      isNFT,
      networkId,
      tokenSymbol: tokenInfo?.symbol,
      networkName: network?.name,
      page: 'amount',
      cexSupportedInfo: queryResult.cexSupportedInfo,
      exchangeDisplayName: getCexDepositWarningFacts({
        exchangeLabel: queryResult.cexSupportedInfo?.cexLabel,
        addressBadges: queryResult.addressBadges,
      }).exchangeName,
      hasAcknowledgedWarning: hasAcknowledgedCexDepositWarning,
    });
    if (!canProceed) {
      return undefined;
    }

    return {
      recipientAddress: resolvedRecipientAddress,
      recipientIsContract:
        queryResult.isContract ?? recipientIsContract ?? false,
    };
  }, [
    badgeQueryTokenAddress,
    currentAccountId,
    enableAllowListValidation,
    getRecipientValidateMessage,
    hasAcknowledgedCexDepositWarning,
    intl,
    isNFT,
    network?.name,
    networkId,
    recipientAddress,
    recipientIsContract,
    starknetPrivacyKind,
    tokenInfo?.symbol,
  ]);

  const confirmPrivateSendValueDrop = useCallback(
    async (quote: IFetchQuoteResult) => {
      const valueDropPercent = getPrivateSendValueDropPercent(quote);
      if (
        typeof valueDropPercent === 'number' &&
        valueDropPercent < privateSendValueDropWarningPercent
      ) {
        return 'not-needed';
      }
      if (
        typeof valueDropPercent === 'number' &&
        valueDropPercent >= privateSendValueDropWarningPercent
      ) {
        const analyticsKey = buildPrivateSendQuoteAnalyticsKey({
          scopeKey: privateSendQuoteScopeKey,
          quote,
          status: 'success',
        });
        if (
          !trackedPrivateSendValueDropQuoteKeysRef.current.has(analyticsKey)
        ) {
          trackedPrivateSendValueDropQuoteKeysRef.current.add(analyticsKey);
          defaultLogger.transaction.send.sendPrivateValueDropWarning({
            dropPercent: valueDropPercent,
            provider: getPrivateSendQuoteProvider(quote),
            network: privateSendToken?.networkId,
            tokenSymbol: privateSendToken?.symbol,
            receivedTokenSymbol:
              quote.toTokenInfo?.symbol ?? privateSendToken?.symbol,
          });
        }
      }
      return new Promise<'confirmed' | 'cancelled'>((resolve) => {
        let settled = false;
        const settle = (confirmed: boolean) => {
          if (settled) return;
          settled = true;
          resolve(confirmed ? 'confirmed' : 'cancelled');
        };
        const dialog = Dialog.show({
          title: intl.formatMessage({
            id: ETranslations.private_send_high_value_drop_title,
          }),
          showFooter: false,
          trapFocus: true,
          dismissOnOverlayPress: false,
          onClose: () => settle(false),
          renderContent: (
            <PrivateSendValueDropWarningContent
              valueDropPercent={valueDropPercent}
              onConfirm={() => {
                settle(true);
                void dialog.close();
              }}
            />
          ),
        });
      });
    },
    [intl, privateSendQuoteScopeKey, privateSendToken],
  );

  onSubmitRef.current = useCallback(
    async () =>
      errorToastUtils.withErrorAutoToast(async () => {
        setIsSubmitting(true);
        try {
          if (!account || !isSendPoolReady) return;

          const isCurrent = () =>
            mounted.current &&
            currentSendIntent.current.accountId === currentAccountId &&
            currentSendIntent.current.amount === amount;

          if (starknetPrivacyKind) {
            const decimals = tokenDetails?.info.decimals;
            if (
              !tokenDetails ||
              network?.impl !== IMPL_STARKNET ||
              decimals === undefined ||
              currentAccountId !== accountId
            )
              return;
            const rawAmount = isUseFiat ? linkedAmount.originalAmount : amount;
            if (
              getStarknetPrivacyAmountError({
                amount: rawAmount,
                balance: maxBalance,
                decimals,
              })
            )
              return;

            const recipient =
              starknetPrivacyKind === 'transfer'
                ? (await validateRecipientBeforeSubmit())?.recipientAddress
                : recipientAddress;
            if (!recipient || !isCurrent()) return;

            await signatureConfirm.navigationToTxConfirm({
              transfersInfo: [
                {
                  from: account.address,
                  to: recipient,
                  tokenInfo: tokenDetails.info,
                  amount: rawAmount,
                  starknetPrivacyKind,
                },
              ],
              sameModal: true,
              isNavigationCurrent: isCurrent,
              onSuccess,
              onCancel,
              onFail,
            });
            return;
          }

          let realAmount = amount;

          const recipientValidation = await validateRecipientBeforeSubmit();
          if (!recipientValidation) {
            return;
          }

          // New funds must be verified, on the device or by unlocking, before a
          // send is built; explain first so neither asks unprompted.
          if (hasLocalWallet) {
            const unverified =
              await backgroundApiProxy.servicePrivacyChain.getLocalWalletVerifyAmount(
                { networkId, accountId: currentAccountId },
              );
            if (unverified) {
              await dismissAmountInputKeyboardBeforeOverlayOpen();
              const shouldVerify = await confirmLocalWalletVerify({
                intl,
                amount: `${unverified} ${network?.symbol ?? ''}`.trim(),
                onDevice: accountUtils.isHwAccount({
                  accountId: currentAccountId,
                }),
              });
              if (!shouldVerify) return;
              await backgroundApiProxy.servicePrivacyChain.verifyLocalWalletWithPassword(
                { networkId, accountId: currentAccountId },
              );
            }
          }

          const submitRecipientAddress = recipientValidation.recipientAddress;
          const submitRecipientIsContract =
            recipientValidation.recipientIsContract;

          if (isNFT) {
            realAmount = nftAmount;
          } else {
            realAmount = amount;

            if (isUseFiat) {
              if (
                new BigNumber(amount).isGreaterThan(
                  tokenDetails?.fiatValue ?? 0,
                )
              ) {
                // balanceParsed is in sats for Lightning. Convert to BTC
                // when lnUnit=BTC so the downstream convertBtcToSats is correct.
                const balance = tokenDetails?.balanceParsed ?? '0';
                realAmount =
                  isLightningNetwork && lnUnit === ELightningUnit.BTC
                    ? chainValueUtils.convertSatsToBtc(balance)
                    : (tokenRebaseUtils.applyBalanceMultiplier({
                        amount: balance,
                        balanceMultiplier: rebaseMultiplier,
                      }) ?? balance);
              } else {
                realAmount = linkedAmount.originalAmount;
              }
            }
          }

          if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
            realAmount = chainValueUtils.convertBtcToSats(realAmount);
          }

          const shouldUseTxMessage =
            sendMode === ESendMode.PUBLIC && displayTxMessageForm;
          // The checks above take time, and the message can be typed on
          // meanwhile: have it commit again, and read it only after that.
          if (
            shouldUseTxMessage &&
            !(await commitTxMessageComposition(() =>
              form.getValues('txMessage'),
            ))
          ) {
            return;
          }
          const txMessageValue = form.getValues('txMessage');
          let hexData = '';
          if (shouldUseTxMessage) {
            // Parse the submitted value against the recipient validated just
            // now; the render-time result may be for an older recipient state.
            const submitTxMessage = parseSendTxMessage({
              message: txMessageValue,
              isHexOnly: submitRecipientIsContract,
            });
            if (submitTxMessage.format === ESendTxMessageFormat.InvalidHex) {
              throw new OneKeyLocalError({
                key: ETranslations.message_signing_message_invalid_hex,
                message: intl.formatMessage({
                  id: ETranslations.message_signing_message_invalid_hex,
                }),
              });
            }
            hexData = submitTxMessage.hexData;
          }

          if (!isNFT && sendMode === ESendMode.PRIVATE) {
            const isPrivateSendIntentCurrent = () =>
              isCurrent() &&
              reactNavigation.isFocused() &&
              privateSendAllowedRegionCheckId !== undefined &&
              privateSendAllowedRegionCheckIdRef.current ===
                privateSendAllowedRegionCheckId &&
              privateSendQuoteStateRef.current.requestKey ===
                privateSendQuoteRequestKey &&
              privateSendQuoteStateRef.current.selectedQuote ===
                privateSendQuote;
            const isPrivateSendActionCurrent = () =>
              isPrivateSendIntentCurrent() &&
              isPrivateSendRegionActionAllowed(privateSendAllowedRegionCheckId);
            if (!isPrivateSendIntentCurrent()) return;
            if (
              !privateSendToken ||
              !isPrivateSendQuoteScopeMatched ||
              !isSwapQuoteAvailable(privateSendQuote, privateSendAmount) ||
              !tokenDetails
            ) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }
            // Scaled-UI (rebase) tokens are display-basis in this branch and
            // never reach the display->raw conversion below; fail closed
            // instead of silently over-sending by the multiplier if one ever
            // gets listed for private send. A multiplier of exactly 1 is a
            // no-op (raw == display) and must not block.
            if (tokenRebaseUtils.isScalingBalanceMultiplier(rebaseMultiplier)) {
              throw new OneKeyLocalError(
                'Private send does not support scaled-UI tokens',
              );
            }

            const submitPrivateSendQuoteScopeKey =
              buildPrivateSendQuoteScopeKey({
                accountId: currentAccountId,
                accountAddress: account.address,
                recipientAddress: submitRecipientAddress,
                token: privateSendToken,
                amount: privateSendAmount,
                sendMode,
              });
            if (submitPrivateSendQuoteScopeKey !== privateSendQuoteScopeKey) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }

            const privateSendFromAmount =
              privateSendQuote.fromAmount ?? realAmount;
            const privateSendToAmount = privateSendQuote.toAmount;

            if (
              (await checkPrivateSendRegionBeforeAction()) !== 'allowed' ||
              !isPrivateSendActionCurrent()
            ) {
              return;
            }

            const buildSwapRes =
              await backgroundApiProxy.serviceSwap.fetchBuildTx({
                fromToken: privateSendToken,
                toToken: privateSendToken,
                toTokenAmount: privateSendToAmount,
                fromTokenAmount: privateSendFromAmount,
                provider: privateSendQuote.info.provider,
                userAddress: account.address,
                receivingAddress: submitRecipientAddress,
                slippagePercentage: swapSlippageAutoValue,
                accountId: currentAccountId,
                quoteResultCtx: privateSendQuote.quoteResultCtx,
                protocol: EProtocolOfExchange.PRIVATE_SEND,
                kind: privateSendQuote.kind ?? ESwapQuoteKind.SELL,
                tradeSource: ESwapTradeSource.UNKNOWN,
              });

            const buildProvider = buildSwapRes?.result?.info?.provider;
            const buildProviderName = buildSwapRes?.result?.info?.providerName;
            if (
              (buildProvider &&
                buildProvider !== privateSendQuote.info.provider) ||
              (buildProviderName &&
                buildProviderName !== privateSendQuote.info.providerName)
            ) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }

            if (!buildSwapRes?.changellyOrder) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }
            const privateSendPayinAddress =
              buildSwapRes.changellyOrder.payinAddress;
            const privateSendPayinAmount =
              buildSwapRes.changellyOrder.amountExpectedFrom;
            const payinAddressStatus =
              privateSendPayinAddress &&
              (await backgroundApiProxy.serviceValidator.validateAddress({
                networkId: privateSendToken.networkId,
                address: privateSendPayinAddress,
              }));
            if (
              payinAddressStatus !== 'valid' ||
              !isPositivePrivateSendAmount(privateSendPayinAmount)
            ) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }
            const privateSendProviderOrderId =
              buildSwapRes.changellyOrder.orderId;
            const privateSendBackendOrderId = buildSwapRes.orderId;
            const privateSendRocketXOrderId = (
              buildSwapRes.ctx as IPrivateSendBuildCtx | undefined
            )?.rocketXOrderId;
            const normalizedPrivateSendRocketXOrderId =
              typeof privateSendRocketXOrderId === 'string' &&
              privateSendRocketXOrderId
                ? privateSendRocketXOrderId
                : undefined;
            if (
              !privateSendProviderOrderId ||
              !privateSendBackendOrderId ||
              (normalizedPrivateSendRocketXOrderId &&
                normalizedPrivateSendRocketXOrderId !==
                  privateSendProviderOrderId)
            ) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }
            const privateSendBuildToAmount =
              buildSwapRes.result.toAmount ?? privateSendToAmount;
            if (!isPositivePrivateSendAmount(privateSendBuildToAmount)) {
              throw new OneKeyLocalError(
                intl.formatMessage({
                  id: ETranslations.swap_page_alert_no_provider_supports_trade,
                }),
              );
            }

            const privateSendProviderInfo = {
              ...privateSendQuote.info,
              ...buildSwapRes.result.info,
              provider: buildProvider || privateSendQuote.info.provider,
              providerName:
                buildSwapRes.result.info.providerName ||
                privateSendQuote.info.providerName ||
                privateSendQuote.info.provider,
            };
            const normalizedBuildSwapRes = {
              ...buildSwapRes,
              ctx: {
                ...buildSwapRes.ctx,
                payinAddress: privateSendPayinAddress,
              },
              orderId: privateSendBackendOrderId,
              result: {
                ...buildSwapRes.result,
                fromAmount: privateSendPayinAmount,
                toAmount: privateSendBuildToAmount,
                protocol: EProtocolOfExchange.PRIVATE_SEND,
                info: privateSendProviderInfo,
                supportUrl:
                  buildSwapRes.result.supportUrl ?? privateSendHelpCenterUrl,
              },
            };
            const valueDropConfirmation = await confirmPrivateSendValueDrop(
              normalizedBuildSwapRes.result,
            );
            if (
              valueDropConfirmation === 'cancelled' ||
              !isPrivateSendIntentCurrent()
            ) {
              return;
            }
            const actionRegionCheck =
              valueDropConfirmation === 'confirmed'
                ? checkPrivateSendRegionBeforeAction()
                : getPendingPrivateSendRegionCheck();
            if (
              (actionRegionCheck && (await actionRegionCheck) !== 'allowed') ||
              !isPrivateSendActionCurrent()
            ) {
              return;
            }
            const privateSendOrderSendAmount =
              normalizedBuildSwapRes.result.fromAmount ?? privateSendFromAmount;
            const privateSendOrderEstimatedReceived =
              normalizedBuildSwapRes.result.toAmount ?? privateSendToAmount;
            defaultLogger.transaction.send.sendPrivateCreateOrder({
              walletType: wallet?.type,
              provider: privateSendProviderInfo.provider,
              network: privateSendToken.networkId,
              tokenSymbol: privateSendToken.symbol,
              receivedTokenSymbol:
                normalizedBuildSwapRes.result.toTokenInfo?.symbol ??
                privateSendToken.symbol,
              sendAmount: privateSendOrderSendAmount,
              sendValue: getPrivateSendSendValue({
                amount: privateSendOrderSendAmount,
                token: privateSendToken,
              }),
              estimatedReceived: privateSendOrderEstimatedReceived,
            });

            const transfersInfo: ITransferInfo[] = [
              {
                from: account.address,
                tokenInfo: tokenDetails.info,
                to: privateSendPayinAddress,
                amount: privateSendPayinAmount,
                memo: buildSwapRes.changellyOrder.payinExtraId,
                selectedUtxoKeys: currentSelectedUtxoKeys,
                utxoSelectionStrategy: currentUtxoSelectionStrategy,
              },
            ];
            const privateSendAmountToSend = privateSendPayinAmount;
            const privateSendOrderId = privateSendBackendOrderId;

            const swapInfo: ISwapTxInfo = {
              protocol: EProtocolOfExchange.PRIVATE_SEND,
              sender: {
                amount:
                  normalizedBuildSwapRes.result.fromAmount ??
                  privateSendFromAmount,
                token:
                  (normalizedBuildSwapRes.result.fromTokenInfo as ISwapToken) ??
                  privateSendToken,
                accountInfo: {
                  accountId: currentAccountId,
                  networkId: privateSendToken.networkId,
                },
              },
              receiver: {
                amount:
                  normalizedBuildSwapRes.result.toAmount ?? privateSendToAmount,
                token:
                  (normalizedBuildSwapRes.result.toTokenInfo as ISwapToken) ??
                  privateSendToken,
                accountInfo: {
                  accountId: currentAccountId,
                  networkId: privateSendToken.networkId,
                },
              },
              accountAddress: account.address,
              receivingAddress: submitRecipientAddress,
              swapBuildResData: normalizedBuildSwapRes,
            };

            const privateSendNetworkInfo = network
              ? {
                  name: network.name,
                  symbol: network.symbol,
                  logoURI: network.logoURI,
                  networkId: network.id,
                }
              : undefined;
            const addPrivateSendHistoryItem = async (
              data: ISendTxOnSuccessData[],
            ) => {
              const sentTx = data?.[0];
              const txId = data?.[0]?.signedTx?.txid;
              const created = Date.now();
              const swapHistoryItem: ISwapTxHistory = {
                protocol: EProtocolOfExchange.PRIVATE_SEND,
                status: ESwapTxHistoryStatus.PENDING,
                currency: settings.currencyInfo.symbol,
                currencyId: settings.currencyInfo.id,
                accountInfo: {
                  sender: {
                    accountId: currentAccountId,
                    networkId: privateSendToken.networkId,
                  },
                  receiver: {
                    accountId: currentAccountId,
                    networkId: privateSendToken.networkId,
                  },
                },
                baseInfo: {
                  toAmount:
                    normalizedBuildSwapRes.result.toAmount ??
                    privateSendToAmount,
                  fromAmount:
                    normalizedBuildSwapRes.result.fromAmount ??
                    privateSendFromAmount,
                  fromToken: swapInfo.sender.token,
                  toToken: swapInfo.receiver.token,
                  fromNetwork: privateSendNetworkInfo,
                  toNetwork: privateSendNetworkInfo,
                },
                txInfo: {
                  txId,
                  useOrderId: !!privateSendOrderId,
                  orderId: privateSendOrderId,
                  sender: account.address,
                  receiver: submitRecipientAddress,
                  gasFeeInNative: sentTx?.decodedTx.totalFeeInNative,
                  gasFeeFiatValue: sentTx?.decodedTx.totalFeeFiatValue,
                },
                date: {
                  created,
                  updated: created,
                },
                swapInfo: {
                  instantRate: normalizedBuildSwapRes.result.instantRate ?? '',
                  provider: privateSendProviderInfo,
                  oneKeyFee: normalizedBuildSwapRes.result.fee?.percentageFee,
                  isFreeNetworkFee:
                    data?.[0]?.isNetworkFeeSponsored ??
                    normalizedBuildSwapRes.result.fee?.isFreeNetworkFee,
                  protocolFee: normalizedBuildSwapRes.result.fee?.protocolFees,
                  otherFeeInfos:
                    normalizedBuildSwapRes.result.fee?.otherFeeInfos ?? [],
                  orderId: privateSendOrderId,
                  supportUrl:
                    normalizedBuildSwapRes.result.supportUrl ??
                    privateSendHelpCenterUrl,
                  orderSupportUrl:
                    normalizedBuildSwapRes.result.orderSupportUrl,
                  oneKeyFeeExtraInfo:
                    normalizedBuildSwapRes.result.oneKeyFeeExtraInfo,
                },
                ctx: {
                  ...normalizedBuildSwapRes.ctx,
                },
              };
              try {
                await backgroundApiProxy.serviceSwap.fetchPrivateSendInitialTxState(
                  swapHistoryItem,
                );
              } catch (error) {
                defaultLogger.app.error.log(
                  `Fetch private send initial tx state failed: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                );
              }
              await backgroundApiProxy.serviceSwap.addSwapHistoryItem(
                swapHistoryItem,
              );
            };

            await signatureConfirm.navigationToTxConfirm({
              transfersInfo,
              sameModal: true,
              // It is still this form's send, though made as a swap: its confirmation floats over the form too.
              floatsOverForm: true,
              isNavigationCurrent: isPrivateSendActionCurrent,
              onSuccess: async (data: ISendTxOnSuccessData[]) => {
                try {
                  await addPrivateSendHistoryItem(data);
                } catch (error) {
                  defaultLogger.app.error.log(
                    `Add private send history item failed: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                  );
                } finally {
                  onSuccess?.(data);
                }
              },
              onFail,
              onCancel,
              transferPayload: {
                amountToSend: privateSendAmountToSend,
                isMaxSend: false,
                isNFT: false,
                isPrivateSend: true,
                selectedUtxoTotalAmount,
                originalRecipient: submitRecipientAddress,
                privateSend: {
                  orderId: privateSendOrderId,
                  ...(normalizedPrivateSendRocketXOrderId
                    ? { rocketXOrderId: normalizedPrivateSendRocketXOrderId }
                    : {}),
                  payinAddress: privateSendPayinAddress,
                  provider: privateSendProviderInfo.provider,
                  providerName: privateSendProviderInfo.providerName,
                  providerLogo: privateSendProviderInfo.providerLogo,
                  supportUrl:
                    normalizedBuildSwapRes.result.supportUrl ??
                    privateSendHelpCenterUrl,
                },
                isToContract: submitRecipientIsContract,
                memo: recipientTextMemo,
                paymentId: recipientPaymentId,
                note: recipientNote,
                tokenInfo: tokenDetails.info,
              },
              isInternalSwap: true,
              swapInfo,
            });
            return;
          }

          // Scaled-UI (rebase) tokens: `realAmount` is the multiplied display
          // amount, but ITransferInfo.amount carries the raw parsed amount.
          // The conversion (full-send detection + truncating division) lives
          // in convertDisplayAmountToRawAmount, shared with the form
          // validator so what was validated is exactly what is sent.
          const transferAmount =
            convertDisplayAmountToRawAmount(realAmount).rawAmount;

          const transfersInfo: ITransferInfo[] = [
            {
              from: account.address,
              to: submitRecipientAddress,
              amount: transferAmount,
              ...(pqLimit && !pqDualSign
                ? { pqAccountAddress: PQ_PAYMENT_ADDRESS }
                : {}),
              ...(pqDualSign ? { pqDualSignRequested: true } : {}),
              nftInfo:
                isNFT && nftDetails
                  ? {
                      nftId: nftDetails.itemId,
                      nftAddress: nftDetails.collectionAddress,
                      nftType: nftDetails.collectionType,
                    }
                  : undefined,
              tokenInfo: !isNFT && tokenDetails ? tokenDetails.info : undefined,
              memo: recipientTextMemo,
              paymentId: recipientPaymentId,
              note: recipientNote,
              zcashMemoHex:
                network?.impl === IMPL_ZCASH && tokenInfo?.isNative
                  ? encodeZcashMemo(
                      recipientMemo || '',
                      recipientMemoEncoding || 'utf8',
                    )
                  : undefined,
              hexData: tokenDetails?.info.isNative ? hexData : undefined,
              selectedUtxoKeys: currentSelectedUtxoKeys,
              utxoSelectionStrategy: currentUtxoSelectionStrategy,
              localWalletSourcePool: selectedSendPool?.key,
            },
          ];

          defaultLogger.transaction.send.amountInput({
            tokenType: isNFT ? 'NFT' : 'Token',
            tokenSymbol: isNFT
              ? nft?.metadata?.name
              : tokenDetails?.info.symbol,
            tokenAddress: isNFT
              ? `${nft?.collectionAddress ?? ''}:${nft?.itemId ?? ''}`
              : tokenInfo?.address,
          });

          const binanceDepositHooks = binanceDeposit
            ? buildBinanceDepositSendHooks({
                intl,
                context: binanceDepositLatestMinAmount
                  ? {
                      ...binanceDeposit,
                      minAmount: binanceDepositLatestMinAmount,
                    }
                  : binanceDeposit,
                toAddress: submitRecipientAddress,
                memo: recipientMemo,
                tokenSymbol: tokenInfo?.symbol,
                accountId: account.id,
                amount: transferAmount,
                senderAddress: account.address,
                onMinimumChange: setBinanceDepositLatestMinAmount,
                onSuccess,
              })
            : undefined;

          await signatureConfirm.navigationToTxConfirm({
            transfersInfo,
            sameModal: true,
            prerequisites: { isCurrent },
            onSuccess: binanceDepositHooks?.onSuccess ?? onSuccess,
            onBeforePreActions: binanceDepositHooks?.onBeforePreActions,
            onBeforeSend: binanceDepositHooks?.onBeforeSend,
            onFail,
            onCancel,
            transferPayload: {
              amountToSend: realAmount,
              isMaxSend,
              isNFT,
              selectedUtxoTotalAmount,
              originalRecipient: submitRecipientAddress,
              isToContract: submitRecipientIsContract,
              memo: recipientTextMemo,
              paymentId: recipientPaymentId,
              note: recipientNote,
              // The confirmation opens on what this page showed, so it keeps the token's image from the list: the
              // fetched details can carry the chain's image for its own coin (ETH on Blast).
              tokenInfo:
                tokenDetails?.info && tokenInfo?.logoURI
                  ? { ...tokenDetails.info, logoURI: tokenInfo.logoURI }
                  : tokenDetails?.info,
              tokenPrice: tokenDetails?.price?.toString(),
              isCustomHexData: !!(
                submitRecipientIsContract &&
                settings.isCustomTxMessageEnabled &&
                displayTxMessageForm &&
                tokenInfo?.isNative &&
                !isEmpty(hexData)
              ),
            },
            isInternalTransfer: true,
          });
        } finally {
          setIsSubmitting(false);
        }
      }),
    [
      account,
      amount,
      commitTxMessageComposition,
      confirmPrivateSendValueDrop,
      currentAccountId,
      currentSelectedUtxoKeys,
      currentUtxoSelectionStrategy,
      selectedSendPool?.key,
      isSendPoolReady,
      pqLimit,
      pqDualSign,
      selectedUtxoTotalAmount,
      displayTxMessageForm,
      form,
      isLightningNetwork,
      isMaxSend,
      isNFT,
      isUseFiat,
      linkedAmount.originalAmount,
      lnUnit,
      network,
      nft?.collectionAddress,
      nft?.itemId,
      nft?.metadata?.name,
      nftAmount,
      nftDetails,
      onCancel,
      onFail,
      onSuccess,
      checkPrivateSendRegionBeforeAction,
      getPendingPrivateSendRegionCheck,
      isPrivateSendQuoteScopeMatched,
      isPrivateSendRegionActionAllowed,
      privateSendAllowedRegionCheckId,
      privateSendAmount,
      privateSendQuote,
      privateSendQuoteRequestKey,
      privateSendQuoteScopeKey,
      privateSendToken,
      reactNavigation,
      recipientMemo,
      recipientMemoEncoding,
      recipientTextMemo,
      recipientNote,
      recipientPaymentId,
      settings.currencyInfo.id,
      settings.currencyInfo.symbol,
      settings.isCustomTxMessageEnabled,
      sendMode,
      signatureConfirm,
      tokenDetails,
      validateRecipientBeforeSubmit,
      accountId,
      starknetPrivacyKind,
      recipientAddress,
      tokenInfo,
      maxBalance,
      mounted,
      wallet?.type,
      intl,
      rebaseMultiplier,
      convertDisplayAmountToRawAmount,
      binanceDeposit,
      binanceDepositLatestMinAmount,
      hasLocalWallet,
      networkId,
      dismissAmountInputKeyboardBeforeOverlayOpen,
    ],
  );

  const isSubmitDisabled = useMemo(() => {
    if (isSubmitting || resolvingPQDevice || !isSendPoolReady) return true;
    if (
      starknetPrivacyKind &&
      (currentAccountId !== accountId ||
        isPrivateBalanceUnavailable ||
        balanceAccountId !== currentAccountId)
    )
      return true;
    if (isWaitingForSync) return true;
    if (!form.formState.isValid) return true;
    if (!recipientAddress) return true;
    if (isInsufficientBalance) return true;
    if (isNFT) {
      if (nft?.collectionType === ENFTType.ERC1155) {
        return !nftAmount || new BigNumber(nftAmount).isLessThanOrEqualTo(0);
      }
      return false;
    }
    if (!amount) return true;
    if (
      amount === '0' &&
      !(tokenInfo?.isNative && vaultSettings?.transferZeroNativeTokenEnabled)
    ) {
      return true;
    }
    if (sendMode === ESendMode.PRIVATE) {
      if (isPrivateSendRegionBlocked) return true;
      if (isPrivateSendQuoteRefreshing) return true;
      if (privateSendQuoteError) return true;
      if (isPrivateSendAmountBelowMin) return true;
      if (!isSwapQuoteAvailable(privateSendQuote, privateSendAmount)) {
        return true;
      }
    }
    return false;
  }, [
    isSubmitting,
    resolvingPQDevice,
    isSendPoolReady,
    starknetPrivacyKind,
    isPrivateBalanceUnavailable,
    balanceAccountId,
    currentAccountId,
    accountId,
    isWaitingForSync,
    form.formState.isValid,
    recipientAddress,
    isInsufficientBalance,
    isNFT,
    nft?.collectionType,
    nftAmount,
    tokenInfo?.isNative,
    vaultSettings?.transferZeroNativeTokenEnabled,
    amount,
    sendMode,
    isPrivateSendRegionBlocked,
    isPrivateSendQuoteRefreshing,
    privateSendQuoteError,
    isPrivateSendAmountBelowMin,
    privateSendQuote,
    privateSendAmount,
  ]);

  // Keep ref in sync with isSubmitDisabled
  isSubmitDisabledRef.current = isSubmitDisabled;

  // One Enter press can reach the confirm action twice on desktop: once from the
  // footer button that still has keyboard focus and once from the window
  // shortcut below. Keep a synchronous lock so the gesture builds the tx once.
  const confirmLockRef = useRef(false);
  const handleConfirm = useCallback(async () => {
    const shouldLockPrivateSend = sendMode === ESendMode.PRIVATE;
    if (
      confirmLockRef.current ||
      (shouldLockPrivateSend && privateSendAllowedRegionCheckId === undefined)
    ) {
      return;
    }
    const privateSendSubmit = shouldLockPrivateSend
      ? onSubmitRef.current
      : undefined;
    confirmLockRef.current = true;
    if (shouldLockPrivateSend) {
      setIsSubmitting(true);
    }
    try {
      // Validate and send the message as committed, not as still composing.
      // A hidden field stays mounted and can stay focused, but its message is
      // not sent: nothing to commit, or to hold the send back for.
      if (
        displayTxMessageForm &&
        !(await commitTxMessageComposition(() => form.getValues('txMessage')))
      ) {
        return;
      }
      const isValid = await form.trigger();
      if (
        !isValid ||
        (shouldLockPrivateSend &&
          (!mounted.current ||
            privateSendQuoteStateRef.current.requestKey !==
              privateSendQuoteRequestKey ||
            privateSendAllowedRegionCheckIdRef.current !==
              privateSendAllowedRegionCheckId))
      ) {
        return;
      }

      if (shouldLockPrivateSend) {
        await privateSendSubmit?.();
      } else {
        await onSubmitRef.current?.();
      }
    } finally {
      if (shouldLockPrivateSend && mounted.current) {
        setIsSubmitting(false);
      }
      confirmLockRef.current = false;
    }
  }, [
    commitTxMessageComposition,
    displayTxMessageForm,
    form,
    mounted,
    privateSendAllowedRegionCheckId,
    privateSendQuoteRequestKey,
    sendMode,
  ]);

  // Keyboard shortcuts for desktop (when input is not focused)
  // M = Max, Enter = confirm
  useEffect(() => {
    if (platformEnv.isNative || isNFT) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip while another screen covers this one (e.g. the confirm page pushed
      // on top), when the input is focused, or when modifier keys are pressed.
      if (
        !isScreenFocused ||
        isAmountInputFocused ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        onSelectPercentageStage(100);
        return;
      }

      if (e.key === 'Enter' && !isSubmitDisabledRef.current) {
        e.preventDefault();
        void handleConfirm();
      }
    };

    globalThis.addEventListener('keydown', handleKeyDown);
    return () => globalThis.removeEventListener('keydown', handleKeyDown);
  }, [
    handleConfirm,
    isAmountInputFocused,
    isNFT,
    isScreenFocused,
    onSelectPercentageStage,
  ]);

  const balanceInfoContent = useMemo(() => {
    if (!hasFrozenBalance) return null;
    const openBalanceDetails = () => {
      void (async () => {
        await dismissAmountInputKeyboardBeforeOverlayOpen();
        showBalanceDetailsDialog({
          accountId: currentAccountId,
          networkId,
          mergeDeriveAssetsEnabled: false,
          intl,
        });
      })();
    };
    // Web: a real button, so the keyboard reaches it too (hotKey lets Enter
    // and Space open it). Its icon sits close to the balance, as on phones.
    if (!platformEnv.isNative) {
      return (
        <IconButton
          testID={SendTestIDs.balanceDetailsButton}
          icon="InfoCircleOutline"
          variant="tertiary"
          size="small"
          iconSize="$4.5"
          iconProps={{ color: '$iconSubdued' }}
          ml="$0"
          hotKey
          aria-label={intl.formatMessage({
            id: ETranslations.balance_detail_button_balance,
          })}
          onPress={openBalanceDetails}
        />
      );
    }
    return (
      <XStack
        ml="$2"
        p="$0.5"
        // 22pt icon → 44pt target
        hitSlop={{ top: 11, bottom: 11, left: 11, right: 11 }}
        accessible
        role="button"
        aria-label={intl.formatMessage({
          id: ETranslations.balance_detail_button_balance,
        })}
        onPress={openBalanceDetails}
        hoverStyle={{ opacity: 0.7 }}
        pressStyle={{ opacity: 0.5 }}
        cursor="pointer"
      >
        <Icon name="InfoCircleOutline" size="$4.5" color="$iconSubdued" />
      </XStack>
    );
  }, [
    currentAccountId,
    dismissAmountInputKeyboardBeforeOverlayOpen,
    hasFrozenBalance,
    intl,
    networkId,
  ]);

  const openPrivateSendGuide = useCallback(async () => {
    const restoreKeypadFocus = isInAppKeypadRef.current;
    await dismissAmountInputKeyboardBeforeOverlayOpen();
    showPrivateSendGuideDialog({
      intl,
      // Closing a dialog doesn't fire the route focus effect.
      onClose: () => {
        if (
          restoreKeypadFocus &&
          isInAppKeypadRef.current &&
          reactNavigation.isFocused()
        ) {
          amountInputRef.current?.focus();
        }
      },
    });
  }, [dismissAmountInputKeyboardBeforeOverlayOpen, intl, reactNavigation]);

  // Set once private send is turned on here, so its quote unfolds then and
  // not when the page opens already in private send
  const isPrivateSendTurnedOnRef = useRef(false);
  const handleSendModeChange = useCallback(
    (value: string | number) => {
      const nextMode =
        value === ESendMode.PRIVATE ? ESendMode.PRIVATE : ESendMode.PUBLIC;
      if (nextMode !== sendMode) {
        if (nextMode === ESendMode.PRIVATE) {
          isPrivateSendTurnedOnRef.current = true;
        }
        // Only the system input needs dismissal. The keypad keeps focus
        // across modes so external keyboards can continue editing.
        if (isInAppKeypadRef.current) {
          // The message hides with public mode, so its keyboard goes too. The
          // amount isn't an RN input: this leaves its focus alone.
          blurFocusedInput();
        } else if (platformEnv.isNativeAndroid) {
          // Apply the unfocused layout in the same render as the new mode;
          // the native blur callback can arrive after that render.
          setIsAmountInputFocused(false);
          amountInputRef.current?.blur();
          Keyboard.dismiss();
        }
        setIsMaxSend((currentIsMaxSend) =>
          getMaxSendStateAfterModeChange({
            isMaxSend: currentIsMaxSend,
            isCurrentModePrivate: sendMode === ESendMode.PRIVATE,
            isNextModePrivate: nextMode === ESendMode.PRIVATE,
          }),
        );
        defaultLogger.transaction.send.sendModeSwitch({
          fromMode: sendMode,
          toMode: nextMode,
          network: networkId,
          tokenSymbol,
        });
      }
      if (
        nextMode === ESendMode.PRIVATE &&
        nextMode !== sendMode &&
        !settings.isPrivateSendGuideClicked &&
        !hasOpenedPrivateSendGuideRef.current
      ) {
        hasOpenedPrivateSendGuideRef.current = true;
        setSettings((currentSettings) => ({
          ...currentSettings,
          isPrivateSendGuideClicked: true,
        }));
        void openPrivateSendGuide();
      }
      setSendMode(nextMode);
    },
    [
      networkId,
      openPrivateSendGuide,
      sendMode,
      setSettings,
      settings.isPrivateSendGuideClicked,
      tokenSymbol,
    ],
  );

  // Shared Public | Private segmented control, reused by the desktop
  // header-right and the mobile tab band so both stay visually consistent.
  const renderPrivateSendModeSegmented = useCallback(
    (publicLabel: string) => {
      const privateLabel = intl.formatMessage({
        id: ETranslations.private_send_private_option,
      });
      const publicActive = sendMode === ESendMode.PUBLIC;
      const privateActive = sendMode === ESendMode.PRIVATE;

      const renderModeButton = ({
        active,
        children,
        value,
        minWidth,
      }: {
        active: boolean;
        children: React.ReactNode;
        value: ESendMode;
        minWidth: number;
      }) => (
        <XStack
          testID={`send-mode-${value}`}
          minWidth={minWidth}
          h={28}
          px="$2"
          alignItems="center"
          justifyContent="center"
          borderRadius="$2"
          borderCurve="continuous"
          cursor="pointer"
          userSelect="none"
          bg={active ? '$bg' : 'transparent'}
          borderWidth={active ? 1 : 0}
          borderColor="$borderSubdued"
          hoverStyle={active ? undefined : { bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          onPress={() => handleSendModeChange(value)}
        >
          {children}
        </XStack>
      );

      return (
        <XStack
          h={32}
          p={2}
          alignItems="center"
          bg="$bgStrong"
          borderRadius="$3"
          borderCurve="continuous"
        >
          {renderModeButton({
            active: publicActive,
            value: ESendMode.PUBLIC,
            minWidth: 92,
            children: (
              <XStack alignItems="center" justifyContent="center" gap="$1">
                <Icon
                  name="SendOutline"
                  size="$4"
                  color={publicActive ? '$icon' : '$iconSubdued'}
                />
                <SizableText
                  size="$bodyMdMedium"
                  color={publicActive ? '$text' : '$textSubdued'}
                  numberOfLines={1}
                >
                  {publicLabel}
                </SizableText>
              </XStack>
            ),
          })}
          {renderModeButton({
            active: privateActive,
            value: ESendMode.PRIVATE,
            minWidth: 92,
            children: (
              <XStack alignItems="center" justifyContent="center" gap="$1">
                <Icon
                  name="AnonymousHiddenOutline"
                  size="$4"
                  color={privateActive ? '$icon' : '$iconSubdued'}
                />
                <SizableText
                  size="$bodyMdMedium"
                  color={privateActive ? '$text' : '$textSubdued'}
                  numberOfLines={1}
                >
                  {privateLabel}
                </SizableText>
              </XStack>
            ),
          })}
        </XStack>
      );
    },
    [handleSendModeChange, intl, sendMode],
  );

  // Mobile: a directly-visible Public | Private tab pinned below the title.
  // Rendered as a fixed band (outside the vertically-centered amount area),
  // so the keyboard never overlaps it and the layout doesn't jump on toggle.
  const renderPrivateSendModeBand = useCallback(() => {
    if (!showPrivateSendModeSwitch || media.gtMd) return null;
    return (
      <XStack px="$5" pb="$3" justifyContent="center">
        {renderPrivateSendModeSegmented(
          intl.formatMessage({ id: ETranslations.send_regular }),
        )}
      </XStack>
    );
  }, [
    intl,
    media.gtMd,
    renderPrivateSendModeSegmented,
    showPrivateSendModeSwitch,
  ]);

  // An account that shows only its default address type has nothing to
  // switch, so the page says nothing about address types at all.
  const { isAddressTypeHidden } = useDeriveTypesCollapseState({
    networkId,
    walletId,
    indexedAccountId: account?.indexedAccountId,
    activeDeriveType: deriveType,
  });

  const extraContent = useMemo(() => {
    const addons: React.ReactNode[] = [];

    if (vaultSettings?.mergeDeriveAssetsEnabled && !isAddressTypeHidden) {
      addons.push(
        <AttentionPulse key="address-type-selector" signal={pulseSignal}>
          <AddressTypeSelector
            placement="top-end"
            walletId={walletId}
            networkId={networkId}
            indexedAccountId={account?.indexedAccountId ?? ''}
            activeDeriveInfo={deriveInfo}
            activeDeriveType={deriveType}
            // Use refreshOnOpen so each derive type fetches its own balance.
            // Do NOT pass tokenMap here — the global map only contains the
            // currently selected derive type and would show wrong balances
            // for other types (e.g. Taproot).
            refreshOnOpen
            renderSelectorTrigger={
              deriveInfo ? (
                <Stack onPress={dismissAmountInputKeyboardBeforeOverlayOpen}>
                  <AddressTypeSelectorTrigger activeDeriveInfo={deriveInfo} />
                </Stack>
              ) : undefined
            }
            onSelect={async ({ account: a }) => {
              if (a) {
                setCurrentAccountId(a.id);
                sendConfirmActions.current.clearSelectedUTXOs();
              }
            }}
          />
        </AttentionPulse>,
      );
    }

    if (isPrivacyPaused) {
      addons.push(
        <SizableText
          key="send-pool-privacy-paused"
          size="$bodySm"
          color="$textSubdued"
        >
          {intl.formatMessage({
            id: ETranslations.privacy_send_private_paused__msg,
          })}
        </SizableText>,
      );
    }

    if (hasLocalWallet && currentAccountId) {
      addons.push(
        <YStack key="local-wallet-password" width="100%">
          <LocalWalletPasswordAlert
            networkId={networkId}
            accountId={currentAccountId}
          />
        </YStack>,
      );
    }

    if (sendSyncStatusText && !isPrivacyPaused) {
      addons.push(
        <SizableText
          key="send-waiting-sync"
          testID="send-waiting-sync"
          size="$bodySm"
          color="$textCaution"
        >
          {sendSyncStatusText}
        </SizableText>,
      );
    }

    if (isSendPoolBalanceUnavailable) {
      addons.push(
        <XStack
          key="send-pool-balance-unavailable"
          gap="$2"
          alignItems="center"
        >
          <SizableText size="$bodySm" color="$textCritical">
            {intl.formatMessage({
              id: ETranslations.privacy_balance_unavailable__msg,
            })}
          </SizableText>
          <Button
            size="small"
            variant="tertiary"
            testID="send-pool-balance-retry"
            onPress={() => {
              void reloadSendPools();
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </XStack>,
      );
    }

    if (sendPools?.length && (sendPools.length > 1 || !selectedSendPool)) {
      const sendPoolLabel = (pool: { key: string; label: string }) => {
        const kind = vaultSettings?.localWallet?.pools.find(
          (item) => item.key === pool.key,
        )?.kind;
        return kind
          ? formatPrivacyChainPoolKindLabel({ intl, kind })
          : pool.label;
      };
      addons.push(
        <Select
          key="send-pool-picker"
          testID="send-pool-picker"
          disabled={isSubmitting}
          title={intl.formatMessage({ id: ETranslations.global_from })}
          placement="top-end"
          value={selectedSendPool?.key ?? ''}
          items={sendPools.map((pool) => ({
            label: sendPoolLabel(pool),
            value: pool.key,
            description: [
              `${pool.spendableParsed ?? '—'} ${tokenSymbol}`.trim(),
              pool.hintId ? intl.formatMessage({ id: pool.hintId }) : '',
            ]
              .filter(Boolean)
              .join(' · '),
          }))}
          onChange={(value) => {
            if (!isSubmitting && value !== selectedSendPool?.key) {
              selectSendPool(value);
              setIsMaxSend(false);
            }
          }}
          renderTrigger={({ onPress }) => (
            <Badge
              testID="send-pool-picker-trigger"
              role="button"
              userSelect="none"
              pr="$1"
              gap="$0.5"
              hoverStyle={{ bg: '$bgStrongHover' }}
              onPress={async (event: GestureResponderEvent) => {
                if (isSubmitting) return;
                event.persist();
                await dismissAmountInputKeyboardBeforeOverlayOpen();
                onPress?.(event);
              }}
            >
              <Badge.Text>
                {selectedSendPool
                  ? sendPoolLabel(selectedSendPool)
                  : intl.formatMessage({ id: ETranslations.global_from })}
              </Badge.Text>
              <Icon
                size="$4"
                name="ChevronDownSmallOutline"
                color="$iconSubdued"
              />
            </Badge>
          )}
        />,
      );
    }

    if (displayCoinControlButton) {
      addons.push(
        <CoinControlBadge
          key="coin-control"
          onPress={handleCoinControlPress}
        />,
      );
    }

    if (!addons.length) return null;

    return (
      <XStack
        gap="$2"
        alignItems="center"
        justifyContent="flex-start"
        flexWrap="wrap"
        width="100%"
        mt="$4"
      >
        {addons}
      </XStack>
    );
  }, [
    account?.indexedAccountId,
    deriveInfo,
    deriveType,
    displayCoinControlButton,
    dismissAmountInputKeyboardBeforeOverlayOpen,
    handleCoinControlPress,
    isAddressTypeHidden,
    networkId,
    pulseSignal,
    sendConfirmActions,
    vaultSettings?.mergeDeriveAssetsEnabled,
    vaultSettings?.localWallet?.pools,
    walletId,
    intl,
    selectedSendPool,
    isSubmitting,
    sendPools,
    selectSendPool,
    tokenSymbol,
    isPrivacyPaused,
    isSendPoolBalanceUnavailable,
    reloadSendPools,
    sendSyncStatusText,
    hasLocalWallet,
    currentAccountId,
  ]);

  const renderAutoSwitchAlert = useMemo(() => {
    const labelOf = (info: IAccountDeriveInfo | undefined) => {
      if (!info) return '';
      return info.labelKey
        ? intl.formatMessage({ id: info.labelKey })
        : info.label;
    };
    if (autoSwitchInfo) {
      return (
        <Notice
          type="info"
          icon="SwitchHorOutline"
          announce
          onClose={dismissAutoSwitchInfo}
          title={intl.formatMessage({
            id: ETranslations.send_address_format_auto_switched__msg,
          })}
          description={intl.formatMessage(
            {
              id: ETranslations.send_address_format_auto_switched__desc,
            },
            {
              from: labelOf(autoSwitchInfo.from.deriveInfo),
              to: labelOf(autoSwitchInfo.to.deriveInfo),
            },
          )}
        />
      );
    }
    // Without address types on the page, the field's own insufficient balance
    // error is enough.
    if (
      allFormatsInsufficient &&
      isInsufficientBalance &&
      !isAddressTypeHidden
    ) {
      return (
        <Notice
          type="critical"
          announce
          title={intl.formatMessage({
            id: ETranslations.send_insufficient_balance_all_formats__msg,
          })}
        />
      );
    }
    return null;
  }, [
    allFormatsInsufficient,
    autoSwitchInfo,
    dismissAutoSwitchInfo,
    intl,
    isAddressTypeHidden,
    isInsufficientBalance,
  ]);

  const isAmountZeroOrEmpty = !amount || new BigNumber(amount).isZero();
  // Defer the red error while the user is still typing/deleting so transient
  // values ("0.000", below-min, empty) don't flash red (OK-55683). Validation
  // stays live (submit gating unaffected); only the display is debounced — the
  // Field renders the neutral hint in place of the error until input settles.
  const isAmountTyping = amount !== useDebounce(amount, 400);
  const shouldDeferAmountError =
    isAmountTyping || isAmountZeroOrEmpty || !hasAmountError;
  const hasPrivateSendQuoteError =
    sendMode === ESendMode.PRIVATE && !!privateSendQuoteError;
  const shouldShowPrivateSendMinAmountHint =
    sendMode === ESendMode.PRIVATE &&
    !!minAmountHint &&
    !hasPrivateSendQuoteError &&
    (!hasAmountError ||
      isAmountTyping ||
      isAmountZeroOrEmpty ||
      amountErrorMessage === minAmountHint);
  // While deferring, show the real min-amount hint when the chain has one.
  // When it doesn't (most EVM tokens, or BTC before tokenMinAmount loads),
  // `minAmountHint` is undefined and Form.Field would fall back to rendering
  // the red error anyway — so substitute a neutral placeholder to actually
  // keep the error suppressed. Only do this when there is an error to defer;
  // otherwise leave the hint empty so valid input shows no extra row.
  let amountHint: string | undefined;
  if (shouldShowPrivateSendMinAmountHint) {
    amountHint = minAmountHint;
  } else if (shouldDeferAmountError) {
    amountHint =
      minAmountHint ?? (hasAmountError ? NEUTRAL_AMOUNT_HINT : undefined);
  }

  // Fiat/token equivalent shown beneath the input. Backend may report "--" for
  // an unknown price (NaN once parsed); show the unavailable placeholder and
  // disable the toggle below instead of surfacing NaN or carrying it into the
  // input.
  let fiatTokenEquivalentValue = UNAVAILABLE_DISPLAY;
  if (hasUsablePrice) {
    fiatTokenEquivalentValue = isUseFiat
      ? linkedAmount.originalAmount
      : linkedAmount.linkedAmount;
  }

  // On phones and tablets the in-app keypad replaces the system keyboard,
  // whatever the width (as on the other amount pages). NFT counts and
  // amounts fixed by an invoice keep the system field.
  const isInAppKeypad = Boolean(
    platformEnv.isNative && !isNFT && !isInvoiceAmountLocked,
  );
  isInAppKeypadRef.current = isInAppKeypad;
  const { keypadSize, onAmountAreaLayout } = useAmountKeypadFit({
    minAmountRoom: KEYPAD_MIN_AMOUNT_ROOM,
  });
  // The message is typed on the system keyboard, which takes the keypad's
  // place while it's up (OK-70176)
  const { liftStyle, keysStyle } = useKeyboardOverKeypad(keypadSize);
  // Bumped to shake the amount when it refuses a key or a paste
  const [amountRejectTick, setAmountRejectTick] = useState(0);
  // Typed digits roll in and out (the Perps amount animation); amounts set
  // in one go (quick amounts, Max, a paste) appear without it
  const [isAmountTyped, setIsAmountTyped] = useState(false);
  // Regular send, the usual case, centers the amount and its fiat line on
  // their own: the field's hint/error line hangs below them (the field is
  // held to the input's height) so it never moves the amount. Private send
  // keeps that line empty, since the reason a send can't go is on the button,
  // and adds its quote line to the centered block instead.
  let keypadAmountHint: string | undefined;
  if (isInAppKeypad) {
    keypadAmountHint =
      sendMode === ESendMode.PRIVATE ? EMPTY_HINT_ROW : amountHint;
  }
  // Typing without the keypad, the hint/error line is part of the centered
  // block, so it keeps its height with nothing to say: dropping it once an
  // amount turned valid (or an error cleared) glided the amount 13px. An
  // error to show still takes the line, as a hint would hide it.
  const fieldAmountHint =
    amountHint === undefined && !hasAmountError && !isInvoiceAmountLocked
      ? EMPTY_HINT_ROW
      : amountHint;
  const [amountInputHeight, setAmountInputHeight] = useState<
    number | undefined
  >(undefined);
  const handleAmountInputLayout = useCallback((event: LayoutChangeEvent) => {
    const height = Math.round(event.nativeEvent.layout.height);
    setAmountInputHeight((prev) => (prev === height ? prev : height));
  }, []);
  // The amount glides only once the page has settled, so the first layout
  // passes don't animate (as the buy page's amount does)
  const [isAmountGlideReady, setIsAmountGlideReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsAmountGlideReady(true), 300);
    return () => clearTimeout(timer);
  }, []);
  const keypadMaxDecimals = useMemo(() => {
    if (isIntegerAmount) return 0;
    // A worth takes any precision, as the system keyboard let it; it becomes the token's amount at the token's own
    // decimals. The display currency can be a crypto (BTC), where cents would be far too coarse (OK-69343).
    if (isUseFiat) return undefined;
    const tokenDecimals = tokenDetails?.info.decimals ?? 8;
    if (isLightningNetwork && lnUnit === ELightningUnit.BTC) {
      return chainValueUtils.getLightningAmountDecimals({
        lnUnit,
        decimals: tokenDecimals,
      });
    }
    return tokenDecimals;
  }, [
    isIntegerAmount,
    isUseFiat,
    isLightningNetwork,
    lnUnit,
    tokenDetails?.info.decimals,
  ]);
  const handleAmountReject = useCallback(() => {
    setAmountRejectTick((tick) => tick + 1);
  }, []);
  const handleKeypadAmountChange = useCallback(
    (next: string, typed = true) => {
      setIsMaxSend(false);
      setIsAmountTyped(typed);
      // An emptied amount isn't an error while editing. Validating it adds
      // the blank hint row that pushes the centered amount up (as OK-63409).
      if (!next) {
        resetSelection();
        form.setValue('amount', '', { shouldDirty: true });
        form.clearErrors('amount');
        return;
      }
      form.setValue('amount', next, {
        shouldValidate: true,
        shouldDirty: true,
      });
    },
    [form, resetSelection],
  );
  // Read the live form for either event. A previous edit may have cleared
  // the amount before React has rendered the next keypad value.
  const handleAmountExternalInput = useCallback(
    (input: IAutoSizeExternalInput) => {
      if (isSubmitting) return;
      const readAmount = () => form.getValues('amount') ?? '';
      const result =
        input.type === 'paste'
          ? amountEditor.applyPaste(readAmount, input.text, {
              maxDecimals: keypadMaxDecimals,
              trimExcessZeros: true,
              // A pasted amount is fixed. Max would recalculate it at submission.
              commitIdenticalPaste: true,
            })
          : amountEditor.applyKey(readAmount, input.key, {
              maxDecimals: keypadMaxDecimals,
            });
      if (result.status === 'rejected') {
        if (input.type === 'paste') Haptics.warning();
        handleAmountReject();
      } else if (result.status === 'accepted') {
        handleKeypadAmountChange(result.value, input.type === 'key');
      }
    },
    [
      form,
      handleAmountReject,
      handleKeypadAmountChange,
      amountEditor,
      isSubmitting,
      keypadMaxDecimals,
    ],
  );
  // The Max button's action. The keypad's 100% takes Max's place and runs
  // it unchanged: in fiat it writes every digit of the fiat balance, which
  // converts back to the whole balance.
  const applyMax = useCallback(() => {
    let maxInputAmount: string | undefined = isUseFiat
      ? maxBalanceFiat
      : maxBalance;
    if (isPrivateSendNativeToken) {
      maxInputAmount = privateSendMaxInputAmount;
    }
    if (maxInputAmount === undefined) {
      return;
    }
    form.setValue('amount', maxInputAmount, {
      shouldValidate: true,
    });
    setIsMaxSend(!starknetPrivacyKind);
  }, [
    form,
    isPrivateSendNativeToken,
    isUseFiat,
    maxBalance,
    maxBalanceFiat,
    privateSendMaxInputAmount,
    starknetPrivacyKind,
  ]);
  const handleKeypadShortcut = useCallback(
    (stage: number) => {
      setIsAmountTyped(false);
      resetSelection();
      if (stage === 100) {
        applyMax();
        return;
      }
      onSelectPercentageStage(stage);
      // Fiat amounts stay at cents, like the keypad
      if (!isUseFiat) return;
      const fiatBN = new BigNumber(form.getValues('amount') ?? '');
      if (!fiatBN.isNaN() && (fiatBN.decimalPlaces() ?? 0) > 2) {
        form.setValue('amount', fiatBN.toFixed(2, BigNumber.ROUND_FLOOR), {
          shouldValidate: true,
        });
      }
    },
    [applyMax, form, isUseFiat, onSelectPercentageStage, resetSelection],
  );
  const keypadAmountValue: string = form.watch('amount') ?? '';
  let amountInputAnimation: 'typing' | 'instant' | undefined;
  if (isInAppKeypad) {
    amountInputAnimation = isAmountTyped && !isMaxSend ? 'typing' : 'instant';
  }

  const renderAmountInput = useMemo(
    () => (
      <>
        <Form.Field
          name="amount"
          errorMessageAlign="center"
          hint={isInAppKeypad ? keypadAmountHint : fieldAmountHint}
          rules={{
            required: true,
            validate: handleValidateTokenAmount,
            onChange: handleAmountInputChange,
          }}
        >
          <AutoSizeAmountInput
            inputTestID={SendTestIDs.amountInput}
            ref={amountInputRef}
            commitIdenticalPaste
            inputAnimation={amountInputAnimation}
            editor={isInAppKeypad ? amountEditor : undefined}
            onExternalInput={
              isInAppKeypad ? handleAmountExternalInput : undefined
            }
            onLayout={isInAppKeypad ? handleAmountInputLayout : undefined}
            tokenSymbol={isUseFiat ? undefined : tokenSymbol}
            reversible={
              !isInvoiceAmountLocked ? hasUsablePrice || isUseFiat : undefined
            }
            valueProps={{
              currency: isUseFiat ? undefined : currencySymbol,
              tokenSymbol: isUseFiat ? tokenSymbol : undefined,
              // Unknown price → show "--" and disable entering fiat mode so NaN
              // can't be carried into the input. When already IN fiat mode the
              // toggle stays live as an escape hatch back to token mode (the
              // price may have dropped to "--" mid-session via polling).
              value: fiatTokenEquivalentValue,
              onPress:
                hasUsablePrice || isUseFiat ? handleToggleFiatMode : undefined,
            }}
            inputProps={{
              inputAccessoryViewID: platformEnv.isNativeIOS
                ? amountInputAccessoryViewID
                : undefined,
              placeholder: '0',
              editable: !isInvoiceAmountLocked && !isInAppKeypad,
              onFocus: handleAmountInputFocus,
              onBlur: handleAmountInputBlur,
              keyboardType: isIntegerAmount ? 'number-pad' : 'decimal-pad',
              ...(isUseFiat && {
                leftAddOnProps: {
                  label: currencySymbol,
                  pr: '$0',
                  pl: '$0',
                  mr: '$-2',
                },
              }),
            }}
          />
        </Form.Field>
        {/* No Done bar over the in-app keypad */}
        {platformEnv.isNativeIOS && !isInAppKeypad ? (
          <InputAccessoryView nativeID={amountInputAccessoryViewID}>
            <XStack
              p="$2.5"
              px="$3.5"
              justifyContent="flex-end"
              bg="$bgSubdued"
              borderTopWidth="$px"
              borderTopColor="$borderSubduedLight"
            >
              <Button
                variant="tertiary"
                testID="send-amount-keyboard-done-btn"
                onPress={Keyboard.dismiss}
              >
                {intl.formatMessage({ id: ETranslations.global_done })}
              </Button>
            </XStack>
          </InputAccessoryView>
        ) : null}
      </>
    ),
    [
      fieldAmountHint,
      currencySymbol,
      fiatTokenEquivalentValue,
      handleAmountInputChange,
      handleAmountInputBlur,
      handleAmountInputFocus,
      handleToggleFiatMode,
      handleValidateTokenAmount,
      hasUsablePrice,
      intl,
      isIntegerAmount,
      isInvoiceAmountLocked,
      isUseFiat,
      tokenSymbol,
      isInAppKeypad,
      amountInputAnimation,
      amountEditor,
      keypadAmountHint,
      handleAmountExternalInput,
      handleAmountInputLayout,
    ],
  );

  const renderNFTAmountInput = useMemo(() => {
    if (!isNFT || nft?.collectionType !== ENFTType.ERC1155) return null;

    return (
      <Form.Field
        name="nftAmount"
        errorMessageAlign="center"
        rules={{
          required: true,
          max: nftDetails?.amount ?? 1,
          min: 1,
          onChange: (e: { target: { name: string; value: string } }) => {
            const valueString = new BigNumber(e.target?.value).toFixed();
            if (/^[1-9]\d*$/.test(valueString)) {
              form.setValue('nftAmount', valueString);
            } else {
              form.setValue('nftAmount', '');
            }
          },
        }}
      >
        <AutoSizeAmountInput
          inputTestID={SendTestIDs.amountInput}
          tokenSymbol={nft?.metadata?.name ?? nft?.collectionName}
          inputProps={{
            placeholder: '0',
            keyboardType: 'number-pad',
          }}
        />
      </Form.Field>
    );
  }, [
    form,
    isNFT,
    nft?.collectionName,
    nft?.collectionType,
    nft?.metadata?.name,
    nftDetails?.amount,
  ]);

  const renderNFTInfoCard = useMemo(() => {
    if (!isNFT) return null;
    const nftImage = nft?.metadata?.image;
    const nftName = nft?.metadata?.name ?? nft?.collectionName ?? '';
    return (
      <XStack
        bg="$bgStrong"
        borderRadius="$3"
        px="$3"
        py="$2.5"
        alignItems="center"
        width="100%"
      >
        <Stack mr="$3">
          {nftImage ? (
            <Image size="$10" borderRadius="$2" source={{ uri: nftImage }} />
          ) : (
            <Stack
              w="$10"
              h="$10"
              borderRadius="$2"
              bg="$gray5"
              alignItems="center"
              justifyContent="center"
            >
              <Icon name="ImageMountainSolid" size="$6" color="$iconSubdued" />
            </Stack>
          )}
        </Stack>
        <YStack flex={1}>
          <SizableText size="$bodySm" color="$textSubdued">
            {nftName}
          </SizableText>
          {nft?.collectionType === ENFTType.ERC1155 ? (
            <XStack alignItems="center" mt="$0.5">
              <SizableText size="$bodyLgMedium" color="$text">
                {nftDetails?.amount ?? 1}
              </SizableText>
            </XStack>
          ) : null}
        </YStack>

        {nft?.collectionType === ENFTType.ERC1155 ? (
          <Button
            testID={SendTestIDs.nftMaxButton}
            variant="secondary"
            size="small"
            ml="$2"
            onPress={() => {
              form.setValue('nftAmount', nftDetails?.amount ?? '1', {
                shouldValidate: true,
              });
            }}
          >
            {intl.formatMessage({ id: ETranslations.send_max })}
          </Button>
        ) : null}
      </XStack>
    );
  }, [
    form,
    intl,
    isNFT,
    nft?.collectionName,
    nft?.collectionType,
    nft?.metadata?.image,
    nft?.metadata?.name,
    nftDetails?.amount,
  ]);

  // Only show the skeleton before the first balance load. During polling /
  // event-driven refreshes `isLoadingAssets` toggles true again, but the
  // existing balance stays visible and updates silently to avoid a periodic
  // skeleton flash. The `balanceAccountId` clause covers in-place account
  // switches (auto derive-type switch): the previous account's balance stays
  // in `tokenDetails` until the new fetch lands, and without it that stale
  // balance — and a tappable Max fed by it — would briefly render as if it
  // belonged to the new account. Regular polls keep `balanceAccountId ===
  // currentAccountId`, so they never re-trigger the skeleton.
  const isBalanceRowLoading =
    (isLoadingAssets && !tokenDetails && !nftDetails) ||
    balanceAccountId !== currentAccountId ||
    !isSendPoolReady ||
    (isPrivateBalanceUnavailable && isPrivateBalanceLoading);
  // Private send of a native token: Max waits for the config that says how
  // much gas to keep back
  const isMaxWaitingForPrivateSendConfig =
    isPrivateSendNativeToken &&
    (isPrivateSendNativeTokenConfigLoading ||
      !isPrivateSendNativeTokenConfigReady);
  // Max, and the keypad's quick amounts in its place (100% is Max), wait
  // for the same: a balance still loading may be the previous account's
  const isMaxUnavailable =
    isBalanceRowLoading ||
    !canUseMax ||
    isMaxWaitingForPrivateSendConfig ||
    (isPrivateSendNativeToken && privateSendMaxInputAmount === undefined);

  const renderBalanceRowContent = useCallback(() => {
    const pqLimitLabel = intl.locale.startsWith('zh')
      ? 'PQ 单笔测试上限'
      : 'PQ test limit per payment';
    // While loading, only the balance gives way: line for line as tall as
    // the label and balance it stands in for, so the card keeps its height,
    // and the private send switch and Max (disabled) keep their places
    const balanceRowSkeleton = (
      <>
        {/* The keypad's amount card has no token icon */}
        {isInAppKeypad ? null : (
          <Skeleton
            w={BALANCE_CARD_ICON_SIZE_TOKEN}
            h={BALANCE_CARD_ICON_SIZE_TOKEN}
            radius="round"
            mr="$3"
          />
        )}
        <YStack flex={1}>
          <YStack h={16} justifyContent="center">
            <Skeleton h="$3" w="$10" />
          </YStack>
          <YStack h={24} mt="$0.5" justifyContent="center">
            <Skeleton h="$4" w="$24" />
          </YStack>
        </YStack>
      </>
    );

    // The keypad's 100% chip is its Max
    const hasMaxButton = !isStarknetNativeDeposit && !isInAppKeypad;

    return (
      <>
        {isBalanceRowLoading ? balanceRowSkeleton : null}
        {/* Token icon with network badge. The keypad's amount card leaves it
            out: the amount and balance already name the token, and the
            network was picked before this page */}
        {isInAppKeypad || isBalanceRowLoading ? null : (
          <Stack mr="$3">
            {/* The wallet home's token icon: a missing or broken logo shows
                the symbol's first letter, not the generic coin */}
            <Token
              size={BALANCE_CARD_TOKEN_SIZE}
              tokenImageUri={tokenInfo?.logoURI}
              symbol={tokenInfo?.symbol}
            />
            {network?.logoURI ? (
              <Stack
                position="absolute"
                right="$-0.5"
                bottom="$-0.5"
                p="$px"
                borderRadius="$full"
                bg="$bgStrong"
              >
                <Image
                  size="$4"
                  borderRadius="$full"
                  source={{ uri: network.logoURI }}
                />
              </Stack>
            ) : null}
          </Stack>
        )}

        {/* Balance label + amount */}
        {isBalanceRowLoading ? null : (
          <YStack
            flex={1}
            // Web: 1px lower. The balance is digits and capitals, so the
            // descender room under it stays empty and the pair sat high
            {...(!platformEnv.isNative && { y: 1 })}
          >
            <SizableText
              // One size in both modes on phones and large screens, so the
              // row (and the private send switch on it) doesn't shift when
              // private send unfolds above it
              size={
                sendMode === ESendMode.PRIVATE && !isInAppKeypad && !media.gtMd
                  ? '$bodyMd'
                  : '$bodySm'
              }
              color="$textSubdued"
            >
              {pqLimit
                ? pqLimitLabel
                : intl.formatMessage({ id: ETranslations.global_available })}
            </SizableText>
            <XStack alignItems="center" mt="$0.5">
              <NumberSizeableText
                size="$bodyLgMedium"
                color="$text"
                formatter="balance"
              >
                {isPrivateBalanceUnavailable ? '--' : maxBalance}
              </NumberSizeableText>
              {tokenSymbol ? (
                <SizableText
                  size="$bodyLgMedium"
                  color="$text"
                  ml="$1"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {tokenSymbol}
                </SizableText>
              ) : null}
              {/* The info icon sits 4pt from the text
                (its own 8pt margin + 2pt padding read as detached) */}
              {isInAppKeypad && balanceInfoContent ? (
                <XStack ml={-6}>{balanceInfoContent}</XStack>
              ) : (
                balanceInfoContent
              )}
            </XStack>
          </YStack>
        )}

        {/* Max button, next to the balance it fills in */}
        {hasMaxButton ? (
          <Button
            testID={SendTestIDs.maxButton}
            variant="secondary"
            size="small"
            ml="$2"
            disabled={isMaxUnavailable}
            // Large screens leave out the spinner: it would widen Max for a
            // moment each time private send is turned on. Max stays disabled
            // until the config is ready either way.
            loading={!media.gtMd && isMaxWaitingForPrivateSendConfig}
            onPress={applyMax}
          >
            {intl.formatMessage({ id: ETranslations.send_max })}
          </Button>
        ) : null}

        {/* Private send is switched on the card, at its end, on phones and
            large screens alike: next to the balance it changes. Phones give
            it the slot Max leaves; large screens set it off from Max with a
            short line, 12px each side (the switch's own 8px included): Max
            goes with the balance, the switch with the way it's sent.
            Turning it on unfolds the quote above this row, so the switch
            never moves. */}
        {showPrivateSendModeSwitch && (isInAppKeypad || media.gtMd) ? (
          <>
            {hasMaxButton ? (
              <Stack
                w="$px"
                h="$4"
                bg={AMOUNT_CARD_DIVIDER_COLOR}
                ml="$3"
                mr="$1"
              />
            ) : null}
            <PrivateSendSwitch
              checked={sendMode === ESendMode.PRIVATE}
              label={intl.formatMessage({
                id: ETranslations.private_send_private_send,
              })}
              onChange={(checked) =>
                handleSendModeChange(
                  checked ? ESendMode.PRIVATE : ESendMode.PUBLIC,
                )
              }
            />
          </>
        ) : null}
      </>
    );
  }, [
    applyMax,
    pqLimit,
    balanceInfoContent,
    intl,
    isBalanceRowLoading,
    isMaxUnavailable,
    isMaxWaitingForPrivateSendConfig,
    isPrivateBalanceUnavailable,
    isStarknetNativeDeposit,
    isInAppKeypad,
    media.gtMd,
    showPrivateSendModeSwitch,
    handleSendModeChange,
    maxBalance,
    network?.logoURI,
    sendMode,
    tokenInfo?.logoURI,
    tokenInfo?.symbol,
    tokenSymbol,
  ]);

  const isPrivateSendMode = sendMode === ESendMode.PRIVATE;
  const isMobileAmountLayout = platformEnv.isNative && !media.gtMd;
  const isMobilePrivateSendLayout = isPrivateSendMode && isMobileAmountLayout;
  // Shared by the regular balance card, the private quote card's balance row
  // and the mobile private amount padding, so the three cannot disagree.
  const showBalanceCardRow = !isNFT && (isLoadingAssets || !!maxBalance);

  // Heights that feed the mobile private amount padding below. Only measured
  // on phones; desktop, web and tablet never read them.
  // The regular card height is read only when the private tab renders (which
  // re-renders anyway), so a ref spares the regular tab an extra render of
  // this page after every card layout.
  const regularBalanceCardHeightRef = useRef<number | undefined>(undefined);
  const handleRegularBalanceCardLayout = useCallback(
    (event: LayoutChangeEvent) => {
      regularBalanceCardHeightRef.current = event.nativeEvent.layout.height;
    },
    [],
  );
  const [privateSendFooterHelpHeight, handlePrivateSendFooterHelpLayout] =
    useMeasuredHeight();
  const [privateSendQuoteCardHeight, handlePrivateSendQuoteCardLayout] =
    useMeasuredHeight();

  const renderBalanceCard = useMemo(() => {
    if (!showBalanceCardRow) return null;

    return (
      <XStack
        bg="$bgStrong"
        borderRadius="$3"
        px="$3"
        py={AMOUNT_INFO_CARD_PADDING_Y_TOKEN}
        alignItems="center"
        width="100%"
        onLayout={
          isMobileAmountLayout ? handleRegularBalanceCardLayout : undefined
        }
        {...(platformEnv.isNativeIOS
          ? {
              // Keep the card on one native layer while its ancestors follow
              // the keyboard. Fabric can otherwise commit flattened child
              // frames before the card background during the layout animation.
              collapsable: false,
              shouldRasterizeIOS: true,
            }
          : {})}
      >
        {renderBalanceRowContent()}
      </XStack>
    );
  }, [
    handleRegularBalanceCardLayout,
    isMobileAmountLayout,
    renderBalanceRowContent,
    showBalanceCardRow,
  ]);

  const renderPrivateSendQuoteCard = useMemo(() => {
    if (sendMode !== ESendMode.PRIVATE) return null;
    const showPrivateSendQuoteSkeleton = isPrivateSendQuoteRefreshing;
    const toTokenSymbol =
      privateSendQuote?.toTokenInfo.symbol ?? privateSendToken?.symbol ?? '';
    const privateSendQuoteToAmount = privateSendQuote?.toAmount;
    // No estimate (no amount yet, or no quote for it) reads "--", as on
    // phones, not a confident "0"
    const estimatedReceivedAmount =
      privateSendQuoteToAmount &&
      isPositivePrivateSendAmount(privateSendQuoteToAmount)
        ? privateSendQuoteToAmount
        : undefined;
    const privateSendProviderName =
      privateSendQuote?.info.providerName ?? privateSendQuote?.info.provider;
    const privateSendProviderIcon = privateSendQuote?.info.providerLogo;
    const canSelectPrivateSendProvider =
      (scopedPrivateSendQuoteResult?.quotes.length ?? 0) > 1;
    // Mirrors when the provider row draws its chevron
    const showsPrivateSendProviderChevron =
      canSelectPrivateSendProvider &&
      !!privateSendToken &&
      !!(privateSendProviderName || privateSendProviderIcon);
    const toTokenPrice =
      privateSendQuote?.toTokenInfo.price ?? privateSendToken?.price;
    const toFiatValue =
      toTokenPrice &&
      privateSendQuoteToAmount &&
      isPositivePrivateSendAmount(privateSendQuoteToAmount)
        ? new BigNumber(privateSendQuoteToAmount)
            .multipliedBy(toTokenPrice)
            .toFixed()
        : undefined;
    const estimatedReceivedTitle = intl.formatMessage({
      id: ETranslations.private_send_estimated_received,
    });
    const estimatedReceivedTooltip = intl.formatMessage({
      id: ETranslations.private_send_est_received_tooltips,
    });
    const formattedArrivalDuration = formatSwapQuoteDuration({
      estTime: privateSendQuote?.estTime,
      estimatedTime: privateSendQuote?.estimatedTime,
    });
    const handleTogglePrivateSendQuoteDetails = () => {
      if (!isPrivateSendQuoteDetailsExpanded) {
        void (async () => {
          await dismissAmountInputKeyboardBeforeOverlayOpen();
          setIsPrivateSendQuoteDetailsExpanded((expanded) => !expanded);
        })();
        return;
      }
      setIsPrivateSendQuoteDetailsExpanded((expanded) => !expanded);
    };

    // The values line up on one right edge, left of the chevrons the
    // summary and the provider rows end with (20px, 4px past the edge)
    const renderPrivateSendQuoteDetails = (
      <>
        <XStack
          h={PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT}
          alignItems="center"
          justifyContent="space-between"
          pr="$4"
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.private_send_arrival_in,
            })}
          </SizableText>
          {showPrivateSendQuoteSkeleton ? (
            <Skeleton h="$4" w="$16" />
          ) : (
            <SizableText
              size="$bodyMdMedium"
              color={formattedArrivalDuration ? '$text' : '$textSubdued'}
            >
              {formattedArrivalDuration
                ? `~ ${formattedArrivalDuration}`
                : '--'}
            </SizableText>
          )}
        </XStack>
        {isPrivateSendQuoteRefreshing ? (
          <XStack
            h={PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT}
            width="100%"
            alignItems="center"
            justifyContent="space-between"
          >
            <SwapProviderInfoItemTitleContentMemo titleOpensFeeInfo />
            <XStack flex={1} justifyContent="flex-end" minWidth={0}>
              <SwapQuoteResultRate
                isLoading
                quoting
                showLoadingText={false}
                fromToken={privateSendToken}
                toToken={privateSendToken}
                refreshAction={refreshPrivateSendQuote}
                canOpenResult={false}
              />
            </XStack>
          </XStack>
        ) : (
          <YStack
            h={PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT}
            width="100%"
            justifyContent="center"
            pr={showsPrivateSendProviderChevron ? undefined : '$4'}
          >
            <SwapProviderInfoItem
              isBest={privateSendQuote?.isBest}
              providerIcon={privateSendProviderIcon ?? ''}
              providerName={privateSendProviderName ?? ''}
              fromToken={privateSendToken}
              toToken={privateSendToken}
              showEmptyPlaceholder
              titleOpensFeeInfo
              // Only its "--" placeholder, which then reads as no value
              valueProps={
                privateSendToken &&
                (privateSendProviderName || privateSendProviderIcon)
                  ? undefined
                  : { color: '$textSubdued' }
              }
              onPress={
                canSelectPrivateSendProvider
                  ? openPrivateSendProviderSelector
                  : undefined
              }
            />
          </YStack>
        )}
      </>
    );

    const privateSendQuoteSummary = (
      <>
        <XStack
          // Large screens: one line as tall as the detail rows (the fiat
          // value sits beside the amount rather than under it), so expanded
          // the three rows keep one rhythm instead of the first standing 10px
          // apart, held open for a second line
          minHeight={
            media.gtMd
              ? PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT
              : PRIVATE_SEND_QUOTE_SUMMARY_ROW_MIN_HEIGHT
          }
          alignItems="center"
          justifyContent="space-between"
          gap="$3"
        >
          <XStack
            alignItems="center"
            gap="$2"
            // The dashed underline hangs below the label's line; left out of
            // the centering, the label sits on the value's baseline
            mb="$-0.5"
          >
            <DashText
              size="$bodyMd"
              color="$textSubdued"
              dashColor="$textSubdued"
              dashThickness={0.5}
              tooltip={estimatedReceivedTooltip}
              tooltipTitle={estimatedReceivedTitle}
              onPress={dismissAmountInputKeyboardBeforeOverlayOpen}
            >
              {estimatedReceivedTitle}
            </DashText>
            {/* Only once there's a quote to refresh: a faded, dead button
                before that is noise next to the label */}
            {canFetchPrivateSendQuote ? (
              <SwapRefreshButtonBase
                refreshAction={refreshPrivateSendQuote}
                disabled={isPrivateSendQuoteRefreshing || isSubmitting}
                isRefreshQuote={isPrivateSendQuoteRefreshing}
                isLoading={isPrivateSendQuoteRefreshing}
                isFocused={isRouteFocused}
              />
            ) : null}
          </XStack>
          <XStack
            alignItems="center"
            justifyContent="flex-end"
            flexShrink={1}
            minWidth={0}
            px="$1"
            py="$1"
            mr="$-1"
            borderRadius="$2"
            borderCurve="continuous"
            userSelect="none"
            hitSlop={NATIVE_HIT_SLOP}
            role="button"
            aria-expanded={isPrivateSendQuoteDetailsExpanded}
            focusable
            cursor="default"
            hoverStyle={{ bg: '$bgHover' }}
            pressStyle={{ bg: '$bgActive' }}
            focusVisibleStyle={{
              outlineColor: '$focusRing',
              outlineWidth: 2,
              outlineStyle: 'solid',
              outlineOffset: 1,
            }}
            onPress={handleTogglePrivateSendQuoteDetails}
            {...(!platformEnv.isNative && {
              onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                handleTogglePrivateSendQuoteDetails();
              },
            })}
          >
            {showPrivateSendQuoteSkeleton ? (
              <Skeleton h="$4" w="$24" />
            ) : (
              <Stack
                flexDirection={media.gtMd ? 'row' : 'column'}
                alignItems={media.gtMd ? 'center' : 'flex-end'}
                gap={media.gtMd ? '$1.5' : undefined}
                flexShrink={1}
                minWidth={0}
              >
                <SizableText
                  size="$bodyMdMedium"
                  color={estimatedReceivedAmount ? '$text' : '$textSubdued'}
                  textAlign="right"
                  numberOfLines={1}
                  maxWidth="100%"
                >
                  {estimatedReceivedAmount ? (
                    <NumberSizeableText
                      size="$bodyMdMedium"
                      formatter="balance"
                    >
                      {estimatedReceivedAmount}
                    </NumberSizeableText>
                  ) : (
                    '--'
                  )}
                  {estimatedReceivedAmount && toTokenSymbol
                    ? ` ${toTokenSymbol}`
                    : ''}
                </SizableText>
                {toFiatValue ? (
                  <XStack
                    alignItems="center"
                    justifyContent="flex-end"
                    gap="$1"
                    flexShrink={1}
                    minWidth={0}
                    maxWidth="100%"
                  >
                    <NumberSizeableText
                      size="$bodyMd"
                      color="$textSubdued"
                      formatter="value"
                      formatterOptions={{ currency: currencySymbol }}
                      numberOfLines={1}
                    >
                      {toFiatValue}
                    </NumberSizeableText>
                  </XStack>
                ) : null}
              </Stack>
            )}
            {/* The provider row's chevron: same size, same 4px past the
                edge, so the two line up */}
            <Stack
              transition="quick"
              rotate={isPrivateSendQuoteDetailsExpanded ? '0deg' : '-90deg'}
              transformOrigin="center"
              mr="$-1"
            >
              <Icon
                name="ChevronDownSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            </Stack>
          </XStack>
        </XStack>
        <Accordion
          type="single"
          collapsible
          value={
            isPrivateSendQuoteDetailsExpanded
              ? PRIVATE_SEND_QUOTE_ACCORDION_VALUE
              : ''
          }
        >
          <Accordion.Item value={PRIVATE_SEND_QUOTE_ACCORDION_VALUE}>
            <Accordion.HeightAnimator transition="quick">
              <Accordion.Content unstyled>
                {renderPrivateSendQuoteDetails}
              </Accordion.Content>
            </Accordion.HeightAnimator>
          </Accordion.Item>
        </Accordion>
      </>
    );
    // The page's one amount card wraps the quote
    if (isInAppKeypad) return privateSendQuoteSummary;

    return (
      <YStack
        // Large screens: the regular balance card's surface and padding, so
        // turning private send on unfolds the quote in the same card and the
        // balance row (with its private send switch) stays put
        bg={media.gtMd ? '$bgStrong' : '$bgSubdued'}
        borderRadius="$3"
        px={media.gtMd ? '$3' : '$4'}
        py={AMOUNT_INFO_CARD_PADDING_Y_TOKEN}
        width="100%"
        onLayout={
          isMobilePrivateSendLayout
            ? handlePrivateSendQuoteCardLayout
            : undefined
        }
      >
        {/* Large screens: the quote and its divider unfold above the
            balance row as private send turns on, from the regular card's
            height */}
        <UnfoldOnMount
          enabled={media.gtMd && isPrivateSendTurnedOnRef.current}
          durationMs={MOTION_ENTER_MS}
          easing={PRIVATE_SEND_UNFOLD_EASING_CSS}
        >
          {privateSendQuoteSummary}
          {showBalanceCardRow ? (
            <Stack
              h={PRIVATE_SEND_QUOTE_DIVIDER_HEIGHT_TOKEN}
              bg={media.gtMd ? AMOUNT_CARD_DIVIDER_COLOR : '$borderSubdued'}
              // Large screens: 2px above center in its gap, as the token
              // icon under it starts nearer its row's top than the text
              // above ends to its row's bottom (11px clear each side)
              mt={
                media.gtMd ? '$1.5' : PRIVATE_SEND_QUOTE_DIVIDER_MARGIN_Y_TOKEN
              }
              mb={
                media.gtMd ? '$2.5' : PRIVATE_SEND_QUOTE_DIVIDER_MARGIN_Y_TOKEN
              }
            />
          ) : null}
        </UnfoldOnMount>
        {showBalanceCardRow ? (
          <>
            <XStack
              // Large screens: as tall as the regular card's row, so the
              // private send switch on it stays put
              h={media.gtMd ? undefined : PRIVATE_SEND_QUOTE_BALANCE_ROW_HEIGHT}
              alignItems="center"
              width="100%"
            >
              {renderBalanceRowContent()}
            </XStack>
          </>
        ) : null}
      </YStack>
    );
  }, [
    currencySymbol,
    dismissAmountInputKeyboardBeforeOverlayOpen,
    handlePrivateSendQuoteCardLayout,
    intl,
    isMobilePrivateSendLayout,
    media.gtMd,
    isPrivateSendQuoteRefreshing,
    isPrivateSendQuoteDetailsExpanded,
    isRouteFocused,
    isSubmitting,
    privateSendQuote,
    scopedPrivateSendQuoteResult?.quotes.length,
    privateSendToken,
    openPrivateSendProviderSelector,
    renderBalanceRowContent,
    refreshPrivateSendQuote,
    sendMode,
    showBalanceCardRow,
    canFetchPrivateSendQuote,
    isInAppKeypad,
  ]);

  const shouldUseScrollablePrivateSendBody =
    isPrivateSendMode && !isMobilePrivateSendLayout;
  // Normal (non-private) send on small native screens: the auto-switch alert,
  // derive-type selector, balance card and Preview button all live in the
  // keyboard-avoiding Page.Footer while the centered amount input lives in a
  // non-scrollable Page.Body. On short devices (e.g. iPhone SE) with the
  // keyboard up there isn't enough height, so the lifted footer content
  // overlapped the body and the amount hint was drawn over the alert
  // (the "已自动切换地址格式" tip). Route this case through the same
  // keyboard-aware scrollable body used by tablet private send so the content
  // can reflow/scroll instead of overlapping.
  const isMobileNormalSendScrollable =
    !isPrivateSendMode && isMobileAmountLayout;
  // Large screens keep this one body in both modes, the card in it: turning
  // private send on or off then doesn't remount the amount form (its hint
  // line grew back from nothing, dipping the amount 13px as the quote
  // unfolded)
  const shouldUseScrollableAmountBody =
    shouldUseScrollablePrivateSendBody ||
    isMobileNormalSendScrollable ||
    media.gtMd;
  const shouldHidePrivateSendFooterHelp =
    isMobilePrivateSendLayout && isAmountInputFocused;

  const renderPrivateSendFooterHelp = useMemo(() => {
    if (sendMode !== ESendMode.PRIVATE || shouldHidePrivateSendFooterHelp) {
      return null;
    }
    return (
      <YStack
        width="100%"
        alignItems="center"
        gap={PRIVATE_SEND_FOOTER_HELP_GAP_TOKEN}
        // Large screens: one caption line over the quote card (wrapping only
        // when it must), in line with the text inside the card
        $gtMd={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: '$2',
          rowGap: '$0.5',
          px: '$3',
        }}
        onLayout={
          isMobilePrivateSendLayout
            ? handlePrivateSendFooterHelpLayout
            : undefined
        }
      >
        <SizableText
          testID="private-send-third-party-notice"
          size="$bodySm"
          color="$textSubdued"
          textAlign="center"
          $gtMd={{ textAlign: 'left' }}
        >
          {intl.formatMessage({
            id: ETranslations.private_send_third_party_notice__desc,
          })}
        </SizableText>
        <DashText
          testID="private-send-how-it-works"
          size="$bodySm"
          color="$textSubdued"
          dashColor="$textSubdued"
          dashThickness={0.5}
          cursor="default"
          role="button"
          hoverStyle={{ color: '$text' }}
          pressStyle={{ opacity: 0.7 }}
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: 2,
          }}
          onPress={() => {
            void openPrivateSendGuide();
          }}
          {...(!platformEnv.isNative && {
            tabIndex: 0,
            onKeyDown: (event: ReactKeyboardEvent<HTMLSpanElement>) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              void openPrivateSendGuide();
            },
          })}
        >
          {intl.formatMessage({ id: ETranslations.private_send_how_it_works })}
        </DashText>
      </YStack>
    );
  }, [
    handlePrivateSendFooterHelpLayout,
    intl,
    isMobilePrivateSendLayout,
    openPrivateSendGuide,
    sendMode,
    shouldHidePrivateSendFooterHelp,
  ]);

  // One amount card, identical in both modes
  // (private send's quote lives under the amount instead), so turning
  // private send on or off moves nothing here.
  const renderKeypadAmountCard = showBalanceCardRow ? (
    <YStack
      bg="$bgStrong"
      // Same corner radius as the 50pt buttons below (half their height)
      borderRadius={25}
      borderCurve="continuous"
      px="$4"
      py={AMOUNT_INFO_CARD_PADDING_Y_TOKEN}
      width="100%"
    >
      <XStack
        h={PRIVATE_SEND_QUOTE_BALANCE_ROW_HEIGHT}
        alignItems="center"
        width="100%"
      >
        {renderBalanceRowContent()}
      </XStack>
    </YStack>
  ) : null;

  // Mobile private send keeps the amount where the regular tab shows it; the
  // geometry lives in privateSendAmountLayoutUtils.ts (OK-63409). Private-only
  // pieces are measured so wrapped copy or an expanded quote card stay exact.
  // The regular balance card is measured while the regular tab is shown and
  // falls back to its token-derived height when the page opens in private mode.
  // While the keyboard is up the body is only a few hundred points tall, so the
  // padding is dropped and the amount simply centers in what is left.
  const mobilePrivateSendAmountColumnPaddingTop = useMemo(() => {
    const bodyPaddingY = spaceValue(MOBILE_AMOUNT_BODY_PADDING_Y_TOKEN);
    // The in-app keypad is always up, so the page is
    // always in its "keyboard up" geometry
    if (!isMobilePrivateSendLayout || isAmountInputFocused || isInAppKeypad)
      return bodyPaddingY;
    const cardPaddingY = spaceValue(AMOUNT_INFO_CARD_PADDING_Y_TOKEN);
    const quoteCardHeight =
      privateSendQuoteCardHeight ??
      estimatePrivateSendQuoteCardHeight({
        cardPaddingY,
        summaryRowMinHeight: PRIVATE_SEND_QUOTE_SUMMARY_ROW_MIN_HEIGHT,
        detailRowHeight: PRIVATE_SEND_QUOTE_DETAIL_ROW_HEIGHT,
        detailRowCount: PRIVATE_SEND_QUOTE_DETAIL_ROW_COUNT,
        isDetailsExpanded: isPrivateSendQuoteDetailsExpanded,
        showBalanceRow: showBalanceCardRow,
        dividerHeight: sizeValue(PRIVATE_SEND_QUOTE_DIVIDER_HEIGHT_TOKEN),
        dividerMarginY: spaceValue(PRIVATE_SEND_QUOTE_DIVIDER_MARGIN_Y_TOKEN),
        balanceRowHeight: PRIVATE_SEND_QUOTE_BALANCE_ROW_HEIGHT,
      });
    let regularCardHeight = 0;
    if (showBalanceCardRow) {
      regularCardHeight =
        regularBalanceCardHeightRef.current ??
        sizeValue(BALANCE_CARD_ICON_SIZE_TOKEN) + cardPaddingY * 2;
    }
    return (
      bodyPaddingY +
      getMobilePrivateSendAmountTopOffset({
        footerHelpHeight:
          privateSendFooterHelpHeight ??
          getPrivateSendFooterHelpFallbackHeight(),
        footerActionsGap: spaceValue(PRIVATE_SEND_FOOTER_ACTIONS_GAP_TOKEN),
        quoteCardHeight,
        regularBalanceCardHeight: regularCardHeight,
        bodyGap: spaceValue(MOBILE_AMOUNT_BODY_GAP_TOKEN),
        bottomInfoGap: spaceValue(MOBILE_AMOUNT_BOTTOM_INFO_GAP_TOKEN),
      })
    );
  }, [
    isAmountInputFocused,
    isMobilePrivateSendLayout,
    isPrivateSendQuoteDetailsExpanded,
    isInAppKeypad,
    privateSendFooterHelpHeight,
    privateSendQuoteCardHeight,
    showBalanceCardRow,
  ]);

  const insufficientLabel = intl.locale.startsWith('zh')
    ? '超过 PQ 单笔测试上限'
    : 'Above PQ test limit';
  const balanceLabel = pqLimit
    ? insufficientLabel
    : intl.formatMessage({ id: ETranslations.insufficient_funds__action });
  const footerConfirmText = isInsufficientBalance
    ? balanceLabel
    : intl.formatMessage({
        id: ETranslations.send_preview_button,
      });
  const isInsufficientActionAvailable = showSwapButton || showBuyButton;

  let renderInsufficientPrimaryButton: ReactNode = null;
  if (showSwapButton) {
    renderInsufficientPrimaryButton = (
      <Button
        testID={SendTestIDs.swapTokenButton}
        variant="primary"
        onPress={handleSwapToken}
        flexGrow={1}
        flexShrink={1}
        textEllipsis
      >
        {`${intl.formatMessage({
          id: ETranslations.global_swap,
        })} ${tokenSymbol}`}
      </Button>
    );
  } else if (showBuyButton) {
    renderInsufficientPrimaryButton = (
      <Button
        testID={SendTestIDs.buyTokenButton}
        variant="primary"
        onPress={handleBuyToken}
        loading={isBuyLoading}
        flexGrow={1}
        flexShrink={1}
        textEllipsis
        $md={
          {
            size: 'large',
          } as any
        }
      >
        {`${intl.formatMessage({
          id: ETranslations.global_buy,
        })} ${tokenSymbol}`}
      </Button>
    );
  }

  // A private send that can't go says why on the
  // button instead of under the amount
  const privateSendBlockReason =
    isInAppKeypad &&
    isPrivateSendMode &&
    isSubmitDisabled &&
    !isAmountTyping &&
    !isAmountZeroOrEmpty
      ? (privateSendQuoteError ?? amountErrorMessage)
      : undefined;
  // The reason reads as text (subdued, ~4.5:1), not
  // as a disabled button's label (textDisabled is too faint to read)
  const renderPrivateSendBlockReason = privateSendBlockReason ? (
    <XStack
      flex={1}
      h={50}
      px="$5"
      borderRadius="$full"
      borderCurve="continuous"
      bg="$neutral2"
      alignItems="center"
      justifyContent="center"
      role="alert"
    >
      <SizableText
        size="$bodyLgMedium"
        color="$textSubdued"
        numberOfLines={1}
        textAlign="center"
      >
        {privateSendBlockReason}
      </SizableText>
    </XStack>
  ) : null;
  const renderPrivateSendFooterButtons = isInsufficientActionAvailable ? (
    <>
      {renderInsufficientPrimaryButton}
      <Button
        testID={SendTestIDs.insufficientFundsButton}
        disabled
        flexGrow={1}
        flexShrink={1}
        textEllipsis
        $md={
          {
            size: 'large',
          } as any
        }
      >
        {intl.formatMessage({
          id: ETranslations.insufficient_funds__action,
        })}
      </Button>
    </>
  ) : (
    (renderPrivateSendBlockReason ?? (
      <Button
        testID="page-footer-confirm"
        variant="primary"
        onPress={() => {
          void handleConfirm();
        }}
        disabled={isSubmitDisabled}
        loading={isSubmitting}
        flexGrow={1}
        flexShrink={1}
        textEllipsis
        $md={
          {
            size: 'large',
          } as any
        }
      >
        {footerConfirmText}
      </Button>
    ))
  );

  const renderDefaultInsufficientFooterButtons = (
    <XStack gap="$2.5" flex={1}>
      {renderInsufficientPrimaryButton}
      <Button
        testID={SendTestIDs.insufficientFundsButton}
        disabled
        flexGrow={1}
        flexShrink={1}
        textEllipsis
        $md={
          {
            size: 'large',
          } as any
        }
      >
        {intl.formatMessage({
          id: ETranslations.insufficient_funds__action,
        })}
      </Button>
    </XStack>
  );

  let renderFooterActions: ReactNode;
  if (sendMode === ESendMode.PRIVATE) {
    renderFooterActions = (
      <Stack
        p="$5"
        gap={PRIVATE_SEND_FOOTER_ACTIONS_GAP_TOKEN}
        bg="$bgApp"
        $gtMd={{ flexDirection: 'row', alignItems: 'center' }}
      >
        <XStack
          gap="$2.5"
          width="100%"
          $gtMd={{
            width: 'auto',
            ml: 'auto',
          }}
        >
          {renderPrivateSendFooterButtons}
        </XStack>
        {media.gtMd ? null : renderPrivateSendFooterHelp}
      </Stack>
    );
  } else if (balanceRetryLabel) {
    renderFooterActions = (
      <Page.FooterActions
        onConfirm={privateBalance?.reload}
        onConfirmText={balanceRetryLabel}
        confirmButtonProps={{ loading: isPrivateBalanceLoading }}
      />
    );
  } else if (isInsufficientActionAvailable) {
    renderFooterActions = (
      <Page.FooterActions
        confirmButton={renderDefaultInsufficientFooterButtons}
      />
    );
  } else {
    renderFooterActions = (
      <Page.FooterActions
        onConfirm={handleConfirm}
        onConfirmText={footerConfirmText}
        confirmButtonProps={{
          disabled: isSubmitDisabled,
          loading: isSubmitting,
        }}
      />
    );
  }

  // Private send's quote is one line under the
  // amount (on the hint row, so it never moves the amount); the rest of the
  // quote, the provider and the third-party notice open from it.
  const privateSendReceivedAmount =
    privateSendQuote?.toAmount &&
    isPositivePrivateSendAmount(privateSendQuote.toAmount)
      ? privateSendQuote.toAmount
      : undefined;
  const privateSendReceivedSymbol =
    privateSendQuote?.toTokenInfo.symbol ?? privateSendToken?.symbol ?? '';
  const privateSendEstimatedReceivedTitle = intl.formatMessage({
    id: ETranslations.private_send_estimated_received,
  });
  const openPrivateSendQuoteDetails = () => {
    const arrival = formatSwapQuoteDuration({
      estTime: privateSendQuote?.estTime,
      estimatedTime: privateSendQuote?.estimatedTime,
    });
    const toPrice =
      privateSendQuote?.toTokenInfo.price ?? privateSendToken?.price;
    const toFiat =
      toPrice && privateSendReceivedAmount
        ? new BigNumber(privateSendReceivedAmount)
            .multipliedBy(toPrice)
            .toFixed()
        : undefined;
    const canPickProvider =
      (scopedPrivateSendQuoteResult?.quotes.length ?? 0) > 1;
    const providerName =
      privateSendQuote?.info.providerName ??
      privateSendQuote?.info.provider ??
      '';
    const providerLogo = privateSendQuote?.info.providerLogo;
    // With no estimate, say why in the words the page's button uses
    const noEstimateReason = privateSendReceivedAmount
      ? undefined
      : (privateSendQuoteError ?? amountErrorMessage);
    const dialog = Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.private_send_private_send,
      }),
      // The header close and the swipe already dismiss; a full-width button
      // that only closes would outweigh everything the sheet explains
      showFooter: false,
      renderContent: (
        <YStack>
          {/* What arrives; why it can be less unfolds from its label */}
          <EstimatedReceivedBlock
            title={privateSendEstimatedReceivedTitle}
            note={intl.formatMessage({
              id: ETranslations.private_send_est_received_tooltips,
            })}
            after={
              <>
                <YStack mt="$4">
                  <XStack
                    h="$9"
                    alignItems="center"
                    justifyContent="space-between"
                  >
                    <SizableText size="$bodyMd" color="$textSubdued">
                      {intl.formatMessage({
                        id: ETranslations.private_send_arrival_in,
                      })}
                    </SizableText>
                    <SizableText
                      size="$bodyMdMedium"
                      color={arrival ? '$text' : '$textSubdued'}
                    >
                      {arrival ? `~ ${arrival}` : '--'}
                    </SizableText>
                  </XStack>
                  {/* The whole row picks the provider, not only its name */}
                  <XStack
                    h="$9"
                    alignItems="center"
                    justifyContent="space-between"
                    gap="$3"
                    role={canPickProvider ? 'button' : undefined}
                    hitSlop={
                      canPickProvider ? { top: 4, bottom: 4 } : undefined
                    }
                    pressStyle={canPickProvider ? { opacity: 0.6 } : undefined}
                    onPress={
                      canPickProvider
                        ? () => {
                            void (async () => {
                              await dialog.close();
                              await openPrivateSendProviderSelector();
                            })();
                          }
                        : undefined
                    }
                  >
                    <SwapProviderInfoItemTitleContentMemo />
                    <XStack alignItems="center" flexShrink={1}>
                      {providerName || providerLogo ? (
                        <>
                          {privateSendQuote?.isBest ? (
                            <Badge badgeSize="sm" badgeType="success" mr="$2">
                              {intl.formatMessage({
                                id: ETranslations.global_best,
                              })}
                            </Badge>
                          ) : null}
                          {providerLogo ? (
                            <Stack w="$5" h="$5" mr="$1.5">
                              <Image
                                source={{ uri: providerLogo }}
                                w="$5"
                                h="$5"
                                borderRadius="$1"
                              />
                              <Stack
                                position="absolute"
                                top={0}
                                left={0}
                                right={0}
                                bottom={0}
                                borderRadius="$1"
                                borderWidth="$px"
                                borderColor="$borderSubdued"
                                pointerEvents="none"
                              />
                            </Stack>
                          ) : null}
                          <SizableText
                            size="$bodyMdMedium"
                            numberOfLines={1}
                            flexShrink={1}
                          >
                            {providerName}
                          </SizableText>
                        </>
                      ) : (
                        <SizableText size="$bodyMdMedium" color="$textSubdued">
                          --
                        </SizableText>
                      )}
                      {canPickProvider ? (
                        <Icon
                          name="ChevronRightSmallOutline"
                          size="$5"
                          color="$iconSubdued"
                          mr="$-1"
                        />
                      ) : null}
                    </XStack>
                  </XStack>
                </YStack>
                {/* Who runs it and where to learn more, kept as one footnote */}
                <YStack mt="$4" gap="$1" alignItems="flex-start">
                  <SizableText size="$bodySm" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.private_send_third_party_notice__desc,
                    })}
                  </SizableText>
                  <XStack
                    role="button"
                    // 16pt line → 44pt target; the notice above is plain text
                    hitSlop={{ top: 10, bottom: 18, left: 8, right: 8 }}
                    pressStyle={{ opacity: 0.6 }}
                    onPress={() => {
                      void (async () => {
                        await dialog.close();
                        await openPrivateSendGuide();
                      })();
                    }}
                  >
                    <DashText
                      size="$bodySm"
                      color="$textSubdued"
                      dashColor="$textSubdued"
                      dashThickness={0.5}
                    >
                      {intl.formatMessage({
                        id: ETranslations.private_send_how_it_works,
                      })}
                    </DashText>
                  </XStack>
                </YStack>
              </>
            }
          >
            <SizableText
              mt="$1"
              size="$heading2xl"
              color={privateSendReceivedAmount ? '$text' : '$textSubdued'}
              numberOfLines={1}
            >
              {privateSendReceivedAmount ? (
                <NumberSizeableText size="$heading2xl" formatter="balance">
                  {privateSendReceivedAmount}
                </NumberSizeableText>
              ) : (
                '--'
              )}
              {privateSendReceivedAmount && privateSendReceivedSymbol
                ? ` ${privateSendReceivedSymbol}`
                : ''}
            </SizableText>
            {toFiat ? (
              <NumberSizeableText
                size="$bodyMd"
                color="$textSubdued"
                formatter="value"
                formatterOptions={{ currency: currencySymbol }}
              >
                {toFiat}
              </NumberSizeableText>
            ) : null}
            {noEstimateReason ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {noEstimateReason}
              </SizableText>
            ) : null}
          </EstimatedReceivedBlock>
        </YStack>
      ),
    });
  };
  let renderPrivateSendReceiveLine: ReactNode = null;
  if (isInAppKeypad && sendMode === ESendMode.PRIVATE) {
    renderPrivateSendReceiveLine =
      isAmountZeroOrEmpty && minAmountHint ? (
        // Before any amount, the minimum is the useful line (once known)
        <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
          {minAmountHint}
        </SizableText>
      ) : (
        <XStack
          alignItems="center"
          gap="$1"
          role="button"
          // 20pt line → 44pt target; little above so it never meets the
          // fiat toggle, the rest below where the column is empty
          hitSlop={{ top: 8, bottom: 16, left: 8, right: 8 }}
          pressStyle={{ opacity: 0.6 }}
          onPress={openPrivateSendQuoteDetails}
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {privateSendEstimatedReceivedTitle}
          </SizableText>
          {isPrivateSendQuoteRefreshing && !isAmountZeroOrEmpty ? (
            <Skeleton h="$4" w="$16" />
          ) : (
            <SizableText
              size="$bodyMdMedium"
              color={privateSendReceivedAmount ? '$text' : '$textSubdued'}
            >
              {privateSendReceivedAmount ? (
                <NumberSizeableText size="$bodyMdMedium" formatter="balance">
                  {privateSendReceivedAmount}
                </NumberSizeableText>
              ) : (
                '--'
              )}
              {privateSendReceivedAmount && privateSendReceivedSymbol
                ? ` ${privateSendReceivedSymbol}`
                : ''}
            </SizableText>
          )}
          <Icon
            name="ChevronRightSmallOutline"
            size="$4"
            color="$iconSubdued"
          />
        </XStack>
      );
  }

  const renderAmountFormContent = (
    <Form form={form}>
      {/* The field is held to the input's height,
          so its hint/error line hangs below without moving the amount;
          private send's quote line joins the centered block and fades in
          once the amount has nearly finished gliding up */}
      {isInAppKeypad && !isNFT ? (
        <YStack>
          <YStack height={amountInputHeight}>{renderAmountInput}</YStack>
          {renderPrivateSendReceiveLine ? (
            <Animated.View
              entering={MOTION_MICRO_ENTERING_AFTER_EXIT}
              exiting={MOTION_MICRO_EXITING}
            >
              <XStack pt="$1.5" justifyContent="center">
                {renderPrivateSendReceiveLine}
              </XStack>
            </Animated.View>
          ) : null}
        </YStack>
      ) : (
        <>{isNFT ? renderNFTAmountInput : renderAmountInput}</>
      )}
      {isLightningNetwork && lnUnit ? (
        <XStack justifyContent="center" mt="$2">
          <LightningUnitSwitch
            value={lnUnit}
            onChange={(v) => {
              setLnUnit(v as ELightningUnit);
              if (!isUseFiat) {
                form.setValue(
                  'amount',
                  v === ELightningUnit.BTC
                    ? chainValueUtils.convertSatsToBtc(form.getValues('amount'))
                    : chainValueUtils.convertBtcToSats(
                        form.getValues('amount'),
                      ),
                );
                if (form.formState.isDirty) {
                  setTimeout(() => {
                    void form.trigger('amount');
                  }, 100);
                }
              }
            }}
          />
        </XStack>
      ) : null}
    </Form>
  );

  const renderInputRelatedInfoContent = (
    <>
      <HeightTransition hide={!displayTxMessageForm}>
        <Form form={form}>
          <Form.Field
            name="txMessage"
            label={intl.formatMessage({
              id: recipientIsContract
                ? ETranslations.global_contract_call
                : ETranslations.global_hex_data,
            })}
            optional
            rules={{
              validate: validateTxMessage,
            }}
            description={
              txMessageDescription ? (
                <SizableText size="$bodySm" color="$textSubdued">
                  {`${txMessageDescription} `}
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    textDecorationLine="underline"
                    onPress={showTxMessageRawData}
                  >
                    {txMessageViewActionLabel}
                  </SizableText>
                </SizableText>
              ) : undefined
            }
            labelAddon={
              <Button
                testID={SendTestIDs.hexDataFaqButton}
                size="small"
                variant="tertiary"
                onPress={showTxMessageFaq}
              >
                {intl.formatMessage({
                  id: recipientIsContract
                    ? ETranslations.global_hex_data_default_faq
                    : ETranslations.global_hex_data_faq,
                })}
              </Button>
            }
          >
            <TextArea
              testID={SendTestIDs.hexDataInput}
              {...txMessageCompositionInputProps}
            >
              <TextAreaInput
                placeholder={intl.formatMessage({
                  id: recipientIsContract
                    ? ETranslations.global_hex_data_default
                    : ETranslations.global_hex_data_input_default,
                })}
              />
            </TextArea>
          </Form.Field>
        </Form>
      </HeightTransition>
      {renderAutoSwitchAlert}
      {extraContent}
    </>
  );

  const renderQuoteInfoContent = (
    <>
      {/* Large screens: the notice above the quote card rather than in
          the footer, which then stays as tall as the regular one, so the
          card (and the private send switch on it) doesn't move. It unfolds
          with the quote, its gap to the card inside it, so nothing jumps
          before the unfold starts */}
      {isPrivateSendMode && media.gtMd ? (
        <YStack>
          <UnfoldOnMount
            enabled={isPrivateSendTurnedOnRef.current}
            durationMs={MOTION_ENTER_MS}
            easing={PRIVATE_SEND_UNFOLD_EASING_CSS}
          >
            <YStack pb={MOBILE_AMOUNT_BOTTOM_INFO_GAP_TOKEN}>
              {renderPrivateSendFooterHelp}
            </YStack>
          </UnfoldOnMount>
          {renderPrivateSendQuoteCard}
        </YStack>
      ) : (
        <>
          {isPrivateSendMode ? renderPrivateSendQuoteCard : renderBalanceCard}
        </>
      )}
      {renderNFTInfoCard}
    </>
  );

  const renderBottomInfoContent = (
    <>
      {renderInputRelatedInfoContent}
      {renderQuoteInfoContent}
    </>
  );
  const renderMobilePrivateSendFooterInfoContent = (
    <>
      {extraContent}
      {renderPrivateSendQuoteCard}
      {renderNFTInfoCard}
    </>
  );
  const renderMobilePrivateSendAmountBodyContent = renderAutoSwitchAlert ? (
    <YStack width="100%" gap="$3">
      {renderAmountFormContent}
      {renderAutoSwitchAlert}
    </YStack>
  ) : (
    renderAmountFormContent
  );

  // With the keypad the amount column keeps the amount's full height: on a
  // page too short for it (an iPhone SE with Display Zoom, or a notice
  // stacked under the amount) the body scrolls instead of clipping it
  const amountColumnFlex = isInAppKeypad
    ? { flexGrow: 1, flexShrink: 0 }
    : { flex: 1 };
  let renderPageBody: ReactNode;
  // Private send keeps the regular body, so the
  // amount column is the same element and geometry in both modes
  if (
    isMobilePrivateSendLayout &&
    !platformEnv.isNativeAndroid &&
    !isInAppKeypad
  ) {
    renderPageBody = (
      <Page.Body minHeight={0} overflow="hidden">
        <ScrollView
          automaticallyAdjustKeyboardInsets={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          showsVerticalScrollIndicator={false}
          flex={1}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <YStack
            flexGrow={1}
            justifyContent="center"
            px="$5"
            pt={mobilePrivateSendAmountColumnPaddingTop}
            pb={MOBILE_AMOUNT_BODY_PADDING_Y_TOKEN}
            gap="$3"
          >
            {/* Refusals shake the amount */}
            {isInAppKeypad ? (
              <AmountRejectShake trigger={amountRejectTick}>
                {renderMobilePrivateSendAmountBodyContent}
              </AmountRejectShake>
            ) : (
              renderMobilePrivateSendAmountBodyContent
            )}
          </YStack>
        </ScrollView>
      </Page.Body>
    );
  } else if (shouldUseScrollableAmountBody || isMobileAmountLayout) {
    renderPageBody = (
      <Page.Body minHeight={0} overflow="hidden">
        {/* Keep the Android input's ancestors mounted across send modes so
            the native amount view does not flash while measuring again. */}
        <Keyboard.AwareScrollView
          onLayout={isInAppKeypad ? onAmountAreaLayout : undefined}
          enabled={!isMobilePrivateSendLayout}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={isMobilePrivateSendLayout ? 'none' : 'on-drag'}
          showsVerticalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1 }}
          bottomOffset={
            isInAppKeypad
              ? KEYPAD_SCROLL_BOTTOM_OFFSET
              : KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET
          }
        >
          <YStack
            px="$5"
            pt={
              isMobilePrivateSendLayout
                ? mobilePrivateSendAmountColumnPaddingTop
                : MOBILE_AMOUNT_BODY_PADDING_Y_TOKEN
            }
            // Large screens (private send): the quote card ends where the
            // regular balance card does, right above the footer's padding,
            // so the private send switch on it stays put
            pb={media.gtMd ? 0 : MOBILE_AMOUNT_BODY_PADDING_Y_TOKEN}
            gap={MOBILE_AMOUNT_BODY_GAP_TOKEN}
            flexGrow={1}
          >
            {/* Do NOT wrap the amount input in an onPress handler to dismiss
                the keyboard: the input is a Nitro HybridView that does not
                claim the RN touch responder, so a parent onPress also fires
                when tapping the input itself and immediately blurs it (the
                keyboard flashes up then closes). Keyboard dismissal is handled
                by `keyboardDismissMode="on-drag"` on the scroll view instead. */}
            <YStack
              {...amountColumnFlex}
              justifyContent="center"
              gap={isMobilePrivateSendLayout ? '$3' : undefined}
            >
              {/* Refusals shake the amount; turning
                  private send on or off glides it to its new center */}
              {isInAppKeypad ? (
                <Animated.View
                  layout={
                    isAmountGlideReady ? AMOUNT_GLIDE_TRANSITION : undefined
                  }
                >
                  <AmountRejectShake trigger={amountRejectTick}>
                    {renderAmountFormContent}
                  </AmountRejectShake>
                </Animated.View>
              ) : (
                renderAmountFormContent
              )}
              {isMobilePrivateSendLayout && !isInAppKeypad
                ? renderAutoSwitchAlert
                : null}
            </YStack>
            {isMobilePrivateSendLayout && !isInAppKeypad ? null : (
              <YStack gap={MOBILE_AMOUNT_BOTTOM_INFO_GAP_TOKEN}>
                {/* The amount card lives in the
                    footer in both modes */}
                {isInAppKeypad
                  ? renderInputRelatedInfoContent
                  : renderBottomInfoContent}
              </YStack>
            )}
          </YStack>
        </Keyboard.AwareScrollView>
      </Page.Body>
    );
  } else {
    renderPageBody = (
      <Page.Body px="$5" justifyContent="center">
        {renderAmountFormContent}
      </Page.Body>
    );
  }

  const footerContent = (
    <>
      {shouldUseScrollableAmountBody && !isInAppKeypad ? null : (
        <Stack px="$5" gap={MOBILE_AMOUNT_BOTTOM_INFO_GAP_TOKEN}>
          {/* Only the amount card, identical in both
              modes; private send's notice moved into its quote details */}
          {isInAppKeypad ? (
            <>{renderKeypadAmountCard}</>
          ) : (
            <>
              {isMobilePrivateSendLayout
                ? renderMobilePrivateSendFooterInfoContent
                : renderBottomInfoContent}
            </>
          )}
        </Stack>
      )}
      {/* The keypad zone takes over the button block: quick amounts while
          the amount is empty (100% is Max, so the balance card has no Max
          button), the primary button once there's an amount */}
      {isInAppKeypad ? (
        <AmountKeypadPanel
          showAction={
            // A native token that can be sent as 0 (a contract call on EVM,
            // say) gets its button as soon as anything is typed
            tokenInfo?.isNative && vaultSettings?.transferZeroNativeTokenEnabled
              ? keypadAmountValue !== ''
              : Number(keypadAmountValue) > 0
          }
          action={
            isPrivateSendMode ? (
              <Stack p="$5" bg="$bgApp">
                <XStack gap="$2.5" width="100%">
                  {renderPrivateSendFooterButtons}
                </XStack>
              </Stack>
            ) : (
              renderFooterActions
            )
          }
          shortcuts={[25, 50, 100].map((stage) => (
            <AmountKeypadShortcut
              key={stage}
              testID={`send-amount-shortcut-${stage}`}
              disabled={isMaxUnavailable}
              onPress={() => handleKeypadShortcut(stage)}
            >
              {`${stage}%`}
            </AmountKeypadShortcut>
          ))}
        >
          <Animated.View style={keysStyle}>
            <AmountKeypad
              testID="send-amount-keypad"
              size={keypadSize}
              value={keypadAmountValue}
              editor={amountEditor}
              onChange={handleKeypadAmountChange}
              maxDecimals={keypadMaxDecimals}
              onReject={handleAmountReject}
              disabled={isSubmitting}
              accessibilityAnnouncement={
                isUseFiat
                  ? `${currencySymbol}${keypadAmountValue || '0'}`
                  : `${keypadAmountValue || '0'} ${tokenSymbol ?? ''}`
              }
            />
          </Animated.View>
        </AmountKeypadPanel>
      ) : (
        renderFooterActions
      )}
    </>
  );
  const footerProps = isInAppKeypad
    ? {
        disableKeyboardAnimation: true,
        children: (
          <Animated.View style={liftStyle}>
            {/* Rising, it covers the end of the body */}
            <Stack bg="$bgApp">{footerContent}</Stack>
          </Animated.View>
        ),
      }
    : { children: footerContent };
  // Keep the direct footer until a private mode reset completes if support
  // changes while the page is open.
  const useDirectFooter =
    platformEnv.isNativeAndroid &&
    (showPrivateSendModeSwitch || isPrivateSendMode);

  return (
    <Page
      safeAreaEnabled
      directFooter={
        platformEnv.isNativeAndroid
          ? { enabled: useDirectFooter, ...footerProps }
          : undefined
      }
    >
      {/* One title in both modes: the switch on the amount card names
          the mode */}
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.enter_amount__title })}
      />

      {/* The private-send switch lives on the
          amount card instead */}
      {isInAppKeypad ? null : renderPrivateSendModeBand()}

      {privateSendRegionStatus === 'restricted' ? (
        <Stack px="$5" py="$2">
          <PrivacyRegionNotice
            feature="send"
            isChecking={privateSendRegion.isChecking}
            onRedetect={privateSendRegion.redetect}
          />
        </Stack>
      ) : null}

      {pqDualSign && account?.id ? (
        <SepoliaPaymentDetails
          key={account.id}
          accountId={account.id}
          submitting={isSubmitting}
        />
      ) : null}
      {renderPageBody}

      {useDirectFooter ? null : <Page.Footer {...footerProps} />}
    </Page>
  );
}

function StarknetPrivateAmountInput({ params }: { params: ISendAmountParams }) {
  const balance = useStarknetPrivateBalances({
    networkId: params.networkId,
    accountId: params.accountId,
    tokenAddress: params.token?.address,
    enabled: Boolean(params.token),
    requireFresh: true,
  });
  return <SendAmountInputContainer params={params} privateBalance={balance} />;
}

const SendAmountInputContainerWithProvider = memo(() => {
  const { params } =
    useRoute<
      RouteProp<
        IModalSignatureConfirmParamList,
        EModalSignatureConfirmRoutes.TxAmountInput
      >
    >();
  const kind = params.starknetPrivacyKind;
  return (
    <SendConfirmProviderMirror>
      <HomeTokenListProviderMirror>
        {kind === 'transfer' || kind === 'withdraw' ? (
          <StarknetPrivateAmountInput params={params} />
        ) : (
          <SendAmountInputContainer params={params} />
        )}
      </HomeTokenListProviderMirror>
    </SendConfirmProviderMirror>
  );
});
SendAmountInputContainerWithProvider.displayName =
  'SendAmountInputContainerWithProvider';

export default SendAmountInputContainerWithProvider;
