import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Platform } from 'react-native';

import {
  Button,
  ButtonFrame,
  Checkbox,
  DashText,
  Icon,
  Image,
  Input,
  Notice,
  Select,
  SizableText,
  Stack,
  XStack,
  YStack,
  resetToRoute,
} from '@onekeyhq/components';
import type { IInputProps, IInputRef } from '@onekeyhq/components';
import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useSwapRecipientAddressSetting,
  useSwapTwapRateInvertedAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ITwapFormState } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapTwap';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  ESwapTwapFormError,
  SWAP_TWAP_INTERVAL_PRESETS_SECONDS,
  isTwapPartTooSmallMessage,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapProtectionTier } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_PARTS,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import LimitRateInput, {
  CompactRateNumberInput,
} from '../../components/LimitRateInput';
import { SwapRefreshButtonBase } from '../../components/SwapRefreshButton';
import {
  useSwapAddressInfo,
  useSwapRecipientAddressInfo,
} from '../../hooks/useSwapAccount';
import {
  SwapRecipientRow,
  useSwapRecipientLabels,
} from '../../pages/components/SwapRecipientRow';
import { SwapSavingsReveal } from '../../pages/components/SwapSavingsReveal';
import {
  getQuoteFeeDisplay,
  isPositiveDecimal,
} from '../../utils/swapQuoteSavings';
import { type ITwapVisit, logTwapInteraction } from '../utils/twapAnalytics';
import {
  COW_SWAP_DEFAULT_LOGO_URI,
  COW_SWAP_PROVIDER_NAME,
  formatTwapCurrentRate,
  formatTwapDuration,
  getTwapDurationLabelParts,
  getTwapMinSellPerPart,
} from '../utils/twapDisplayUtils';

import type { useTwapProtectionInput } from '../hooks/useTwapProtectionInput';

// Number fields default to the width of their text. iOS text fields do not
// grow when their text gets longer, and a field that only gets the space left
// over can be narrower than the number, so both clipped "10" to "1". A hidden
// copy of the text sets the width and the field fills it.
const TwapNumberInput = forwardRef<
  IInputRef,
  Omit<IInputProps, 'value' | 'testID'> & {
    value: string;
    testID: string;
  }
>(function TwapNumberInput({ value, testID, placeholder, ...props }, ref) {
  return (
    <Stack position="relative" flexShrink={0}>
      <SizableText
        fontSize={20}
        fontWeight="600"
        lineHeight={28}
        maxFontSizeMultiplier={1.2}
        // Room for the caret so the text does not scroll while editing.
        pr="$0.5"
        opacity={0}
        numberOfLines={1}
        aria-hidden
      >
        {value || placeholder || '0'}
      </SizableText>
      <Input
        ref={ref}
        testID={testID}
        size="small"
        value={value}
        placeholder={placeholder}
        maxFontSizeMultiplier={1.2}
        containerProps={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          borderWidth: 0,
          bg: 'transparent',
        }}
        pl="$0"
        pr="$0"
        textAlign="right"
        // Match the hidden copy. The field defaults to the system font, whose
        // digits differ in width and sit lower in the line on web.
        fontFamily="$body"
        fontSize={20}
        fontWeight="600"
        {...props}
      />
    </Stack>
  );
});

