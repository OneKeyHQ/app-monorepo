import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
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
import { useAccountSelectorCreateAddress } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSwapRecipientAddressSetting } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  ESwapTwapFormError,
  SWAP_TWAP_INTERVAL_PRESETS_SECONDS,
  formatSwapTwapDuration,
  getSwapTwapTotalDurationSeconds,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapProtectionTier } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { checkWrappedTokenPair } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MIN_PARTS,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import {
  COW_SWAP_DEFAULT_LOGO_URI,
  COW_SWAP_PROVIDER_NAME,
  formatTwapCurrentRate,
} from '../utils/twapDisplayUtils';

import { showTwapSchedulePreviewSheet } from './TwapSchedulePreview';

export const TwapScheduleControls = memo(function TwapScheduleControls({
  intervalSeconds,
  onIntervalChange,
  numberOfParts,
  onPartsChange,
}: {
  intervalSeconds: number;
  onIntervalChange: (seconds: number) => void;
  numberOfParts: number;
  onPartsChange: (parts: number) => void;
}) {
  const intl = useIntl();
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
        label: formatSwapTwapDuration(seconds),
        value: String(seconds),
      })),
    [],
  );

  const commitPartsDraft = useCallback(
    (rawText: string) => {
      const digitsOnly = rawText.replace(/[^\d]/g, '');
      const parsed = Number.parseInt(digitsOnly, 10);
      if (!digitsOnly || !Number.isFinite(parsed)) {
        setPartsDraft(String(numberOfParts));
        return;
      }
      const clamped = Math.max(
        SWAP_TWAP_MIN_PARTS,
        Math.min(SWAP_TWAP_MAX_PARTS, parsed),
      );
      setPartsDraft(String(clamped));
      if (clamped !== numberOfParts) {
        onPartsChange(clamped);
      }
    },
    [numberOfParts, onPartsChange],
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

  const intervalDisplayParts = useMemo(() => {
    const formatted = formatSwapTwapDuration(intervalSeconds);
    const matched = /^(\d+)\s*([a-z]+)$/i.exec(formatted);
    if (!matched) {
      return { amount: formatted, unit: '' };
    }
    return { amount: matched[1], unit: matched[2] };
  }, [intervalSeconds]);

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
                <SizableText size="$headingXl" color="$text">
                  {intervalDisplayParts.amount}
                </SizableText>
                {intervalDisplayParts.unit ? (
                  <SizableText size="$headingXl" color="$text">
                    {intervalDisplayParts.unit}
                  </SizableText>
                ) : null}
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
      >
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.swap_twap_over__title,
          })}
        </SizableText>
        <XStack alignItems="center" gap="$1" flex={1} justifyContent="flex-end">
          <Input
            testID="swap-twap-parts-input"
            size="small"
            value={partsDraft}
            keyboardType="number-pad"
            onChangeText={handlePartsChangeText}
            onBlur={() => commitPartsDraft(partsDraft)}
            containerProps={{
              borderWidth: 0,
              bg: 'transparent',
              px: '$0',
              py: '$0',
              height: 28,
              flex: 1,
              minWidth: 28,
            }}
            textAlign="right"
            fontSize={20}
            fontWeight="600"
          />
          <SizableText size="$headingXl" color="$text">
            {intl.formatMessage({
              id: ETranslations.swap_twap_parts_unit__title,
            })}
          </SizableText>
        </XStack>
      </XStack>
    </XStack>
  );
});

