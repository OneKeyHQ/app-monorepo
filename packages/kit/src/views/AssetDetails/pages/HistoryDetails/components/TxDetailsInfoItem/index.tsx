import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import type { IStackProps, IXStackProps } from '@onekeyhq/components';
import {
  Button,
  IconButton,
  SizableText,
  Stack,
  XStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IXmrSentTxKeyStatus } from '@onekeyhq/kit-bg/src/services/ServicePrivacyChain';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function InfoItemGroup({ children, ...rest }: IXStackProps) {
  return (
    <XStack p="$2.5" flexWrap="wrap" {...rest}>
      {children}
    </XStack>
  );
}

export function InfoItem({
  label,
  renderContent,
  description,
  compact = false,
  compactAll = false,
  showCopy = false,
  openWithUrl,
  disabledCopy = false,
  copyContent,
  ...rest
}: {
  label?: string | ReactNode;
  renderContent?: ReactNode;
  description?: ReactNode;
  compact?: boolean;
  compactAll?: boolean;
  disabledCopy?: boolean;
  showCopy?: boolean;
  openWithUrl?: () => void;
  // Copy this value instead of renderContent, e.g. when renderContent is a
  // shortened display of the full value.
  copyContent?: string;
} & IStackProps) {
  const intl = useIntl();
  const { copyText } = useClipboard();

  return (
    <Stack
      flex={1}
      flexBasis="100%"
      p="$2.5"
      gap="$2"
      {...(compact && {
        $gtMd: {
          flexBasis: '50%',
        },
      })}
      {...(compactAll && {
        flexBasis: '50%',
      })}
      {...rest}
    >
      {label ? (
        <>
          {typeof label === 'string' ? (
            <SizableText size="$bodyMdMedium">{label}</SizableText>
          ) : (
            label
          )}
        </>
      ) : null}
      {typeof renderContent === 'string' ? (
        <XStack alignItems="flex-start" justifyContent="space-between">
          <Stack flex={1} maxWidth="$96">
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              style={{ wordBreak: 'break-all' }}
              flex={1}
              {...(description && {
                mb: '$1',
              })}
            >
              {renderContent}
            </SizableText>
            {description || null}
          </Stack>
          {showCopy || openWithUrl ? (
            <XStack gap="$3" ml="$5">
              {openWithUrl ? (
                <IconButton
                  testID="asset-details-icon-btn"
                  title={intl.formatMessage({
                    id: ETranslations.global_view_in_blockchain_explorer,
                  })}
                  variant="tertiary"
                  icon="OpenOutline"
                  size="small"
                  onPress={openWithUrl}
                />
              ) : null}
              {showCopy ? (
                <IconButton
                  testID="asset-details-icon-btn"
                  title={intl.formatMessage({ id: ETranslations.global_copy })}
                  variant="tertiary"
                  icon="Copy3Outline"
                  size="small"
                  onPress={() => {
                    if (!disabledCopy) {
                      copyText(copyContent ?? renderContent);
                    }
                  }}
                />
              ) : null}
            </XStack>
          ) : null}
        </XStack>
      ) : (
        renderContent
      )}
    </Stack>
  );
}

export type IUseXmrSentTxKeysResult = {
  status: IXmrSentTxKeyStatus['status'];
  /** Monero wallet2-standard concatenated tx key string (`txKey` + `additionalTxKeys`). */
  txKey?: string;
  additionalTxKeys: string[];
  isRevealing: boolean;
  reveal: () => Promise<void>;
};

// Monero CLI (`get_tx_key`), GUI (`WalletImpl::getTxKey`), and `monero-wallet-rpc`
// export the primary tx key concatenated with any per-output additional tx keys
// (e.g., sweep/Max-send to a subaddress) as one hex string for payment proofs.
export function formatXmrTxKeyForExport({
  txKey,
  additionalTxKeys,
}: {
  txKey: string;
  additionalTxKeys: string[];
}): string {
  return [txKey, ...additionalTxKeys].join('');
}

