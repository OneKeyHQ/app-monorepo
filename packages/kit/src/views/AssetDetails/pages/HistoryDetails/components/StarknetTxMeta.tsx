import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  NumberSizeableText,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AddressInfo } from '@onekeyhq/kit/src/components/AddressInfo';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useStarknetPrivacySession } from '@onekeyhq/kit/src/views/StarknetPrivacy/hooks/useStarknetPrivacySession';
import { readStarknetPrivacyBlock } from '@onekeyhq/kit/src/views/StarknetPrivacy/utils/starknetPrivacyUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IAccountHistoryTx,
  IOnChainHistoryTx,
} from '@onekeyhq/shared/types/history';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import { InfoItem, InfoItemGroup } from './TxDetailsInfoItem';

// A Starknet private transfer keeps its amount and both sides off the chain: the wallet reads them with the account's
// keys, again after each unlock. `isResolving` until this unlock's read is back; `tx` is undefined if it couldn't be read.
export function useStarknetPrivateHistoryTx({
  decodedTx,
  enabled = true,
}: {
  decodedTx: IDecodedTx | undefined;
  enabled?: boolean;
}): {
  isPrivateTransfer: boolean;
  isResolving: boolean;
  tx?: IAccountHistoryTx;
} {
  const privacy = readStarknetPrivacyBlock(decodedTx?.extraInfo);
  const isPrivateTransfer =
    privacy?.kind === 'transfer' && !decodedTx?.actions[0]?.assetTransfer;
  const shouldResolve = enabled && isPrivateTransfer;
  const session = useStarknetPrivacySession({
    enabled: shouldResolve,
    onLock: () => undefined,
  });
  const networkId = decodedTx?.networkId;
  const accountId = decodedTx?.accountId;
  const txid = decodedTx?.txid;

  const { result: resolved } = usePromiseResult(async () => {
    if (!shouldResolve || !networkId || !accountId || !txid) {
      return { session, tx: undefined };
    }
    const tx = await backgroundApiProxy.serviceStarknetPrivacy
      .resolvePrivateHistoryTx({ networkId, accountId, txid })
      .catch(() => undefined);
    return { session, tx };
  }, [shouldResolve, session, networkId, accountId, txid]);
  const isRead = resolved?.session === session;
  return {
    isPrivateTransfer: shouldResolve,
    isResolving: shouldResolve && !isRead,
    tx: isRead ? resolved?.tx : undefined,
  };
}

function StarknetAttributes({
  decodedTx,
}: {
  decodedTx: IDecodedTx;
  txDetails?: IOnChainHistoryTx;
}) {
  const intl = useIntl();
  const { isPrivateTransfer, tx: decryptedTx } = useStarknetPrivateHistoryTx({
    decodedTx,
  });

  if (!isPrivateTransfer) {
    return null;
  }

  const assetTransfer = decryptedTx?.decodedTx.actions[0]?.assetTransfer;
  const sendTransfer = assetTransfer?.sends?.[0];
  const receiveTransfer = assetTransfer?.receives?.[0];
  const primaryTransfer = sendTransfer ?? receiveTransfer;

  if (!primaryTransfer) {
    return null;
  }

  const isReceive = !sendTransfer && Boolean(receiveTransfer);
  const fromAddress =
    primaryTransfer.from ??
    assetTransfer?.from ??
    decryptedTx?.decodedTx.signer;
  const toAddress = primaryTransfer.to ?? assetTransfer?.to;

  return (
    <Stack flex={1} flexBasis="100%" p="$2.5">
      <YStack
        bg="$bgSubdued"
        borderRadius="$3"
        borderWidth={StyleSheet.hairlineWidth}
        borderColor="$borderSubdued"
        p="$3"
        gap="$2"
      >
        <InfoItemGroup p="$0">
          <InfoItem
            px="$0"
            py="$1.5"
            label={
              <XStack
                alignItems="center"
                justifyContent="space-between"
                width="100%"
              >
                <SizableText size="$bodyMdMedium">
                  {intl.formatMessage({ id: ETranslations.content__amount })}
                </SizableText>
                <XStack alignItems="center" gap="$1">
                  <Icon name="LockOutline" size="$3.5" color="$iconSubdued" />
                  <SizableText size="$bodySm" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.private_send_private_option,
                    })}
                  </SizableText>
                </XStack>
              </XStack>
            }
            renderContent={
              <NumberSizeableText
                formatter="balance"
                size="$bodyMdMedium"
                color={isReceive ? '$textSuccess' : '$text'}
                formatterOptions={{
                  tokenSymbol: primaryTransfer.symbol,
                  showPlusMinusSigns: true,
                }}
              >
                {`${isReceive ? '+' : '-'}${primaryTransfer.amount}`}
              </NumberSizeableText>
            }
          />
          {fromAddress ? (
            <InfoItem
              px="$0"
              py="$1.5"
              label={intl.formatMessage({ id: ETranslations.global_from })}
              renderContent={fromAddress}
              showCopy
              description={
                <AddressInfo
                  address={fromAddress}
                  networkId={decodedTx.networkId}
                  accountId={decodedTx.accountId}
                />
              }
            />
          ) : null}
          {toAddress ? (
            <InfoItem
              px="$0"
              py="$1.5"
              label={intl.formatMessage({ id: ETranslations.global_to })}
              renderContent={toAddress}
              showCopy
              description={
                <AddressInfo
                  address={toAddress}
                  networkId={decodedTx.networkId}
                  accountId={decodedTx.accountId}
                />
              }
            />
          ) : null}
        </InfoItemGroup>
      </YStack>
    </Stack>
  );
}

export { StarknetAttributes };