export const TwapPriceProtectionCard = memo(function TwapPriceProtectionCard({
  fromToken,
  toToken,
  fromAmount,
  quote,
  priceProtectionPercent,
  protectionTier,
  onPriceProtectionChange,
  priceProtectionConfirmed,
  onPriceProtectionConfirmedChange,
  rateInverted,
  onToggleRateInverted,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount?: string;
  quote?: ISwapTwapQuoteResult;
  priceProtectionPercent: number;
  protectionTier: ISwapTwapProtectionTier;
  onPriceProtectionChange: (percent: number) => void;
  priceProtectionConfirmed: boolean;
  onPriceProtectionConfirmedChange: (confirmed: boolean) => void;
  rateInverted: boolean;
  onToggleRateInverted: () => void;
}) {
  const intl = useIntl();
  const [percentDraft, setPercentDraft] = useState(() =>
    String(priceProtectionPercent),
  );

  useEffect(() => {
    setPercentDraft((prev) => {
      const parsed = Number.parseFloat(prev);
      if (
        Number.isFinite(parsed) &&
        parsed === priceProtectionPercent &&
        !prev.endsWith('.')
      ) {
        return prev;
      }
      if (prev.endsWith('.') && parsed === priceProtectionPercent) {
        return prev;
      }
      return String(priceProtectionPercent);
    });
  }, [priceProtectionPercent]);

  const handlePercentChangeText = useCallback(
    (rawText: string) => {
      const cleaned = rawText.replace(/[^0-9.]/g, '');
      const dotIndex = cleaned.indexOf('.');
      const normalized =
        dotIndex >= 0
          ? `${cleaned.slice(0, dotIndex + 1)}${cleaned
              .slice(dotIndex + 1)
              .replace(/\./g, '')}`
          : cleaned;
      setPercentDraft(normalized);
      const parsed = Number.parseFloat(normalized);
      if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 50) {
        onPriceProtectionChange(parsed);
      }
    },
    [onPriceProtectionChange],
  );

  const commitPercentDraft = useCallback(
    (rawText: string) => {
      const cleaned = rawText.replace(/[^0-9.]/g, '');
      const parsed = Number.parseFloat(cleaned);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setPercentDraft(String(priceProtectionPercent));
        return;
      }
      const clamped = Math.max(0.1, Math.min(50, Number(parsed.toFixed(2))));
      setPercentDraft(String(clamped));
      if (clamped !== priceProtectionPercent) {
        onPriceProtectionChange(clamped);
      }
    },
    [onPriceProtectionChange, priceProtectionPercent],
  );

  const handleStep = useCallback(
    (delta: number) => {
      const next = Math.max(
        0.1,
        Math.min(50, Number((priceProtectionPercent + delta).toFixed(2))),
      );
      onPriceProtectionChange(next);
    },
    [onPriceProtectionChange, priceProtectionPercent],
  );

  const currentRateText = useMemo(
    () =>
      formatTwapCurrentRate({
        fromToken,
        toToken,
        instantRate: quote?.instantRate,
        fromAmount: quote?.fromAmount ?? fromAmount,
        toAmount: quote?.toAmount,
        inverted: rateInverted,
      }),
    [
      fromAmount,
      fromToken,
      quote?.fromAmount,
      quote?.instantRate,
      quote?.toAmount,
      rateInverted,
      toToken,
    ],
  );

  const needsHighProtectionConfirm =
    priceProtectionPercent > protectionTier.confirmAbovePercent;

  return (
    <YStack px="$4" py="$3.5" gap="$2.5" bg="$bgSubdued" borderRadius="$3">
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <XStack alignItems="center" gap="$1.5" flexShrink={1}>
          <Icon name="ShieldCheckDoneOutline" size="$4" color="$icon" />
          <SizableText size="$bodyMdMedium" color="$text">
            {intl.formatMessage({
              id: ETranslations.swap_twap_price_protection__title,
            })}
          </SizableText>
        </XStack>

        <XStack
          bg="$bg"
          borderRadius={10}
          pl="$3"
          pr="$3.5"
          py="$1.5"
          alignItems="center"
          gap="$1.5"
          width={120}
          justifyContent="space-between"
        >
          <YStack justifyContent="center" alignItems="center">
            <Stack
              cursor="pointer"
              hitSlop={4}
              onPress={() => handleStep(1)}
              hoverStyle={{ opacity: 0.7 }}
            >
              <Icon
                name="ChevronTopSmallOutline"
                size="$4"
                color="$iconSubdued"
              />
            </Stack>
            <Stack
              cursor="pointer"
              hitSlop={4}
              onPress={() => handleStep(-1)}
              hoverStyle={{ opacity: 0.7 }}
            >
              <Icon
                name="ChevronDownSmallOutline"
                size="$4"
                color="$iconSubdued"
              />
            </Stack>
          </YStack>

          <XStack
            alignItems="baseline"
            justifyContent="flex-end"
            gap="$0.5"
            flex={1}
          >
            <Input
              testID="swap-twap-protection-input"
              size="small"
              value={percentDraft}
              keyboardType="decimal-pad"
              onChangeText={handlePercentChangeText}
              onBlur={() => commitPercentDraft(percentDraft)}
              containerProps={{
                borderWidth: 0,
                bg: 'transparent',
                px: '$0',
                py: '$0',
                height: 28,
                minWidth: 24,
                maxWidth: 58,
              }}
              textAlign="right"
              fontSize={20}
              fontWeight="600"
            />
            <SizableText size="$bodyLgMedium" color="$textSubdued">
              %
            </SizableText>
          </XStack>
        </XStack>
      </XStack>

      <YStack gap="$2">
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage(
            { id: ETranslations.swap_twap_price_protection__desc },
            { percent: priceProtectionPercent },
          )}
        </SizableText>
        {currentRateText ? (
          <XStack
            alignItems="center"
            gap="$1"
            cursor="pointer"
            userSelect="none"
            alignSelf="flex-start"
            onPress={onToggleRateInverted}
          >
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage(
                { id: ETranslations.swap_twap_current_rate__desc },
                { rate: currentRateText },
              )}
            </SizableText>
            <Icon name="RepeatOutline" size="$3.5" color="$iconSubdued" />
          </XStack>
        ) : null}
      </YStack>

      {needsHighProtectionConfirm ? (
        <YStack gap="$2.5" pt="$1">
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
          />
        </YStack>
      ) : null}
    </YStack>
  );
});

