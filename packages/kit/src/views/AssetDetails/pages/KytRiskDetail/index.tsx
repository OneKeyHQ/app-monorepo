import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Divider,
  Page,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import HeaderIconButton from '@onekeyhq/components/src/layouts/Navigation/Header/HeaderIconButton';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { RiskCheckReportRow } from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckReportRow';
import type { IRiskSummaryVariant } from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import { CardRow } from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckShared';
import { RiskCheckStatusView } from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckStatusView';
import { RiskExposureList } from '@onekeyhq/kit/src/components/RiskCheck/RiskExposureList';
import { RiskScoreMeter } from '@onekeyhq/kit/src/components/RiskCheck/RiskScoreMeter';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { formatKytRiskFactorName } from '@onekeyhq/kit/src/utils/kytRiskFactorUtils';
import { KYT_LEVEL_TEXT_COLOR } from '@onekeyhq/kit/src/utils/kytRiskLevelColorUtils';
import { RECEIVE_RISK_MONITORING_HELP_LINK } from '@onekeyhq/shared/src/config/appConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes, EModalWebViewRoutes } from '@onekeyhq/shared/src/routes';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';
import { EKytRiskLevel } from '@onekeyhq/shared/types/kyt';
import type { IKytRiskDetail } from '@onekeyhq/shared/types/kyt';

import { getKytRiskSummary } from './kytRiskDetailUtils';

import type { RouteProp } from '@react-navigation/core';

// TODO(i18n): draft copy, replace with keys once added to onekey-i18n.
const KYT_COPY_DRAFT = {
  exchangeFlag: 'Regulated exchanges may flag these funds.',
  severeAdvice: "Don't deposit to an exchange.",
  taggedSenderPrefix: 'The sending address is tagged as ',
  taggedSenderSuffix: '.',
  exposureDirect: 'Linked to the entity with no address in between.',
  exposureShare: "Portion of this transfer's funds traced to the entity.",
  scoreTooltip:
    'Based on where these funds came from. Higher scores mean stronger links to risk entities.',
};

// The exposure glossary defaults describe an address; for an incoming transfer
// "direct" and "share" are about where these funds came from.
const KYT_EXPOSURE_GLOSSARY = {
  directDesc: KYT_COPY_DRAFT.exposureDirect,
  shareDesc: KYT_COPY_DRAFT.exposureShare,
};

const SUMMARY_CONTENT: Record<
  Exclude<IRiskSummaryVariant, 'unknown'>,
  // High and Severe show the advice in place of a description that only
  // repeats the title.
  { title: ETranslations; description?: ETranslations }
> = {
  clean: {
    title: ETranslations.kyt_no_significant_risk_detected__title,
    description: ETranslations.kyt_no_significant_risk_detected__desc,
  },
  low: {
    title: ETranslations.kyt_low_risk_detected__title,
    description: ETranslations.kyt_low_risk_detail__desc,
  },
  moderate: {
    title: ETranslations.kyt_moderate_risk_detected__title,
    description: ETranslations.kyt_moderate_risk_detail__desc,
  },
  high: {
    title: ETranslations.kyt_high_risk_detected__title,
  },
  severe: {
    title: ETranslations.kyt_severe_risk_detected__title,
  },
};

function KytRiskDetailStatus({ level }: { level: EKytRiskLevel }) {
  const intl = useIntl();
  const isChecking = level === EKytRiskLevel.Checking;
  return (
    <RiskCheckStatusView
      isFailed={!isChecking}
      title={intl.formatMessage({
        id: isChecking
          ? ETranslations.kyt_risk_level_checking__desc
          : ETranslations.kyt_risk_check_failed__title,
      })}
      description={intl.formatMessage({
        id: isChecking
          ? ETranslations.kyt_risk_checking_detail__desc
          : ETranslations.kyt_risk_check_failed__desc,
      })}
    />
  );
}

