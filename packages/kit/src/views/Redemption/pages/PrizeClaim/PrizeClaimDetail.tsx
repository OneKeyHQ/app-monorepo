import { useCallback } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Badge,
  IconButton,
  Page,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { DescriptionItem } from '@onekeyhq/kit/src/components/DescriptionItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrizeClaimStatus } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type {
  EModalReferFriendsRoutes,
  IModalReferFriendsParamList,
} from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { PrizeCard } from '../../prize/components/PrizeCard';
import { usePrizeDemoCopy } from '../../prize/demoCopy';
import { getPrizeStatusConfig } from '../../prize/status';
import { formatPrizeCode } from '../../prize/utils';
import { RedemptionTestIDs } from '../../testIDs';

import type { RouteProp } from '@react-navigation/core';

type IRouteParams = RouteProp<
  IModalReferFriendsParamList,
  EModalReferFriendsRoutes.PrizeClaimDetail
>;

function TrackingRow({
  label,
  value,
  copyTitle,
}: {
  label: string;
  value: string;
  copyTitle: string;
}) {
  const { copyText } = useClipboard();
  const handleCopy = useCallback(() => copyText(value), [copyText, value]);
  return (
    <XStack justifyContent="space-between" alignItems="center" gap="$2">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      <XStack gap="$1" alignItems="center" flexShrink={1}>
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {value}
        </SizableText>
        <IconButton
          testID={RedemptionTestIDs.prizeTrackingCopyBtn}
          variant="tertiary"
          size="small"
          icon="Copy3Outline"
          title={copyTitle}
          onPress={handleCopy}
        />
      </XStack>
    </XStack>
  );
}

function PrizeClaimDetailPage() {
  const intl = useIntl();
  const copy = usePrizeDemoCopy();
  const route = useRoute<IRouteParams>();
  const { record } = route.params;
  const status = getPrizeStatusConfig(record, copy);
  const isRejected = record.status === EPrizeClaimStatus.Rejected;

  return (
    <Page scrollEnabled>
      <Page.Header title={copy('detailTitle')} />
      <Page.Body px="$5" py="$4">
        <YStack gap="$4">
          <YStack alignItems="center" py="$2" gap="$2">
            <Badge badgeType={status.badgeType} badgeSize="lg">
              <Badge.Text>{status.label}</Badge.Text>
            </Badge>
            <SizableText size="$headingLg" textAlign="center" pt="$1">
              {record.campaignTitle}
            </SizableText>
            <SizableText
              size="$bodyMd"
              color={isRejected ? '$textCritical' : '$textSubdued'}
              textAlign="center"
            >
              {status.description}
            </SizableText>
          </YStack>

          <PrizeCard prize={record.prize} />

          <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
            {record.shipping ? (
              <>
                <DescriptionItem
                  label={copy('carrier')}
                  value={record.shipping.carrier}
                />
                <TrackingRow
                  label={copy('trackingNo')}
                  value={record.shipping.trackingNo}
                  copyTitle={intl.formatMessage({
                    id: ETranslations.global_copy,
                  })}
                />
              </>
            ) : null}
            <DescriptionItem
              label={intl.formatMessage({
                id: ETranslations.redemption_btc_label_code,
              })}
              value={formatPrizeCode(record.code)}
            />
            <DescriptionItem
              label={intl.formatMessage({
                id: ETranslations.redemption_btc_label_submitted,
              })}
              value={formatDate(record.submittedAt, { hideSeconds: true })}
            />
          </YStack>

          {record.maskedAnswers.length ? (
            <YStack gap="$2">
              <SizableText size="$headingSm" color="$textSubdued">
                {copy('yourDetails')}
              </SizableText>
              <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
                {record.maskedAnswers.map((answer) => (
                  <DescriptionItem
                    key={answer.key}
                    label={answer.label}
                    value={answer.value}
                  />
                ))}
              </YStack>
            </YStack>
          ) : null}
        </YStack>
      </Page.Body>
    </Page>
  );
}

export default PrizeClaimDetailPage;