export const TwapProviderAndActionSection = memo(
  function TwapProviderAndActionSection({
    fromToken,
    toToken,
    fromAmount,
    numberOfParts,
    intervalSeconds,
    totalDurationSeconds,
    quote,
    quoteLoading,
    quoteError,
    formError,
    showMobileScheduleRow,
    onOpenRecipientAddress,
    onReviewPress,
  }: {
    fromToken?: ISwapToken;
    toToken?: ISwapToken;
    fromAmount: string;
    numberOfParts: number;
    intervalSeconds: number;
    totalDurationSeconds: number;
    quote?: ISwapTwapQuoteResult;
    quoteLoading: boolean;
    quoteError?: string;
    formError: ESwapTwapFormError;
    showMobileScheduleRow?: boolean;
    onOpenRecipientAddress?: () => void;
    onReviewPress: () => void;
  }) {
    const intl = useIntl();
    const navigation = useAppNavigation();
    const { createAddress } = useAccountSelectorCreateAddress();
    const { activeAccount } = useActiveAccount({ num: 0 });
    const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
    const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
    const [swapEnableRecipientAddress] = useSwapRecipientAddressSetting();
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
    const isWrappedPair = checkWrappedTokenPair({ fromToken, toToken });
    const hasPositiveAmount = useMemo(() => {
      const bn = new BigNumber(fromAmount);
      return bn.isFinite() && bn.gt(0);
    }, [fromAmount]);

    const cowTwap = quote?.quoteResultCtx?.cowTwap;
    const effectiveParts =
      cowTwap && cowTwap.numberOfParts === numberOfParts
        ? cowTwap.numberOfParts
        : numberOfParts;
    const effectiveIntervalSeconds =
      cowTwap && cowTwap.timeBetweenParts === intervalSeconds
        ? cowTwap.timeBetweenParts
        : intervalSeconds;
    const effectiveTotalDurationSeconds =
      cowTwap &&
      cowTwap.numberOfParts === numberOfParts &&
      cowTwap.timeBetweenParts === intervalSeconds
        ? getSwapTwapTotalDurationSeconds({
            numberOfParts: cowTwap.numberOfParts,
            intervalSeconds: cowTwap.timeBetweenParts,
          })
        : totalDurationSeconds;

    const scheduleSummaryText = useMemo(
      () =>
        intl.formatMessage(
          { id: ETranslations.swap_twap_schedule_summary__desc },
          {
            count: effectiveParts,
            interval: formatSwapTwapDuration(effectiveIntervalSeconds),
            duration: formatSwapTwapDuration(effectiveTotalDurationSeconds),
          },
        ),
      [
        effectiveIntervalSeconds,
        effectiveParts,
        effectiveTotalDurationSeconds,
        intl,
      ],
    );

    const handleOpenScheduleSheet = useCallback(() => {
      showTwapSchedulePreviewSheet({
        title: intl.formatMessage({
          id: ETranslations.swap_twap_schedule_preview__title,
        }),
        fromToken,
        toToken,
        fromAmount,
        toAmount: quote?.toAmount,
        instantRate: quote?.instantRate,
        quote,
        numberOfParts,
        intervalSeconds,
      });
    }, [
      fromAmount,
      fromToken,
      intervalSeconds,
      intl,
      numberOfParts,
      quote,
      toToken,
    ]);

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

    const providerLogoUri = quote?.providerLogo || COW_SWAP_DEFAULT_LOGO_URI;

    const ctaConfig = useMemo(() => {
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
        };
      }
      if (!fromToken || !toToken) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_page_button_select_token,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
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
        };
      }
      if (isWrappedPair || fromToken.networkId !== toToken.networkId) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_page_alert_no_provider_supports_trade,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
      }
      if (formError === ESwapTwapFormError.ENTER_AMOUNT) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_page_button_enter_amount,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
      }
      if (formError === ESwapTwapFormError.INSUFFICIENT_BALANCE) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_page_button_insufficient_balance,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
      }
      if (quoteLoading && !quote?.toAmount) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_page_button_fetching_quotes,
          }),
          disabled: true,
          loading: true,
          onPress: undefined,
        };
      }
      if (formError === ESwapTwapFormError.PART_TOO_SMALL) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_twap_part_too_small__action,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
      }
      if (
        formError !== ESwapTwapFormError.NONE ||
        !quote?.toAmount ||
        !quote.quoteResultCtx?.cowTwap ||
        Boolean(quote.errorMessage)
      ) {
        return {
          label: intl.formatMessage({
            id: ETranslations.swap_twap_review_order__action,
          }),
          disabled: true,
          loading: false,
          onPress: undefined,
        };
      }
      return {
        label: intl.formatMessage({
          id: ETranslations.swap_twap_review_order__action,
        }),
        disabled: false,
        loading: false,
        onPress: onReviewPress,
      };
    }, [
      creatingAddress,
      formError,
      fromToken,
      handleCreateAddress,
      hasAddress,
      hasWallet,
      intl,
      isWrappedPair,
      onReviewPress,
      quote,
      quoteLoading,
      handleConnectWallet,
      toToken,
    ]);

    const rawServerError = (quote?.errorMessage ?? quoteError ?? '').trim();
    // Hide raw untranslated server i18n keys (e.g. `twap__part_amount_too_small`).
    const humanReadableServerError =
      rawServerError && !/^[a-z0-9_]+$/i.test(rawServerError)
        ? rawServerError
        : undefined;

    const showMinSellSizeAlert =
      hasPositiveAmount &&
      !quoteLoading &&
      formError === ESwapTwapFormError.PART_TOO_SMALL;
    const showQuoteErrorAlert =
      hasPositiveAmount &&
      !showMinSellSizeAlert &&
      Boolean(rawServerError) &&
      !quoteLoading;

    return (
      <YStack gap="$3">
        <YStack gap="$2.5">
          <XStack alignItems="center" justifyContent="space-between">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.swap_page_provider_provider,
              })}
            </SizableText>
            <XStack alignItems="center" gap="$1">
              <Image
                src={providerLogoUri}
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

          {showMobileScheduleRow ? (
            <XStack
              alignItems="center"
              justifyContent="space-between"
              cursor={
                !platformEnv.isNativeAndroid && hasPositiveAmount
                  ? 'pointer'
                  : undefined
              }
              onPress={hasPositiveAmount ? handleOpenScheduleSheet : undefined}
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.swap_twap_schedule__title,
                })}
              </SizableText>
              <XStack alignItems="center" gap="$1">
                <SizableText size="$bodyMdMedium" color="$text">
                  {scheduleSummaryText}
                </SizableText>
                {hasPositiveAmount ? (
                  <Icon
                    name="ChevronRightSmallOutline"
                    size="$4"
                    color="$iconSubdued"
                  />
                ) : null}
              </XStack>
            </XStack>
          ) : null}

          {swapEnableRecipientAddress && onOpenRecipientAddress ? (
            <XStack
              alignItems="center"
              justifyContent="space-between"
              cursor="pointer"
              onPress={onOpenRecipientAddress}
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.swap_page_recipient_send_to,
                })}
              </SizableText>
              <XStack alignItems="center" gap="$1">
                <SizableText
                  size="$bodyMdMedium"
                  color="$text"
                  maxWidth={180}
                  numberOfLines={1}
                >
                  {toAddressInfo.address ||
                    intl.formatMessage({
                      id: ETranslations.swap_page_recipient_add,
                    })}
                </SizableText>
                <Icon
                  name="ChevronRightSmallOutline"
                  size="$4"
                  color="$iconSubdued"
                />
              </XStack>
            </XStack>
          ) : null}
        </YStack>

        {showMinSellSizeAlert ? (
          <Notice
            type="warning"
            title={intl.formatMessage({
              id: ETranslations.swap_twap_min_sell_size__title,
            })}
            description={humanReadableServerError}
          />
        ) : null}

        {showQuoteErrorAlert ? (
          <Notice
            type="critical"
            title={intl.formatMessage({
              id: ETranslations.swap_page_provider_rate_unavailable,
            })}
            description={humanReadableServerError}
          />
        ) : null}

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
      </YStack>
    );
  },
);