function KytRiskDetailContent({ riskDetail }: { riskDetail: IKytRiskDetail }) {
  const intl = useIntl();
  const { variant, isTaggedSender } = getKytRiskSummary({
    level: riskDetail.level,
    factors: riskDetail.factors,
  });
  if (variant === 'unknown') {
    return <KytRiskDetailStatus level={riskDetail.level} />;
  }
  const summaryContent = SUMMARY_CONTENT[variant];

  let descriptionText: ReactNode;
  if (isTaggedSender) {
    // Name the tag up front; the list below still shows its category and
    // amount, which the tag alone does not.
    const tags = Array.from(
      new Set(
        riskDetail.factors.map((factor) =>
          formatKytRiskFactorName({ factor, intl }),
        ),
      ),
    );
    descriptionText = (
      <>
        {KYT_COPY_DRAFT.taggedSenderPrefix}
        <SizableText size="$bodyMdMedium" color="$text">
          {tags.join(', ')}
        </SizableText>
        {KYT_COPY_DRAFT.taggedSenderSuffix}
      </>
    );
  } else if (summaryContent.description) {
    descriptionText = intl.formatMessage({ id: summaryContent.description });
  }
  const isHighOrSevere = variant === 'high' || variant === 'severe';
  const showExposures = riskDetail.factors.length > 0;
  const score =
    riskDetail.score !== undefined && Number.isFinite(riskDetail.score)
      ? riskDetail.score
      : undefined;

  return (
    <ScrollView>
      <YStack gap="$5" px="$5" pt="$5" pb="$8">
        <YStack gap="$4">
          <YStack gap="$1">
            <SizableText
              size="$headingXl"
              color={KYT_LEVEL_TEXT_COLOR[riskDetail.level]}
              numberOfLines={2}
            >
              {intl.formatMessage({ id: summaryContent.title })}
            </SizableText>
            {descriptionText ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {descriptionText}
              </SizableText>
            ) : null}
            {/* The funds already arrived; the advice is about what to do with
              them next. */}
            {isHighOrSevere ? (
              <SizableText size="$bodyMd">
                {variant === 'severe' ? (
                  <SizableText size="$bodyMdMedium">
                    {`${KYT_COPY_DRAFT.severeAdvice} `}
                  </SizableText>
                ) : null}
                {KYT_COPY_DRAFT.exchangeFlag}
              </SizableText>
            ) : null}
          </YStack>

          {score !== undefined ? (
            <YStack
              p="$4"
              bg="$bgSubdued"
              borderRadius="$3"
              borderCurve="continuous"
            >
              <RiskScoreMeter
                score={score}
                level={riskDetail.level}
                tooltipDescription={KYT_COPY_DRAFT.scoreTooltip}
              />
            </YStack>
          ) : null}
        </YStack>

        {showExposures ? (
          <RiskExposureList
            factors={riskDetail.factors}
            glossaryOverrides={KYT_EXPOSURE_GLOSSARY}
          />
        ) : null}

        <YStack
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
          borderRadius="$3"
          borderCurve="continuous"
          overflow="hidden"
        >
          {riskDetail.asset.networkName ? (
            <>
              <CardRow
                label={intl.formatMessage({
                  id: ETranslations.global_network,
                })}
              >
                <XStack
                  ai="center"
                  jc="flex-end"
                  gap="$1.5"
                  maxWidth="70%"
                  flexShrink={1}
                >
                  <NetworkAvatar
                    networkId={riskDetail.asset.networkId}
                    size="$5"
                  />
                  <SizableText
                    size="$bodyMdMedium"
                    textAlign="right"
                    numberOfLines={1}
                    flexShrink={1}
                  >
                    {riskDetail.asset.networkName}
                  </SizableText>
                </XStack>
              </CardRow>
              <Divider />
            </>
          ) : null}

          <CardRow
            label={intl.formatMessage({
              id: ETranslations.global_asset,
            })}
          >
            <XStack
              ai="center"
              jc="flex-end"
              gap="$1.5"
              maxWidth="70%"
              flexShrink={1}
            >
              <Token
                size="sm"
                tokenImageUri={riskDetail.asset.tokenImageUri}
                symbol={riskDetail.asset.symbol}
              />
              <SizableText
                size="$bodyMdMedium"
                textAlign="right"
                numberOfLines={1}
                flexShrink={1}
              >
                {riskDetail.transferAmount || riskDetail.asset.symbol}
              </SizableText>
            </XStack>
          </CardRow>

          {riskDetail.checkedAt ? (
            <>
              <Divider />
              <CardRow
                label={intl.formatMessage({
                  id: ETranslations.kyt_last_checked__title,
                })}
              >
                <SizableText
                  size="$bodyMdMedium"
                  textAlign="right"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {riskDetail.checkedAt}
                </SizableText>
              </CardRow>
            </>
          ) : null}

          <RiskCheckReportRow
            reportUrl={riskDetail.reportUrl}
            testID="kyt-view-report"
          />
        </YStack>

        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.kyt_result_disclaimer__desc,
          })}
        </SizableText>
      </YStack>
    </ScrollView>
  );
}

function KytRiskDetail() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const route =
    useRoute<
      RouteProp<
        IModalAssetDetailsParamList,
        EModalAssetDetailRoutes.KytRiskDetail
      >
    >();

  const { riskDetail } = route.params;

  const headerRight = useCallback(
    () => (
      <HeaderIconButton
        icon="QuestionmarkOutline"
        onPress={() => {
          navigation.pushModal(EModalRoutes.WebViewModal, {
            screen: EModalWebViewRoutes.WebView,
            params: {
              url: RECEIVE_RISK_MONITORING_HELP_LINK,
              title: intl.formatMessage({
                id: ETranslations.prime_feature_receive_risk_monitoring__title,
              }),
            },
          });
        }}
      />
    ),
    [intl, navigation],
  );

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.kyt_source_of_funds_risk_check__title,
        })}
        headerRight={headerRight}
      />
      <Page.Body>
        <KytRiskDetailContent riskDetail={riskDetail} />
      </Page.Body>
    </Page>
  );
}

export default KytRiskDetail;