export function useXmrSentTxKeys({
  enabled,
  networkId,
  accountId,
  txid,
  fallbackTxid,
}: {
  enabled: boolean;
  networkId?: string;
  accountId?: string;
  txid?: string;
  fallbackTxid?: string;
}): IUseXmrSentTxKeysResult {
  const [state, setState] = useState<{
    status: IXmrSentTxKeyStatus['status'];
    txKey?: string;
    additionalTxKeys: string[];
    matchedTxid?: string;
  }>({
    status: 'none',
    additionalTxKeys: [],
  });
  const [isRevealing, setIsRevealing] = useState(false);
  const requestIdRef = useRef(0);
  const revealingRef = useRef(false);

  useEffect(() => {
    requestIdRef.current += 1;
    const currentRequestId = requestIdRef.current;
    revealingRef.current = false;
    setIsRevealing(false);
    setState({ status: 'none', additionalTxKeys: [] });

    const primaryTxid = txid?.trim() || '';
    const secondaryTxid = fallbackTxid?.trim() || '';
    const candidateTxids = [primaryTxid, secondaryTxid].filter(
      (candidate, index, list) =>
        Boolean(candidate) &&
        list.findIndex(
          (item) => item.toLowerCase() === candidate.toLowerCase(),
        ) === index,
    );

    if (
      !enabled ||
      !networkId ||
      !accountId ||
      candidateTxids.length === 0 ||
      typeof backgroundApiProxy.servicePrivacyChain?.getXmrSentTxKeyStatus !==
        'function'
    ) {
      return undefined;
    }

    let cancelled = false;
    void (async () => {
      try {
        for (const candidateTxid of candidateTxids) {
          // eslint-disable-next-line no-await-in-loop
          const result =
            await backgroundApiProxy.servicePrivacyChain.getXmrSentTxKeyStatus({
              networkId,
              accountId,
              txid: candidateTxid,
            });
          if (cancelled || requestIdRef.current !== currentRequestId) {
            return;
          }
          if (result.status === 'available') {
            setState({
              status: 'available',
              txKey: result.txKey,
              additionalTxKeys: result.additionalTxKeys,
              matchedTxid: candidateTxid,
            });
            return;
          }
          if (result.status === 'requiresDevice') {
            setState({
              status: 'requiresDevice',
              additionalTxKeys: [],
              matchedTxid: candidateTxid,
            });
            return;
          }
        }
      } catch {
        // Read-only lookup: keep hidden on failure without surfacing noise.
      }
    })();

    return () => {
      cancelled = true;
      requestIdRef.current += 1;
      revealingRef.current = false;
    };
  }, [accountId, enabled, fallbackTxid, networkId, txid]);

  const reveal = useCallback(async () => {
    const matchedTxid = state.matchedTxid;
    if (
      revealingRef.current ||
      state.status !== 'requiresDevice' ||
      !networkId ||
      !accountId ||
      !matchedTxid
    ) {
      return;
    }
    const currentRequestId = requestIdRef.current;
    revealingRef.current = true;
    setIsRevealing(true);
    try {
      const revealed =
        await backgroundApiProxy.servicePrivacyChain.revealXmrHardwareTxKeys({
          networkId,
          accountId,
          txid: matchedTxid,
        });
      if (requestIdRef.current !== currentRequestId) {
        return;
      }
      setState({
        status: 'available',
        txKey: revealed.txKey,
        additionalTxKeys: revealed.additionalTxKeys,
        matchedTxid,
      });
    } catch {
      // Errors are surfaced through @toastLocalWalletError on the background method.
    } finally {
      if (requestIdRef.current === currentRequestId) {
        revealingRef.current = false;
        setIsRevealing(false);
      }
    }
  }, [accountId, networkId, state.matchedTxid, state.status]);

  return {
    status: state.status,
    txKey: state.txKey
      ? formatXmrTxKeyForExport({
          txKey: state.txKey,
          additionalTxKeys: state.additionalTxKeys,
        })
      : undefined,
    additionalTxKeys: state.additionalTxKeys,
    isRevealing,
    reveal,
  };
}

export function XmrTxKeyInfoItem({
  xmrTxKeys,
  testID,
}: {
  xmrTxKeys: IUseXmrSentTxKeysResult;
  testID?: string;
}) {
  const intl = useIntl();

  if (xmrTxKeys.status === 'none') {
    return null;
  }

  const label = intl.formatMessage({
    id: ETranslations.tx_history_tx_key__title,
  });

  if (xmrTxKeys.status === 'requiresDevice') {
    return (
      <InfoItem
        testID={testID}
        label={label}
        renderContent={
          <XStack>
            <Button
              testID={testID ? `${testID}-reveal` : undefined}
              size="small"
              variant="secondary"
              loading={xmrTxKeys.isRevealing}
              onPress={() => {
                void xmrTxKeys.reveal();
              }}
            >
              {intl.formatMessage({ id: ETranslations.global_view })}
            </Button>
          </XStack>
        }
      />
    );
  }

  if (!xmrTxKeys.txKey) {
    return null;
  }

  return (
    <InfoItem
      testID={testID}
      label={label}
      renderContent={xmrTxKeys.txKey}
      showCopy
    />
  );
}
