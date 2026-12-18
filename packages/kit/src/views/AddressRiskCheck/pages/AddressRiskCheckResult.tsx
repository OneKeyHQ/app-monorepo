import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Dialog,
  IconButton,
  Page,
  ScrollView,
  SizableText,
  YStack,
  useNetInfo,
} from '@onekeyhq/components';
import { useClipboard } from '@onekeyhq/components/src/hooks/useClipboard';
import type { IFooterActionsProps } from '@onekeyhq/components/src/layouts/Page/PageFooterActions';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import {
  RiskCheckDetailsCard,
  RiskCheckSubject,
  RiskCheckSummary,
} from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckLayout';
import {
  getAddressRiskCheckPendingMessageIds,
  getRiskSummaryVariant,
  isRiskTaggedAddress,
} from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import type { IRiskSummaryVariant } from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import { RiskCheckStatusView } from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckStatusView';
import { RiskExposureList } from '@onekeyhq/kit/src/components/RiskCheck/RiskExposureList';
import { RiskScoreCard } from '@onekeyhq/kit/src/components/RiskCheck/RiskScoreMeter';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { formatKytRiskFactorName } from '@onekeyhq/kit/src/utils/kytRiskFactorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalAddressRiskCheckRoutes,
  IModalAddressRiskCheckParamList,
} from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type { IAddressRiskCheckResult } from '@onekeyhq/shared/types/addressRiskCheck';

import { AddressRiskMoreAnalysis } from '../components/AddressRiskMoreAnalysis';
import { useAddressRiskCheckRequest } from '../hooks/useCheckAddressRisk';

import type { RouteProp } from '@react-navigation/core';

// TODO(i18n): draft copy, replace with a key once added to onekey-i18n.
const HIGH_ADVICE_DRAFT = 'Only send if you trust this recipient.';

const SUMMARY_CONTENT: Record<
  IRiskSummaryVariant,
  // High and Severe show what to do and the exchange warning in place of a
  // description.
  { title: ETranslations; description?: ETranslations }
> = {
  clean: {
    title: ETranslations.kyt_no_significant_risk_detected__title,
    description: ETranslations.address_risk_check_summary_clean__desc,
  },
  low: {
    title: ETranslations.kyt_low_risk_detected__title,
    description: ETranslations.address_risk_check_summary_low__desc,
  },
  moderate: {
    title: ETranslations.kyt_moderate_risk_detected__title,
    description: ETranslations.address_risk_check_summary_moderate__desc,
  },
  high: {
    title: ETranslations.kyt_high_risk_detected__title,
  },
  severe: {
    title: ETranslations.kyt_severe_risk_detected__title,
  },
  // Checking / failed results never reach the content page; keep a safe
  // fallback for any unexpected level.
  unknown: {
    title: ETranslations.address_risk_check_level_failed__title,
    description: ETranslations.address_risk_check_level_failed__desc,
  },
};

// Page close flag that tells the Send flow to continue to the amount step.
const CONTINUE_SEND_FLAG = 'continueSend';

const continueToSend: IFooterActionsProps['onConfirm'] = (
  _close,
  closePageStack,
) => {
  closePageStack({ flag: CONTINUE_SEND_FLAG });
};

const backToEdit: IFooterActionsProps['onConfirm'] = (
  _close,
  closePageStack,
) => {
  closePageStack();
};

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  misttrack: 'MistTrack',
};