export const TwapScheduleControls = memo(function TwapScheduleControls({
  visitId,
  intervalSeconds,
  onIntervalChange,
  numberOfParts,
  onPartsChange,
}: {
  intervalSeconds: number;
  onIntervalChange: (seconds: number) => void;
  numberOfParts: number;
  onPartsChange: (parts: number) => void;
  visitId?: string;
}) {
  const intl = useIntl();
  const partsInputRef = useRef<IInputRef>(null);
  const initialParts = useRef<number | undefined>(undefined);
  const [partsDraft, setPartsDraft] = useState(() => String(numberOfParts));

  useEffect(() => {
    setPartsDraft((prev) => {
      const parsed = Number.parseInt(prev, 10);
      return parsed === numberOfParts ? prev : String(numberOfParts);
    });
  }, [numberOfParts]);

  const intervalItems = useMemo(
    () =>
      SWAP_TWAP_INTERVAL_PRESETS_SECONDS.map((seconds) => ({
        label: formatTwapDuration(intl, seconds),
        value: String(seconds),
      })),
    [intl],
  );

  const commitPartsDraft = useCallback(
    (rawText: string) => {
      const parsed = Number.parseInt(rawText.replace(/[^\d]/g, ''), 10);
      // Clearing a draft restores the last valid count applied while editing.
      const clamped = Number.isFinite(parsed)
        ? Math.max(SWAP_TWAP_MIN_PARTS, Math.min(SWAP_TWAP_MAX_PARTS, parsed))
        : numberOfParts;
      if (
        initialParts.current !== undefined &&
        initialParts.current !== clamped
      ) {
        logTwapInteraction(visitId, {
          action: 'partsChange',
          numberOfParts: clamped,
        });
      }
      initialParts.current = undefined;
      setPartsDraft(String(clamped));
      if (clamped !== numberOfParts) {
        onPartsChange(clamped);
      }
    },
    [numberOfParts, onPartsChange, visitId],
  );

  const handlePartsChangeText = useCallback(
    (text: string) => {
      const digitsOnly = text.replace(/[^\d]/g, '');
      if (!digitsOnly) {
        setPartsDraft('');
        return;
      }
      const parsed = Number.parseInt(digitsOnly, 10);
      if (!Number.isFinite(parsed)) {
        setPartsDraft('');
        return;
      }
      if (parsed > SWAP_TWAP_MAX_PARTS) {
        setPartsDraft(String(SWAP_TWAP_MAX_PARTS));
        if (numberOfParts !== SWAP_TWAP_MAX_PARTS) {
          onPartsChange(SWAP_TWAP_MAX_PARTS);
        }
        return;
      }
      setPartsDraft(String(parsed));
      if (parsed >= SWAP_TWAP_MIN_PARTS && parsed !== numberOfParts) {
        onPartsChange(parsed);
      }
    },
    [numberOfParts, onPartsChange],
  );

  const intervalDisplayParts = useMemo(
    () => getTwapDurationLabelParts(intl, intervalSeconds),
    [intl, intervalSeconds],
  );

  return (
    <XStack gap="$2">
      <YStack
        flex={1}
        flexBasis={0}
        minWidth={0}
        p="$4"
        minHeight={60}
        bg="$bgSubdued"
        borderRadius="$3"
        justifyContent="center"
      >
        <Select
          testID="swap-twap-interval-select"
          title={intl.formatMessage({
            id: ETranslations.swap_twap_every__title,
          })}
          value={String(intervalSeconds)}
          items={intervalItems}
          onChange={(val) => {
            const next = Number.parseInt(String(val), 10);
            if (Number.isFinite(next) && next > 0) {
              if (next !== intervalSeconds) {
                logTwapInteraction(visitId, {
                  action: 'intervalChange',
                  intervalSeconds: next,
                });
              }
              onIntervalChange(next);
            }
          }}
          renderTrigger={() => (
            <XStack
              alignItems="center"
              justifyContent="space-between"
              gap="$2"
              cursor="pointer"
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.swap_twap_every__title,
                })}
              </SizableText>
              <XStack alignItems="center" gap="$1">
                {/* Separate texts: in one text run the smaller unit sits on the
                    number's baseline, and CJK units then look too low. */}
                <XStack alignItems="center">
                  <SizableText size="$bodyMd" color="$text">
                    {intervalDisplayParts.prefix}
                  </SizableText>
                  <SizableText size="$headingXl" color="$text">
                    {intervalDisplayParts.count}
                  </SizableText>
                  <SizableText size="$bodyMd" color="$text">
                    {intervalDisplayParts.suffix}
                  </SizableText>
                </XStack>
                <Icon
                  name="ChevronDownSmallOutline"
                  size="$5"
                  color="$iconSubdued"
                />
              </XStack>
            </XStack>
          )}
        />
      </YStack>

      <XStack
        flex={1}
        flexBasis={0}
        minWidth={0}
        p="$4"
        minHeight={60}
        bg="$bgSubdued"
        borderRadius="$3"
        alignItems="center"
        justifyContent="space-between"
        gap="$1.5"
        // The field is only as wide as the number; the whole card focuses it.
        onPress={() => partsInputRef.current?.focus()}
      >
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={1}
        >
          {intl.formatMessage({
            id: ETranslations.swap_twap_over__title,
          })}
        </SizableText>
        <XStack alignItems="center" gap="$1" flexShrink={0}>
          <TwapNumberInput
            ref={partsInputRef}
            testID="swap-twap-parts-input"
            value={partsDraft}
            keyboardType="number-pad"
            onFocus={() => {
              initialParts.current = numberOfParts;
            }}
            onChangeText={handlePartsChangeText}
            onBlur={() => commitPartsDraft(partsDraft)}
          />
          <SizableText size="$bodyMd" color="$text">
            {intl.formatMessage({
              id: ETranslations.swap_twap_parts_unit__title,
            })}
          </SizableText>
        </XStack>
      </XStack>
    </XStack>
  );
});

