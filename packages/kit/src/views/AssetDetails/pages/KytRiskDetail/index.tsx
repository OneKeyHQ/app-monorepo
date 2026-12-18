import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import { Page, ScrollView, SizableText, YStack } from '@onekeyhq/components';
import HeaderIconButton from '@onekeyhq/components/src/layouts/Navigation/Header/HeaderIconButton';
import {
  RiskCheckDetailsCard,
  RiskCheckSubject,
  RiskCheckSummary,
} from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckLayout';
import type { IRiskSummaryVariant } from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import { RiskCheckStatusView } from '@onekeyhq/kit/src/components/RiskCheck/RiskCheckStatusView';
import { RiskExposureList } from '@onekeyhq/kit/src/components/RiskCheck/RiskExposureList';
import { RiskScoreCard } from '@onekeyhq/kit/src/components/RiskCheck/RiskScoreMeter';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { formatKytRiskFactorName } from '@onekeyhq/kit/src/utils/kytRiskFactorUtils';
import { RECEIVE_RISK_MONITORING_HELP_LINK } from '@onekeyhq/shared/src/config/appConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes, EModalWebViewRoutes } from '@onekeyhq/shared/src/routes';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EKytRiskLevel } from '@onekeyhq/shared/types/kyt';
import type { IKytRiskDetail } from '@onekeyhq/shared/types/kyt';

import { getKytRiskSummary } from './kytRiskDetailUtils';

import type { RouteProp } from '@react-navigation/core';

// The funds already arrived, so the advice is about what to do with them next.
// A clean result says nothing more than its title.
const SUMMARY_CONTENT: Record<
  Exclude<IRiskSummaryVariant, 'unknown'>,
  {
    title: ETranslations;
    description?: ETranslations;
    adviceLead?: ETranslations;
    advice?: ETranslations;
  }
> = {
  clean: {
    title: ETranslations.kyt_no_significant_risk_detected__title,
  },
  low: {
    title: ETranslations.kyt_low_risk_detected__title,
    description: ETranslations.kyt_low_risk_minor_links__desc,
  },
  moderate: {
    title: ETranslations.kyt_moderate_risk_detected__title,
    description: ETranslations.kyt_moderate_risk_trace__desc,
  },
  high: {
    title: ETranslations.kyt_high_risk_detected__title,
    adviceLead: ETranslations.kyt_high_risk_advice__desc,
    advice: ETranslations.kyt_exchange_flag__desc,
  },
  severe: {
    title: ETranslations.kyt_severe_risk_detected__title,
    adviceLead: ETranslations.kyt_severe_risk_advice__desc,
    advice: ETranslations.kyt_exchange_flag__desc,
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
  // The exposure glossary defaults describe an address; for an incoming
  // transfer "direct" and "share" are about where these funds came from.
  // Memoized so the glossary popover keeps a stable content reference.
  const exposureGlossary = useMemo(
    () => ({
      directDesc: intl.formatMessage({
        id: ETranslations.kyt_exposure_direct__desc,
      }),
      shareDesc: intl.formatMessage({
        id: ETranslations.kyt_exposure_share__desc,
      }),
    }),
    [intl],
  );
  const { variant, isTaggedSender } = getKytRiskSummary({
    level: riskDetail.level,
    factors: riskDetail.factors,
  });
  const subtitle = [
    riskDetail.asset.networkName,
    riskDetail.sender
      ? intl.formatMessage(
          { id: ETranslations.kyt_sent_from__title },
          {
            address: accountUtils.shortenAddress({
              address: riskDetail.sender,
              leadingLength: 6,
              trailingLength: 4,
            }),
          },
        )
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  // Shown on every state, so a checking or failed asset picked from a
  // multi-asset transaction still says which transfer it is.
  const subject = (
    <RiskCheckSubject
      avatar={
        <Token
          size="lg"
          tokenImageUri={riskDetail.asset.tokenImageUri}
          symbol={riskDetail.asset.symbol}
          networkId={riskDetail.asset.networkId}
          showNetworkIcon
        />
      }
      title={riskDetail.transferAmount || riskDetail.asset.symbol}
      subtitle={subtitle}
    />
  );
  if (variant === 'unknown') {
    return (
      <YStack flex={1}>
        <YStack px="$5" pt="$5">
          {subject}
        </YStack>
        <KytRiskDetailStatus level={riskDetail.level} />
      </YStack>
    );
  }
  const summaryContent = SUMMARY_CONTENT[variant];

  let description: ReactNode = summaryContent.description
    ? intl.formatMessage({ id: summaryContent.description })
    : undefined;
  if (isTaggedSender) {
    // The tag says it all; the exposure list would only repeat it.
    const tags = Array.from(
      new Set(
        riskDetail.factors.map((factor) =>
          formatKytRiskFactorName({ factor, intl }),
        ),
      ),
    );
    description = intl.formatMessage(
      { id: ETranslations.kyt_tagged_sender__desc },
      {
        tags: (
          <SizableText key="tags" size="$bodyMdMedium" color="$text">
            {tags.join(', ')}
          </SizableText>
        ),
      },
    );
  }
  const showExposures = riskDetail.factors.length > 0 && !isTaggedSender;
  const score =
    riskDetail.score !== undefined && Number.isFinite(riskDetail.score)
      ? riskDetail.score
      : undefined;

  return (
    <ScrollView>
      <YStack gap="$5" px="$5" pt="$5" pb="$8">
        {subject}

        <YStack gap="$4">
          <RiskCheckSummary
            level={riskDetail.level}
            title={intl.formatMessage({ id: summaryContent.title })}
            description={description}
            adviceLead={
              summaryContent.adviceLead
                ? intl.formatMessage({ id: summaryContent.adviceLead })
                : undefined
            }
            advice={
              summaryContent.advice
                ? intl.formatMessage({ id: summaryContent.advice })
                : undefined
            }
          />
          {score !== undefined ? (
            <RiskScoreCard
              score={score}
              level={riskDetail.level}
              tooltipDescription={intl.formatMessage({
                id: ETranslations.kyt_score_tooltip__desc,
              })}
            />
          ) : null}
        </YStack>

        {showExposures ? (
          <RiskExposureList
            factors={riskDetail.factors}
            glossaryOverrides={exposureGlossary}
          />
        ) : null}

        <RiskCheckDetailsCard
          checkedAt={riskDetail.checkedAt}
          reportUrl={riskDetail.reportUrl}
          reportTestID="kyt-view-report"
        />

        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.kyt_result_short_disclaimer__desc,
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