function AddressRiskCheckResultContent({
  result,
  showMoreAnalysis,
  onContinue,
  isHistoryResult,
}: {
  result: IAddressRiskCheckResult;
  showMoreAnalysis: boolean;
  onContinue?: () => void | Promise<void>;
  isHistoryResult?: boolean;
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const isSendFlow = Boolean(onContinue) && !showMoreAnalysis;

  const { result: network } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetworkSafe({
        networkId: result.networkId,
      }),
    [result.networkId],
  );

  const checkedAtText = formatDate(new Date(result.checkedAt * 1000));
  const variant = getRiskSummaryVariant({
    level: result.level,
    factorCount: result.reasons.length,
  });
  const summaryContent = SUMMARY_CONTENT[variant];
  const titleText = intl.formatMessage({ id: summaryContent.title });
  const isTaggedAddress = isRiskTaggedAddress(result.reasons);
  let descriptionText: ReactNode;
  if (isTaggedAddress) {
    // Name the tag instead of describing exposures the page no longer lists.
    const tags = Array.from(
      new Set(
        result.reasons.map((factor) =>
          formatKytRiskFactorName({ factor, intl }),
        ),
      ),
    );
    // The tag is the key fact, so it reads stronger than the sentence.
    descriptionText = intl.formatMessage(
      { id: ETranslations.address_risk_check_tagged_address__desc },
      {
        tags: (
          <SizableText key="tags" size="$bodyMdMedium" color="$text">
            {tags.join(', ')}
          </SizableText>
        ),
      },
    );
  } else if (summaryContent.description) {
    descriptionText = intl.formatMessage({ id: summaryContent.description });
  }
  const isHighOrSevere = variant === 'high' || variant === 'severe';
  let adviceLead: string | undefined;
  if (variant === 'severe') {
    adviceLead = intl.formatMessage({
      id: ETranslations.address_risk_check_severe_advice__desc,
    });
  } else if (variant === 'high') {
    adviceLead = HIGH_ADVICE_DRAFT;
  }
  const canContinueToSend =
    isSendFlow &&
    (variant === 'clean' || variant === 'low' || variant === 'moderate');
  const showExposures = result.reasons.length > 0 && !isTaggedAddress;
  const score =
    variant !== 'unknown' &&
    result.score !== undefined &&
    Number.isFinite(result.score)
      ? result.score
      : undefined;
  const providerName: string | undefined =
    PROVIDER_DISPLAY_NAMES[String(result.provider).toLowerCase()];

  const handleCopyAddress = useCallback(() => {
    copyText(result.address);
  }, [copyText, result.address]);

  const handleClose = useCallback(
    (extra?: { flag?: string }) => {
      if (extra?.flag === CONTINUE_SEND_FLAG) {
        void onContinue?.();
      }
    },
    [onContinue],
  );

  const handleContinueAnyway = useCallback<
    NonNullable<IFooterActionsProps['onCancel']>
  >(
    (_close, closePageStack) => {
      Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.address_risk_check_continue_high_risk__title,
        }),
        description: intl.formatMessage({
          id: ETranslations.address_risk_check_exchange_flag__desc,
        }),
        tone: 'warning',
        icon: 'ErrorOutline',
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_continue,
        }),
        onConfirm: () => {
          closePageStack({ flag: CONTINUE_SEND_FLAG });
        },
      });
    },
    [intl],
  );

  let footer = null;
  if (canContinueToSend) {
    footer = (
      <Page.FooterActions
        onConfirm={continueToSend}
        onConfirmText={intl.formatMessage({
          id: ETranslations.continue_to_send__action,
        })}
        confirmButtonProps={{
          testID: 'address-risk-check-send-action',
        }}
      />
    );
  } else if (isSendFlow && isHighOrSevere) {
    // High may continue after a confirmation; Severe can only go back.
    const continueAnywayProps: Partial<IFooterActionsProps> =
      variant === 'high'
        ? {
            stacked: true,
            onCancel: handleContinueAnyway,
            onCancelText: intl.formatMessage({
              id: ETranslations.global_continue_anyway,
            }),
            cancelButtonProps: {
              testID: 'address-risk-check-continue-anyway-action',
            },
          }
        : {};
    footer = (
      <Page.FooterActions
        onConfirm={backToEdit}
        onConfirmText={intl.formatMessage({ id: ETranslations.global_back })}
        confirmButtonProps={{
          testID: 'address-risk-check-back-action',
        }}
        {...continueAnywayProps}
      />
    );
  }

  return (
    <Page onClose={handleClose}>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.address_risk_check__title,
        })}
      />
      <Page.Body>
        <ScrollView>
          <YStack gap="$5" px="$5" pt="$5" pb="$8">
            <RiskCheckSubject
              avatar={<NetworkAvatar networkId={result.networkId} size="$10" />}
              title={result.address}
              subtitle={network?.name}
              breakTitle
              action={
                <IconButton
                  testID="address-risk-check-copy-address"
                  title={intl.formatMessage({
                    id: ETranslations.global_copy_address,
                  })}
                  variant="tertiary"
                  size="small"
                  icon="Copy3Outline"
                  onPress={handleCopyAddress}
                />
              }
            />

            <YStack gap="$4">
              <RiskCheckSummary
                level={result.level}
                title={titleText}
                description={descriptionText}
                adviceLead={adviceLead}
                advice={
                  isHighOrSevere
                    ? intl.formatMessage({
                        id: ETranslations.address_risk_check_exchange_flag__desc,
                      })
                    : undefined
                }
              >
                {isHistoryResult ? (
                  <SizableText size="$bodyMd" color="$textCaution" pt="$1.5">
                    {intl.formatMessage({
                      id: ETranslations.address_risk_check_history_result__desc,
                    })}
                  </SizableText>
                ) : null}
              </RiskCheckSummary>
              {score !== undefined ? (
                <RiskScoreCard score={score} level={result.level} />
              ) : null}
            </YStack>

            {showExposures ? (
              <RiskExposureList factors={result.reasons} />
            ) : null}

            <RiskCheckDetailsCard
              checkedAt={checkedAtText}
              reportUrl={result.reportUrl}
              reportTestID="address-risk-check-view-report"
            />

            {showMoreAnalysis ? (
              <AddressRiskMoreAnalysis
                networkId={result.networkId}
                address={result.address}
              />
            ) : null}

            <SizableText size="$bodySm" color="$textSubdued">
              {providerName
                ? intl.formatMessage(
                    {
                      id: ETranslations.address_risk_check_source_disclaimer__desc,
                    },
                    { provider: providerName },
                  )
                : intl.formatMessage({
                    id: ETranslations.address_risk_check_disclaimer__desc,
                  })}
            </SizableText>
          </YStack>
        </ScrollView>
      </Page.Body>
      {footer ? <Page.Footer>{footer}</Page.Footer> : null}
    </Page>
  );
}