const NARROW_PERCENT_FIELD_WIDTH = Platform.select({ ios: 84, default: 96 });

export const TwapPriceProtectionCard = memo(function TwapPriceProtectionCard({
  fromToken,
  toToken,
  input,
  visit,
  priceProtectionPercent,
  protectionTier,
  priceProtectionConfirmed,
  onPriceProtectionConfirmedChange,
  onOpenRateChart,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  input: ReturnType<typeof useTwapProtectionInput>;
  visit?: ITwapVisit;
  priceProtectionPercent: number;
  protectionTier: ISwapTwapProtectionTier;
  priceProtectionConfirmed: boolean;
  onPriceProtectionConfirmedChange: (confirmed: boolean) => void;
  onOpenRateChart?: () => void;
}) {
  const intl = useIntl();
  const percentInputRef = useRef<IInputRef>(null);
  // The divider depends on the available space, never on the number of digits.
  const [cardWidth, setCardWidth] = useState(0);
  const narrow = cardWidth > 0 && cardWidth < 440;
  // Give long symbols their own line without moving either input while typing.
  const wrapPrefix =
    narrow &&
    (cardWidth < 320 ||
      Math.max(fromToken?.symbol?.length ?? 0, toToken?.symbol?.length ?? 0) >
        5);
  const needsHighProtectionConfirm =
    !input.invalid &&
    !!input.percent &&
    priceProtectionPercent > protectionTier.confirmAbovePercent;
  useEffect(() => {
    if (needsHighProtectionConfirm)
      visit?.form('highProtection', fromToken?.networkId);
  }, [fromToken?.networkId, needsHighProtectionConfirm, visit]);
  const protectionTitle = intl.formatMessage({
    id: ETranslations.swap_twap_price_protection__title,
  });

  let errorMessage: string | undefined;
  switch (input.visibleError) {
    case 'minProtection':
      errorMessage = intl.formatMessage(
        {
          id: input.toIsBase
            ? ETranslations.swap_twap_raise_rate__msg
            : ETranslations.swap_twap_lower_rate__msg,
        },
        { percent: intl.formatNumber(SWAP_TWAP_MIN_PROTECTION_PERCENT) },
      );
      break;
    case 'maxProtection':
      errorMessage = intl.formatMessage(
        {
          id: input.toIsBase
            ? ETranslations.swap_twap_lower_rate_max_protection__msg
            : ETranslations.swap_twap_raise_rate_max_protection__msg,
        },
        { percent: intl.formatNumber(SWAP_TWAP_MAX_PROTECTION_PERCENT) },
      );
      break;
    case 'nonPositive':
      errorMessage = intl.formatMessage(
        { id: ETranslations.form_must_greater_then_value },
        { value: 0 },
      );
      break;
    case 'tooLow':
      errorMessage = intl.formatMessage(
        { id: ETranslations.swap_twap_min_rate_protection__msg },
        { percent: intl.formatNumber(SWAP_TWAP_MIN_PROTECTION_PERCENT) },
      );
      break;
    case 'tooHigh':
      errorMessage = intl.formatMessage(
        { id: ETranslations.swap_twap_max_rate_protection__msg },
        { percent: intl.formatNumber(SWAP_TWAP_MAX_PROTECTION_PERCENT) },
      );
      break;
    default:
      break;
  }

  const percentField = (
    <XStack
      testID="swap-twap-protection-percent-field"
      width={narrow ? NARROW_PERCENT_FIELD_WIDTH : 100}
      alignItems="center"
      gap="$0.5"
      flexShrink={0}
      borderLeftWidth={1}
      borderLeftColor="$borderSubdued"
      pl={narrow ? '$2' : '$3'}
      minHeight={36}
      hitSlop={
        narrow
          ? { top: 6, bottom: 6, left: 4, right: 4 }
          : { top: 6, bottom: 6, left: 6, right: 6 }
      }
      onPress={() => percentInputRef.current?.focus()}
    >
      <CompactRateNumberInput
        ref={percentInputRef}
        testID="swap-twap-protection-input"
        accessibilityLabel={`${protectionTitle} (%)`}
        loadingTestID="swap-twap-percent-loading"
        value={input.percent}
        loading={input.loadingPercent}
        fontSize={narrow ? 18 : 20}
        onChangeText={(text) => input.change('percent', text)}
        onBlur={() => input.blur('percent')}
      />
      <SizableText size="$bodyMd" color="$text" maxFontSizeMultiplier={1.2}>
        %
      </SizableText>
    </XStack>
  );

  return (
    <YStack
      onLayout={(event) => setCardWidth(event.nativeEvent.layout.width)}
      bg="$bgSubdued"
      borderRadius="$3"
      testID="swap-twap-protection-card"
    >
      <YStack p="$4" gap="$2">
        <XStack alignItems="center" gap="$2">
          <DashText
            testID="swap-twap-protection-info"
            size="$bodyMd"
            color="$textSubdued"
            tabIndex={0}
            dashOverlay
            dashColor="$neutral8"
            tooltipPlacement="top-start"
            tooltip={intl.formatMessage(
              { id: ETranslations.swap_twap_price_protection__desc },
              { percent: priceProtectionPercent },
            )}
          >
            {protectionTitle}
          </DashText>
          {onOpenRateChart ? (
            <ButtonFrame
              testID="swap-twap-protection-chart-btn"
              accessibilityLabel={`${protectionTitle} ${intl.formatMessage({ id: ETranslations.market_chart })}`}
              focusable
              borderWidth={0}
              bg="$transparent"
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
              }}
              borderRadius="$2"
              height={24}
              px="$1"
              cursor="pointer"
              hitSlop={{ top: 10, bottom: 10, left: 4, right: 10 }}
              hoverStyle={{ bg: '$bgHover' }}
              pressStyle={{ bg: '$bgActive' }}
              onPress={onOpenRateChart}
            >
              <Icon
                name="TradingViewLineOutline"
                size="$4"
                color="$iconSubdued"
              />
            </ButtonFrame>
          ) : null}
        </XStack>
        <XStack alignItems="flex-end" gap={narrow ? '$2' : '$3'}>
          <LimitRateInput
            testID="swap-twap-protection-rate"
            accessibilityLabel={protectionTitle}
            compact
            narrow={narrow}
            wrapPrefix={wrapPrefix}
            fromTokenInfo={fromToken}
            toTokenInfo={toToken}
            reverse={input.toIsBase}
            onReverseChange={input.reverse}
            inputRate={input.rate}
            editable={input.rateEditable}
            loading={input.loadingRate}
            onChangeText={(text, keyEdit) =>
              input.change('rate', text, keyEdit)
            }
            onBlur={() => input.blur('rate')}
          />
          {percentField}
        </XStack>
        {errorMessage ? (
          <SizableText
            size="$bodySm"
            color="$textCritical"
            testID="swap-twap-protection-rate-hint"
            accessibilityLiveRegion="polite"
          >
            {errorMessage}
          </SizableText>
        ) : null}
      </YStack>

      {needsHighProtectionConfirm ? (
        <YStack gap="$2.5" px="$4" pb="$4">
          <Notice
            type="warning"
            title={intl.formatMessage(
              { id: ETranslations.swap_twap_price_protection_high__title },
              { percent: priceProtectionPercent },
            )}
            description={intl.formatMessage({
              id: ETranslations.swap_twap_price_protection_high__desc,
            })}
          />
          <Checkbox
            testID="swap-twap-protection-confirm-checkbox"
            value={priceProtectionConfirmed}
            onChange={(checked) =>
              onPriceProtectionConfirmedChange(Boolean(checked))
            }
            label={intl.formatMessage({
              id: ETranslations.swap_twap_price_protection_confirm__action,
            })}
            labelProps={{ variant: '$bodyMd' }}
            containerProps={{ alignItems: 'center' }}
          />
        </YStack>
      ) : null}
    </YStack>
  );
});

