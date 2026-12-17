import { useCallback } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  IconButton,
  Notice,
  Page,
  SizableText,
  Stack,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { DescriptionItem } from '@onekeyhq/kit/src/components/DescriptionItem';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrizeClaimStatus } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type { IPrizeClaimRecord } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type {
  EModalReferFriendsRoutes,
  IModalReferFriendsParamList,
} from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { PrizeImage } from '../../prize/components/PrizeCard';
import { usePrizeDemoCopy } from '../../prize/demoCopy';
import { getPrizeStatusConfig } from '../../prize/status';
import { formatPrizeCode } from '../../prize/utils';
import { RedemptionTestIDs } from '../../testIDs';

import type { RouteProp } from '@react-navigation/core';

type IRouteParams = RouteProp<
  IModalReferFriendsParamList,
  EModalReferFriendsRoutes.PrizeClaimDetail
>;

function CopyableRow({
  label,
  value,
  copyTitle,
  testID,
}: {
  label: string;
  value: string;
  copyTitle: string;
  testID: string;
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
          testID={testID}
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

/** What was claimed and where it stands: the prize leads, status follows. */
function DetailHero({ record }: { record: IPrizeClaimRecord }) {
  const intl = useIntl();
  const copy = usePrizeDemoCopy();
  const status = getPrizeStatusConfig(record, copy, intl);
  const { prize } = record;
  const isRejected = record.status === EPrizeClaimStatus.Rejected;
  return (
    <YStack alignItems="center" gap="$3" pt="$2" pb="$1">
      {prize.imageUrl ? (
        <PrizeImage uri={prize.imageUrl} size="$24" borderRadius="$5" />
      ) : (
        <Stack bg="$bgStrong" borderRadius="$full" p="$4">
          <Icon name="GiftOutline" size="$8" color="$icon" />
        </Stack>
      )}
      <YStack alignItems="center" gap="$1">
        <SizableText size="$headingXl" textAlign="center">
          {prize.name ?? record.campaignTitle}
        </SizableText>
        {prize.name ? (
          <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
            {record.campaignTitle}
          </SizableText>
        ) : null}
      </YStack>
      <Badge badgeType={status.badgeType} badgeSize="lg">
        <Badge.Text>{status.label}</Badge.Text>
      </Badge>
      {isRejected ? null : (
        <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
          {status.description}
        </SizableText>
      )}
    </YStack>
  );
}

function PrizeClaimDetailPage() {
  const intl = useIntl();
  const copy = usePrizeDemoCopy();
  const route = useRoute<IRouteParams>();
  const { record } = route.params;
  const status = getPrizeStatusConfig(record, copy, intl);
  const isRejected = record.status === EPrizeClaimStatus.Rejected;
  const copyTitle = intl.formatMessage({ id: ETranslations.global_copy });
  const answers = record.maskedAnswers;

  return (
    <Page scrollEnabled>
      <Page.Header title={copy('detailTitle')} />
      <Page.Body px="$5" py="$4">
        <YStack gap="$4">
          <DetailHero record={record} />

          {isRejected ? (
            // A rejected code cannot be sent again; support takes it from here.
            <Notice
              type="critical"
              title={status.description || copy('rejectedFallback')}
              action={{
                primary: copy('contactSupport'),
                onPrimaryPress: () => {
                  void showIntercom();
                },
                primaryTestID: RedemptionTestIDs.prizeContactSupportBtn,
                placement: 'under',
              }}
            />
          ) : null}

          <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
            {record.shipping ? (
              <>
                <DescriptionItem
                  label={copy('carrier')}
                  value={record.shipping.carrier}
                />
                <CopyableRow
                  label={copy('trackingNo')}
                  value={record.shipping.trackingNo}
                  copyTitle={copyTitle}
                  testID={RedemptionTestIDs.prizeTrackingCopyBtn}
                />
              </>
            ) : null}
            <CopyableRow
              label={intl.formatMessage({
                id: ETranslations.redemption_btc_label_code,
              })}
              value={formatPrizeCode(record.code)}
              copyTitle={copyTitle}
              testID={RedemptionTestIDs.prizeCodeCopyBtn}
            />
            <DescriptionItem
              label={copy('submittedAt')}
              value={formatDate(record.submittedAt, { hideSeconds: true })}
            />
          </YStack>

          {answers.length ? (
            <YStack gap="$2">
              <SizableText size="$headingSm" color="$textSubdued">
                {copy('yourDetails')}
              </SizableText>
              <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
                {answers.map((answer) => (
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
