import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Dialog,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { DataViewerTab } from '@onekeyhq/kit/src/views/SignatureConfirm/components/SignatureConfirmDataViewer';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import {
  getSignedMessageDisplayText,
  getSignedMessagePrimaryType,
} from './signatureRecordRows';

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <XStack gap="$4" justifyContent="space-between" alignItems="flex-start">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      <XStack flex={1} justifyContent="flex-end" alignItems="center" gap="$2">
        {children}
      </XStack>
    </XStack>
  );
}

function SignTextDetailContent({ item }: { item: ISignedMessage }) {
  const intl = useIntl();
  const primaryType = getSignedMessagePrimaryType(item);
  return (
    <YStack gap="$5" testID="signature-signed-text-detail">
      <YStack gap="$3">
        <InfoRow
          label={intl.formatMessage({ id: ETranslations.global_date })}
        >
          <SizableText size="$bodyMdMedium" textAlign="right">
            {formatDate(new Date(item.createdAt))}
          </SizableText>
        </InfoRow>
        <InfoRow
          label={intl.formatMessage({
            id: ETranslations.global_network,
          })}
        >
          <NetworkAvatar size={16} networkId={item.networkId} />
          <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
            {item.network?.name ?? item.networkId}
          </SizableText>
        </InfoRow>
        <InfoRow
          label={intl.formatMessage({
            id: ETranslations.global_address,
          })}
        >
          <SizableText
            size="$bodyMdMedium"
            textAlign="right"
            flexShrink={1}
            className="break-all"
          >
            {item.address}
          </SizableText>
        </InfoRow>
        {primaryType ? (
          <XStack>
            <Badge badgeType="info" badgeSize="sm">
              {primaryType}
            </Badge>
          </XStack>
        ) : null}
      </YStack>
      <DataViewerTab
        showCopy
        dataGroup={[
          {
            title: intl.formatMessage({
              id: ETranslations.dapp_connect_message,
            }),
            data: getSignedMessageDisplayText(item),
          },
        ]}
      />
    </YStack>
  );
}

/** Full signed content: the card only previews the first lines. */
export function showSignTextDetailDialog(item: ISignedMessage) {
  Dialog.show({
    title: item.title,
    renderContent: <SignTextDetailContent item={item} />,
    showFooter: false,
  });
}