export const TwapActionSection = memo(function TwapActionSection({
  visit,
  awaitingQuote,
  fromToken,
  toToken,
  fromAmount,
  quote,
  quoteExpired,
  quoteFeeStatus,
  quoteLoading,
  quoteError,
  formError,
  onOpenRecipientAddress,
  onReviewPress,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount: string;
  quote?: ISwapTwapQuoteResult;
  quoteExpired?: boolean;
  quoteFeeStatus?: 'ready' | 'refreshing';
  quoteLoading: boolean;
  quoteError?: string;
  formError: ESwapTwapFormError;
  onOpenRecipientAddress?: () => void;
  onReviewPress: () => void;
  visit?: ITwapVisit;
  awaitingQuote?: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { createAddress } = useAccountSelectorCreateAddress();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const [swapEnableRecipientAddress] = useSwapRecipientAddressSetting();
  // Looked up even while the setting is off: a recipient typed in the Swap
  // tab's private mode still receives this order, so it has to be visible.
  const recipientInfo = useSwapRecipientAddressInfo(true);
  const recipientLabels = useSwapRecipientLabels(recipientInfo);
  const showRecipient =
    Boolean(fromToken && toToken) &&
    (swapEnableRecipientAddress || Boolean(recipientInfo));
  const [creatingAddress, setCreatingAddress] = useState(false);

  const handleConnectWallet = useCallback(() => {
    if (platformEnv.isWebDappMode) {
      navigation.pushModal(EModalRoutes.OnboardingModal, {
        screen: EOnboardingPages.ConnectWalletOptions,
      });
      return;
    }
    resetToRoute(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.GetStarted,
      },
    });
  }, [navigation]);

  const hasWallet = Boolean(activeAccount?.wallet);
  const hasAddress = Boolean(fromAddressInfo.address);
  const hasPositiveAmount = useMemo(() => {
    const bn = new BigNumber(fromAmount);
    return bn.isFinite() && bn.gt(0);
  }, [fromAmount]);

  const handleCreateAddress = useCallback(async () => {
    const networkId = fromToken?.networkId;
    if (!activeAccount?.wallet?.id || !networkId) {
      handleConnectWallet();
      return;
    }
    setCreatingAddress(true);
    try {
      await createAddress({
        num: 0,
        account: {
          walletId: activeAccount.wallet.id,
          indexedAccountId: activeAccount.indexedAccount?.id,
          deriveType: activeAccount.deriveType ?? 'default',
          networkId,
        },
        selectAfterCreate: false,
      });
    } finally {
      setCreatingAddress(false);
    }
  }, [
    activeAccount?.deriveType,
    activeAccount?.indexedAccount?.id,
    activeAccount?.wallet?.id,
    createAddress,
    fromToken?.networkId,
    handleConnectWallet,
  ]);

  const ctaConfig = useMemo(() => {
    const blocked = (
      id: ETranslations,
      state?: ITwapFormState,
      loading = false,
    ) => ({
      label: intl.formatMessage({ id }),
      disabled: true,
      loading,
      onPress: undefined,
      state,
    });
    if (!hasWallet) {
      return {
        label: intl.formatMessage({
          id: platformEnv.isWebDappMode
            ? ETranslations.global_connect_wallet
            : ETranslations.swap_page_button_no_connected_wallet,
        }),
        disabled: false,
        loading: false,
        onPress: handleConnectWallet,
        state: 'noWallet' as const,
      };
    }
    if (!fromToken || !toToken) {
      return blocked(ETranslations.swap_page_button_select_token);
    }
    if (!hasAddress) {
      return {
        label: intl.formatMessage({
          id: ETranslations.swap_page_create_to_enable_network,
        }),
        disabled: creatingAddress,
        loading: creatingAddress,
        onPress: () => {
          void handleCreateAddress();
        },
        state: 'noAddress' as const,
      };
    }
    if (fromToken.networkId !== toToken.networkId) {
      return blocked(
        ETranslations.swap_page_alert_no_provider_supports_trade,
        'unsupportedPair',
      );
    }
    if (formError === ESwapTwapFormError.ENTER_AMOUNT) {
      return blocked(ETranslations.swap_page_button_enter_amount);
    }
    if (formError === ESwapTwapFormError.INSUFFICIENT_BALANCE) {
      return blocked(
        ETranslations.swap_page_button_insufficient_balance,
        formError,
      );
    }
    if (quoteLoading && !quote?.toAmount) {
      return blocked(
        ETranslations.swap_page_button_fetching_quotes,
        undefined,
        true,
      );
    }
    if (formError === ESwapTwapFormError.PART_TOO_SMALL) {
      return blocked(ETranslations.swap_twap_part_too_small__action, formError);
    }
    const reviewLabel = ETranslations.swap_twap_review_order__action;
    if (formError !== ESwapTwapFormError.NONE) {
      return blocked(reviewLabel, formError);
    }
    if (
      !quote?.toAmount ||
      !quote.quoteResultCtx?.cowTwap ||
      quote.errorMessage
    ) {
      if (quoteError || quote?.errorMessage)
        return blocked(reviewLabel, 'quoteError');
      return blocked(reviewLabel, awaitingQuote ? undefined : 'noQuote');
    }
    return {
      label: intl.formatMessage({ id: reviewLabel }),
      disabled: false,
      loading: false,
      onPress: onReviewPress,
      state: 'ready' as const,
    };
  }, [
    awaitingQuote,
    creatingAddress,
    formError,
    fromToken,
    handleCreateAddress,
    hasAddress,
    hasWallet,
    intl,
    onReviewPress,
    quote,
    quoteError,
    quoteLoading,
    handleConnectWallet,
    toToken,
  ]);

  const { state, loading } = ctaConfig;
  const payNetwork = fromToken?.networkId;
  useEffect(() => {
    if (!visit || !hasPositiveAmount) return undefined;
    visit.form('start', payNetwork);
    if (!state || loading) return undefined;
    if (state === 'ready') {
      if (!quoteExpired) visit.form(state, payNetwork);
      return undefined;
    }
    // Only count a blocker once it remains visible for 500 ms.
    const timer = setTimeout(() => visit.form(state, payNetwork), 500);
    return () => clearTimeout(timer);
  }, [hasPositiveAmount, loading, payNetwork, quoteExpired, state, visit]);

  const rawServerError = (quote?.errorMessage ?? quoteError ?? '').trim();
  // Hide raw untranslated server i18n keys (e.g. `twap__part_amount_too_small`).
  const humanReadableServerError =
    rawServerError && !/^[a-z0-9_]+$/i.test(rawServerError)
      ? rawServerError
      : undefined;

  // The button prioritizes balance, but the notice explains the quote error.
  const showQuoteErrorAlert =
    hasPositiveAmount && !quoteLoading && Boolean(rawServerError);
  const minimum = getTwapMinSellPerPart(intl, quote);
  const isMinSellSizeError =
    Boolean(minimum) || isTwapPartTooSmallMessage(rawServerError);

  const [{ currencyInfo }] = useSettingsPersistAtom();
  const savingsText = useMemo(() => {
    if (
      !fromToken ||
      !toToken ||
      fromToken.networkId !== toToken.networkId ||
      !isPositiveDecimal(fromAmount) ||
      !quote ||
      quote.provider !== SWAP_TWAP_PROVIDER ||
      !quote.quoteResultCtx?.cowTwap ||
      quote.errorMessage ||
      quoteError ||
      quoteExpired ||
      quoteFeeStatus !== 'ready' ||
      formError === ESwapTwapFormError.PROTECTION_INVALID ||
      formError === ESwapTwapFormError.PARTS_INVALID ||
      formError === ESwapTwapFormError.INTERVAL_INVALID ||
      quoteLoading ||
      isMinSellSizeError ||
      !isPositiveDecimal(quote.fromAmount) ||
      !new BigNumber(quote.fromAmount).eq(fromAmount) ||
      !isPositiveDecimal(quote.toAmount) ||
      !equalTokenNoCaseSensitive({
        token1: quote.shouldWrappedToken ?? fromToken,
        token2: quote.fromTokenInfo,
      }) ||
      !equalTokenNoCaseSensitive({ token1: toToken, token2: quote.toTokenInfo })
    ) {
      return undefined;
    }

    const display = getQuoteFeeDisplay(quote.raw);
    const savings = display?.savings;
    if (!savings) {
      // TwapCow can explicitly quote a zero rate without any savings.
      // Show just that rate, never a fabricated fiat estimate.
      return display?.zeroOneKeyFee
        ? `${intl.formatMessage({ id: ETranslations.provider_ios_popover_onekey_fee })} 0%`
        : undefined;
    }
    const fee = numberFormat(savings.costSavings, {
      formatter: 'value',
      formatterOptions: { currency: currencyInfo.symbol },
    });
    return intl.formatMessage({ id: savings.messageId }, { fee });
  }, [
    currencyInfo.symbol,
    formError,
    fromAmount,
    fromToken,
    intl,
    isMinSellSizeError,
    quote,
    quoteError,
    quoteExpired,
    quoteFeeStatus,
    quoteLoading,
    toToken,
  ]);

  return (
    <YStack gap="$3">
      {showRecipient && onOpenRecipientAddress ? (
        <XStack testID="swap-twap-recipient-row" minWidth={0}>
          <SwapRecipientRow
            labels={recipientLabels}
            onOpenRecipientAddress={onOpenRecipientAddress}
          />
        </XStack>
      ) : null}

      {showQuoteErrorAlert ? (
        <Notice
          type={isMinSellSizeError ? 'warning' : 'critical'}
          title={intl.formatMessage({
            id: isMinSellSizeError
              ? ETranslations.swap_twap_min_sell_size__title
              : ETranslations.swap_page_provider_rate_unavailable,
          })}
          description={
            minimum
              ? intl.formatMessage(
                  { id: ETranslations.swap_twap_min_sell_per_part__desc },
                  minimum,
                )
              : humanReadableServerError
          }
        />
      ) : null}

      <YStack gap="$2">
        <Button
          testID="swap-twap-review-btn"
          variant="primary"
          size="large"
          borderRadius="$full"
          disabled={ctaConfig.disabled}
          loading={ctaConfig.loading}
          onPress={ctaConfig.onPress}
        >
          {ctaConfig.label}
        </Button>
        <SwapSavingsReveal
          text={savingsText}
          refreshing={quoteFeeStatus === 'refreshing'}
          desktopModal={false}
        />
      </YStack>
    </YStack>
  );
});

