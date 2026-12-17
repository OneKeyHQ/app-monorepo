import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Divider,
  Icon,
  IconButton,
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
import type {
  IPrizeClaimRecord,
  IPrizeMaskedAnswer,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type {
  EModalReferFriendsRoutes,
  IModalReferFriendsParamList,
} from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { PrizeImage, ShippingLabel } from '../../prize/components/PrizeCard';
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

// Keys the shipping templates use; their answers read as one parcel label.
// Forms with other keys fall back to plain label/value rows.
const LABEL_KEYS = {
  name: 'recipientName',
  phone: 'phone',
  address: 'address',
} as const;

function DetailCard({ children }: { children: ReactNode }) {
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
      {children}
    </YStack>
  );
}

function AnswerRows({ answers }: { answers: IPrizeMaskedAnswer[] }) {
  return answers.map((answer) => (
    <DescriptionItem
      key={answer.key}
      label={answer.label}
      value={answer.value}
    />
  ));
}

/** Where the claim stands, as the page heading: no badge, one line of why. */
function StatusHeader({ record }: { record: IPrizeClaimRecord }) {
  const intl = useIntl();
  const status = getPrizeStatusConfig(record, intl);
  const isRejected = record.status === EPrizeClaimStatus.Rejected;
  const description = isRejected
    ? status.description ||
      intl.formatMessage({
        id: ETranslations.redemption_prize_rejected_fallback__msg,
      })
    : status.description;
  return (
    <YStack gap="$1.5">
      <SizableText size="$heading2xl">{status.label}</SizableText>
      {description ? (
        <SizableText size="$bodyLg" color="$textSubdued">
          {description}
        </SizableText>
      ) : null}
    </YStack>
  );
}

/** The parcel: tracking first, then who and where it goes. */
function ParcelCard({
  record,
  name,
  phone,
  address,
  extra,
  copyTitle,
}: {
  record: IPrizeClaimRecord;
  name?: IPrizeMaskedAnswer;
  phone?: IPrizeMaskedAnswer;
  address?: IPrizeMaskedAnswer;
  extra: IPrizeMaskedAnswer[];
  copyTitle: string;
}) {
  const { copyText } = useClipboard();
  const { shipping } = record;
  return (
    <DetailCard>
      {shipping ? (
        <>
          <XStack alignItems="center" gap="$2">
            <SizableText size="$bodyMdMedium" flex={1} numberOfLines={1}>
              {`${shipping.carrier} ${shipping.trackingNo}`}
            </SizableText>
            <IconButton
              testID={RedemptionTestIDs.prizeTrackingCopyBtn}
              variant="tertiary"
              size="small"
              icon="Copy3Outline"
              title={copyTitle}
              onPress={() => copyText(shipping.trackingNo)}
            />
          </XStack>
          {address || extra.length ? <Divider /> : null}
        </>
      ) : null}
      {address ? (
        <ShippingLabel
          name={name?.value}
          phone={phone?.value}
          address={address.value}
        />
      ) : null}
      {extra.length ? <AnswerRows answers={extra} /> : null}
    </DetailCard>
  );
}

/** What was claimed and with which code. */
function ClaimCard({
  record,
  answers,
  copyTitle,
}: {
  record: IPrizeClaimRecord;
  answers: IPrizeMaskedAnswer[];
  copyTitle: string;
}) {
  const intl = useIntl();
  const { prize } = record;
  return (
    <DetailCard>
      <XStack gap="$3" alignItems="center">
        {prize.imageUrl ? (
          <PrizeImage uri={prize.imageUrl} size="$12" p="$1" bg="$bgApp" />
        ) : (
          <Stack
            w="$12"
            h="$12"
            bg="$bgApp"
            borderRadius="$3"
            borderCurve="continuous"
            alignItems="center"
            justifyContent="center"
          >
            <Icon name="GiftOutline" size="$6" color="$iconSubdued" />
          </Stack>
        )}
        <YStack flex={1} gap="$0.5">
          <SizableText size="$bodyLgMedium" numberOfLines={2}>
            {prize.name ?? record.campaignTitle}
          </SizableText>
          {prize.name ? (
            <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
              {record.campaignTitle}
            </SizableText>
          ) : null}
        </YStack>
      </XStack>
      <Divider />
      <CopyableRow
        label={intl.formatMessage({
          id: ETranslations.redemption_btc_label_code,
        })}
        value={formatPrizeCode(record.code)}
        copyTitle={copyTitle}
        testID={RedemptionTestIDs.prizeCodeCopyBtn}
      />
      <DescriptionItem
        label={intl.formatMessage({
          id: ETranslations.redemption_prize_submitted_at__title,
        })}
        value={formatDate(record.submittedAt, { hideSeconds: true })}
      />
      {answers.length ? <AnswerRows answers={answers} /> : null}
    </DetailCard>
  );
}

function PrizeClaimDetailPage() {
  const intl = useIntl();
  const route = useRoute<IRouteParams>();
  const { record } = route.params;
  const copyTitle = intl.formatMessage({ id: ETranslations.global_copy });
  const answers = record.maskedAnswers;
  const find = (key: string) => answers.find((a) => a.key === key);
  const address = find(LABEL_KEYS.address);
  const name = address ? find(LABEL_KEYS.name) : undefined;
  const phone = address ? find(LABEL_KEYS.phone) : undefined;
  const rest = answers.filter((a) => ![address, name, phone].includes(a));
  const isRejected = record.status === EPrizeClaimStatus.Rejected;
  // Taking the close argument keeps Page.Footer from popping the page.
  const handleContactSupport = useCallback((_close: () => void) => {
    void showIntercom();
  }, []);

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.redemption_prize_detail__title,
        })}
      />
      <Page.Body px="$5" py="$4">
        <YStack gap="$5">
          <StatusHeader record={record} />
          <YStack gap="$3">
            {address || record.shipping ? (
              <ParcelCard
                record={record}
                name={name}
                phone={phone}
                address={address}
                extra={address ? rest : []}
                copyTitle={copyTitle}
              />
            ) : null}
            <ClaimCard
              record={record}
              answers={address ? [] : rest}
              copyTitle={copyTitle}
            />
          </YStack>
        </YStack>
      </Page.Body>
      {isRejected ? (
        // A rejected code cannot be sent again; support takes it from here.
        <Page.Footer
          onConfirm={handleContactSupport}
          onConfirmText={intl.formatMessage({
            id: ETranslations.redemption_prize_contact_support__action,
          })}
          confirmButtonProps={{
            testID: RedemptionTestIDs.prizeContactSupportBtn,
          }}
        />
      ) : null}
    </Page>
  );
}

export default PrizeClaimDetailPage;
