import { useCallback } from 'react';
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

// TODO(i18n): draft copy, replace with keys once added to onekey-i18n.
const KYT_COPY_DRAFT = {
  lowDesc: 'Only minor links to risk entities.',
  moderateDesc:
    'Part of these funds traces back to risk entities. An exchange may ask about them.',
  highAdvice: 'Check with the sender before depositing to an exchange.',
  severeAdvice: "Don't deposit to an exchange.",
  exchangeFlag: 'Regulated exchanges may flag these funds.',
  taggedSender: 'The sending address is tagged as {tags}.',
  sender: 'From {address}',
  exposureDirect: 'Linked to the entity with no address in between.',
  exposureShare: "Portion of this transfer's funds traced to the entity.",
  scoreTooltip:
    'Based on where these funds came from. Higher scores mean stronger links to risk entities.',
  disclaimer: "For reference only. OneKey doesn't block these funds.",
};

// The exposure glossary defaults describe an address; for an incoming transfer
// "direct" and "share" are about where these funds came from.
const KYT_EXPOSURE_GLOSSARY = {
  directDesc: KYT_COPY_DRAFT.exposureDirect,
  shareDesc: KYT_COPY_DRAFT.exposureShare,
};

// The funds already arrived, so the advice is about what to do with them next.
// A clean result says nothing more than its title.
const SUMMARY_CONTENT: Record<
  Exclude<IRiskSummaryVariant, 'unknown'>,
  {
    title: ETranslations;
    description?: string;
    adviceLead?: string;
    advice?: string;
  }
> = {
  clean: {
    title: ETranslations.kyt_no_significant_risk_detected__title,
  },
  low: {
    title: ETranslations.kyt_low_risk_detected__title,
    description: KYT_COPY_DRAFT.lowDesc,
  },
  moderate: {
    title: ETranslations.kyt_moderate_risk_detected__title,
    description: KYT_COPY_DRAFT.moderateDesc,
  },
  high: {
    title: ETranslations.kyt_high_risk_detected__title,
    adviceLead: KYT_COPY_DRAFT.highAdvice,
    advice: KYT_COPY_DRAFT.exchangeFlag,
  },
  severe: {
    title: ETranslations.kyt_severe_risk_detected__title,
    adviceLead: KYT_COPY_DRAFT.severeAdvice,
    advice: KYT_COPY_DRAFT.exchangeFlag,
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

  let description: ReactNode = summaryContent.description;
  if (isTaggedSender) {
    // The tag says it all; the exposure list would only repeat it.
    const tags = Array.from(
      new Set(
        riskDetail.factors.map((factor) =>
          formatKytRiskFactorName({ factor, intl }),
        ),
      ),
    );
    const [before, after] = KYT_COPY_DRAFT.taggedSender.split('{tags}');
    description = (
      <>
        {before}
        <SizableText size="$bodyMdMedium" color="$text">
          {tags.join(', ')}
        </SizableText>
        {after}
      </>
    );
  }
  const showExposures = riskDetail.factors.length > 0 && !isTaggedSender;
  const score =
    riskDetail.score !== undefined && Number.isFinite(riskDetail.score)
      ? riskDetail.score
      : undefined;
  const subtitle = [
    riskDetail.asset.networkName,
    riskDetail.sender
      ? KYT_COPY_DRAFT.sender.replace(
          '{address}',
          accountUtils.shortenAddress({
            address: riskDetail.sender,
            leadingLength: 6,
            trailingLength: 4,
          }),
        )
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <ScrollView>
      <YStack gap="$5" px="$5" pt="$5" pb="$8">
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

        <YStack gap="$4">
          <RiskCheckSummary
            level={riskDetail.level}
            title={intl.formatMessage({ id: summaryContent.title })}
            description={description}
            adviceLead={summaryContent.adviceLead}
            advice={summaryContent.advice}
          />
          {score !== undefined ? (
            <RiskScoreCard
              score={score}
              level={riskDetail.level}
              tooltipDescription={KYT_COPY_DRAFT.scoreTooltip}
            />
          ) : null}
        </YStack>

        {showExposures ? (
          <RiskExposureList
            factors={riskDetail.factors}
            glossaryOverrides={KYT_EXPOSURE_GLOSSARY}
          />
        ) : null}

        <RiskCheckDetailsCard
          checkedAt={riskDetail.checkedAt}
          reportUrl={riskDetail.reportUrl}
          reportTestID="kyt-view-report"
        />

        <SizableText size="$bodySm" color="$textSubdued">
          {KYT_COPY_DRAFT.disclaimer}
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