// The quoted rate and who quoted it, under the main button as on the Swap &
// Bridge tab. There is one provider, so it is named here and nothing expands.
export const TwapRateProviderRow = memo(function TwapRateProviderRow({
  visitId,
  fromToken,
  toToken,
  quote,
  quoteLoading,
  autoRefreshActive,
  refreshAction,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  quote?: ISwapTwapQuoteResult;
  quoteLoading: boolean;
  autoRefreshActive: boolean;
  refreshAction: () => void;
  visitId?: string;
}) {
  const [rateInverted, setRateInverted] = useSwapTwapRateInvertedAtom();
  // Without a quoted amount the formatter falls back to token prices, which is
  // not a rate the provider offered.
  const rateText =
    quote && new BigNumber(quote.toAmount ?? '').gt(0)
      ? formatTwapCurrentRate({
          fromToken,
          toToken,
          instantRate: quote.instantRate,
          fromAmount: quote.fromAmount,
          toAmount: quote.toAmount,
          inverted: rateInverted,
        })
      : undefined;
  if (!rateText) {
    return null;
  }
  return (
    <XStack pt="$2" alignItems="center" justifyContent="space-between" gap="$3">
      <XStack alignItems="center" gap="$1" flexShrink={1} minWidth={0}>
        <SwapRefreshButtonBase
          refreshAction={refreshAction}
          isRefreshQuote={false}
          isLoading={quoteLoading}
          autoRefreshTimerActive={autoRefreshActive}
        />
        <XStack
          flexShrink={1}
          minWidth={0}
          userSelect="none"
          cursor="pointer"
          hoverStyle={{ opacity: 0.5 }}
          onPress={() => {
            logTwapInteraction(visitId, {
              action: 'rateReverse',
              layout: 'inline',
            });
            setRateInverted((prev) => !prev);
          }}
        >
          <SizableText size="$bodyMd" flexShrink={1}>
            {rateText}
          </SizableText>
        </XStack>
      </XStack>
      <XStack alignItems="center" gap="$1" flexShrink={0}>
        <Image
          src={quote?.providerLogo || COW_SWAP_DEFAULT_LOGO_URI}
          width={20}
          height={20}
          borderRadius="$1"
          fallback={
            <Image.Fallback
              width={20}
              height={20}
              borderRadius="$1"
              bg="$bgInfoSubdued"
              alignItems="center"
              justifyContent="center"
            >
              <SizableText size="$bodySmMedium" color="$textInfo">
                C
              </SizableText>
            </Image.Fallback>
          }
        />
        <SizableText size="$bodyMdMedium" color="$text">
          {COW_SWAP_PROVIDER_NAME}
        </SizableText>
      </XStack>
    </XStack>
  );
});