function AddressRiskCheckPending({ isFailed }: { isFailed: boolean }) {
  const intl = useIntl();
  const { isInternetReachable } = useNetInfo();
  const messageIds = getAddressRiskCheckPendingMessageIds({
    isFailed,
    isInternetReachable,
  });

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.address_risk_check__title,
        })}
      />
      <Page.Body>
        <RiskCheckStatusView
          isFailed={isFailed}
          title={intl.formatMessage({ id: messageIds.title })}
          description={intl.formatMessage({ id: messageIds.description })}
        />
      </Page.Body>
    </Page>
  );
}

function AddressRiskCheckResult() {
  const route =
    useRoute<
      RouteProp<
        IModalAddressRiskCheckParamList,
        EModalAddressRiskCheckRoutes.AddressRiskCheckResult
      >
    >();
  const { checkRequest, showMoreAnalysis, onContinue } = route.params;
  const { result, isHistoryResult, isFailed } =
    useAddressRiskCheckRequest(checkRequest);

  if (!result) {
    return <AddressRiskCheckPending isFailed={isFailed} />;
  }

  return (
    <AddressRiskCheckResultContent
      result={result}
      showMoreAnalysis={showMoreAnalysis}
      onContinue={onContinue}
      isHistoryResult={isHistoryResult}
    />
  );
}

export default AddressRiskCheckResult;
