import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Icon, SizableText, Stack, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { useSwapRecipientAddressInfo } from '../../hooks/useSwapAccount';

export function useSwapRecipientLabels(
  recipientInfo: ReturnType<typeof useSwapRecipientAddressInfo>,
) {
  const intl = useIntl();
  const address = recipientInfo?.showAddress;
  const isExtAccount = recipientInfo?.isExtAccount;
  const walletName = recipientInfo?.accountInfo?.walletName;
  const accountName = recipientInfo?.accountInfo?.accountName;
  return useMemo(() => {
    let account = '';
    if (address) {
      account = isExtAccount
        ? intl.formatMessage({
            id: ETranslations.swap_page_recipient_external_account,
          })
        : [walletName, accountName].filter(Boolean).join('-');
    }
    return {
      sendTo: intl.formatMessage({
        id: ETranslations.swap_page_recipient_send_to,
      }),
      address:
        address ??
        intl.formatMessage({ id: ETranslations.swap_page_recipient_add }),
      account,
    };
  }, [accountName, address, intl, isExtAccount, walletName]);
}

/** "Send to" with the chosen recipient, shared by every Swap order form. */
export function SwapRecipientRow({
  labels,
  onOpenRecipientAddress,
}: {
  labels: ReturnType<typeof useSwapRecipientLabels>;
  onOpenRecipientAddress: () => void;
}) {
  return (
    <XStack flex={1} minWidth={0} gap="$1.5" alignItems="center">
      <Stack>
        <Icon name="AddedPeopleOutline" size="$5" color="$iconSubdued" />
      </Stack>
      <XStack flex={1} alignItems="center" gap="$1.5" minWidth={0}>
        <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
          {labels.sendTo}
        </SizableText>
        <SizableText
          flexShrink={labels.account ? 0 : 1}
          numberOfLines={1}
          size="$bodyMd"
          cursor="pointer"
          textDecorationLine="underline"
          onPress={onOpenRecipientAddress}
        >
          {labels.address}
        </SizableText>
        {labels.account ? (
          <XStack flexShrink={1} minWidth={0}>
            <SizableText
              testID="swap-recipient-account"
              flexShrink={1}
              minWidth={0}
              size="$bodyMd"
              color="$textSubdued"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {`(${labels.account}`}
            </SizableText>
            <SizableText flexShrink={0} size="$bodyMd" color="$textSubdued">
              )
            </SizableText>
          </XStack>
        ) : null}
      </XStack>
    </XStack>
  );
}
