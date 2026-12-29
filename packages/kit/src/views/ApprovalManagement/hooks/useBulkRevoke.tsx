import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Badge,
  Dialog,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import type {
  IApproveInfo,
  ITransferPayload,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import type { IAddressInfo } from '@onekeyhq/shared/types/address';
import type {
  IApproval,
  IContractApproval,
} from '@onekeyhq/shared/types/approval';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useIsMounted } from '../../../hooks/useIsMounted';
import { LinkedDeck } from '../../../hooks/useLinkedList';
import {
  pushOwnConfirmSheet,
  useIsConfirmSheetEnabled,
} from '../../../hooks/useSignatureConfirm';
import { usePrimeAvailable } from '../../Prime/hooks/usePrimeAvailable';
import { usePrimeFeatureAccess } from '../../Prime/hooks/usePrimeFeatureAccess';
import { refreshExpiringTx } from '../../SignatureConfirm/utils/txQueue';
import { getRevokeConfirmTransferPayload } from '../utils/revokeConfirmUtils';

import type { IHasId } from '../../../hooks/useLinkedList';

const BUILD_REVOKE_TXS_CONCURRENCY = 3;

function useBulkRevoke() {
  const intl = useIntl();
  const { isPrimeAvailable } = usePrimeAvailable();
  const { isPrimeActive, isPrimeSubscriptionActive } = useOneKeyAuth();
  // Drives the Prime badge; access (incl. free trial) is checked on press.
  const isPrimeUser = Boolean(isPrimeSubscriptionActive);
  const { ensureFeatureAccess } = usePrimeFeatureAccess();

  const isConfirmSheetEnabled = useIsConfirmSheetEnabled();
  const [isBuildingRevokeTxs, setIsBuildingRevokeTxs] = useState(false);
  // The method dialog hands the same pending close to every tap, so a double
  // tap would otherwise start two usages and push two BulkRevoke pages.
  const isStartingBulkRevokeRef = useRef(false);
  const isOpeningOneByOneRevokeRef = useRef(false);
  const isMountedRef = useIsMounted();
  const navigation = useAppNavigation();

  const navigationToBulkRevoke = useCallback(
    async ({
      unsignedTxs,
      contractMap,
    }: {
      unsignedTxs: (IUnsignedTxPro & IHasId)[];
      contractMap: Record<string, IAddressInfo>;
    }) => {
      navigation.push(EModalApprovalManagementRoutes.BulkRevoke, {
        unsignedTxs,
        contractMap,
      });
    },
    [navigation],
  );

  // Only the access gate runs here (login, quota). The free-trial use is
  // reserved on the BulkRevoke page, when the user presses start.
  const startBulkRevokeWithAccess = useCallback(
    async ({
      unsignedTxs,
      contractMap,
    }: {
      unsignedTxs: (IUnsignedTxPro & IHasId)[];
      contractMap: Record<string, IAddressInfo>;
    }) => {
      if (isStartingBulkRevokeRef.current) {
        return;
      }
      isStartingBulkRevokeRef.current = true;
      if (!isPrimeUser) {
        defaultLogger.prime.subscription.primeEntryClick({
          featureName: EPrimeFeatures.BulkRevoke,
          entryPoint: 'approvalBulkRevoke',
          isPrimeActive,
        });
      }
      // The revoke button keeps its loading state while access is checked.
      setIsBuildingRevokeTxs(true);
      try {
        const access = await ensureFeatureAccess({
          featureId: EPrimeFeatures.BulkRevoke,
          networkId: unsignedTxs[0]?.networkId,
          // The revoke button already shows its loading.
          showLoading: false,
        });
        if (!access.granted) {
          return;
        }
      } finally {
        isStartingBulkRevokeRef.current = false;
        setIsBuildingRevokeTxs(false);
      }
      void navigationToBulkRevoke({
        unsignedTxs,
        contractMap,
      });
    },
    [ensureFeatureAccess, isPrimeActive, isPrimeUser, navigationToBulkRevoke],
  );

  const navigationToOneByOneRevoke = useCallback(
    async ({ unsignedTxs }: { unsignedTxs: (IUnsignedTxPro & IHasId)[] }) => {
      // The step before the confirm page takes a moment on TRON: a second tap
      // meanwhile must not open the page twice.
      if (isOpeningOneByOneRevokeRef.current) {
        return;
      }
      isOpeningOneByOneRevokeRef.current = true;
      // The revoke button keeps its loading state until the page opens.
      setIsBuildingRevokeTxs(true);
      let transferPayload: ITransferPayload | undefined;
      // The txs were built when the choice of how to revoke was offered. The
      // one the page opens with is refreshed first, as the ones after it are
      // at their turn.
      let txs = unsignedTxs;
      try {
        txs = [
          await refreshExpiringTx(unsignedTxs[0]),
          ...unsignedTxs.slice(1),
        ];
        transferPayload = await getRevokeConfirmTransferPayload({
          unsignedTxs: txs,
        });
      } finally {
        isOpeningOneByOneRevokeRef.current = false;
        if (isMountedRef.current) {
          setIsBuildingRevokeTxs(false);
        }
      }
      if (!isMountedRef.current) {
        return;
      }
      const confirmParams = {
        accountId: txs[0].accountId as string,
        networkId: txs[0].networkId as string,
        unsignedTxs: [txs[0]],
        isQueueMode: txs.length > 1,
        unsignedTxQueue:
          txs.length > 1
            ? new LinkedDeck<IUnsignedTxPro & IHasId>(txs)
            : undefined,
        ...(transferPayload ? { transferPayload } : {}),
      };
      // The new confirm page floats over the approvals in its own sheet, as the wallet's other requests do (T1.7).
      if (isConfirmSheetEnabled) {
        pushOwnConfirmSheet(navigation, {
          screen: EModalRoutes.SignatureConfirmModal,
          params: {
            screen: EModalSignatureConfirmRoutes.TxConfirm,
            // Once revoked, the approvals under the sheet leave with it, as they do when the request is confirmed in
            // their own modal: what they list is no longer so.
            params: { ...confirmParams, isOverSendForm: true },
          },
        });
        return;
      }
      navigation.push(EModalApprovalManagementRoutes.TxConfirm, confirmParams);
    },
    [isConfirmSheetEnabled, isMountedRef, navigation],
  );

  const navigationToBulkRevokeProcess = useCallback(
    async ({
      selectedTokens,
      tokenMap,
      contractMap,
      approvals,
    }: {
      selectedTokens: Record<string, boolean>;
      tokenMap: Record<
        string,
        {
          price: string;
          info: IToken;
        }
      >;
      contractMap: Record<string, IAddressInfo>;
      approvals: IContractApproval[];
    }) => {
      setIsBuildingRevokeTxs(true);
      const approvalBySelectedTokenKey = new Map<
        string,
        {
          contractApproval: IContractApproval;
          approval: IApproval;
        }
      >();
      approvals.forEach((contractApproval) => {
        contractApproval.approvals.forEach((approval) => {
          approvalBySelectedTokenKey.set(
            approvalUtils.buildSelectedTokenKey({
              accountId: contractApproval.accountId,
              networkId: contractApproval.networkId,
              contractAddress: contractApproval.contractAddress,
              tokenAddress: approval.tokenAddress,
              permit2Address: approval.permit2Address,
            }),
            { contractApproval, approval },
          );
        });
      });

      const selectedApprovalItems = Object.entries(selectedTokens)
        .filter(([, value]) => value)
        .map(([key]) => approvalBySelectedTokenKey.get(key));

      if (selectedApprovalItems.some((item) => !item)) {
        setIsBuildingRevokeTxs(false);
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred_desc,
          }),
        });
        return;
      }
      const validSelectedApprovalItems = selectedApprovalItems.filter(
        (item): item is NonNullable<typeof item> => Boolean(item),
      );

      const revokeInfos: (IApproveInfo & {
        accountId: string;
        networkId: string;
      })[] = [];
      const unsignedTxs: (IUnsignedTxPro & IHasId)[] = [];

      try {
        for (const item of validSelectedApprovalItems) {
          const { contractApproval, approval } = item;
          const { accountId, networkId } = contractApproval;
          const hasPermit2Metadata = approvalUtils.hasPermit2ApprovalMetadata({
            approval,
          });
          const permit2Expiration = approval.permit2Address
            ? approvalUtils.normalizePermit2ExpirationMs(approval.expirationMs)
            : undefined;
          const tokenInfo =
            tokenMap[
              approvalUtils.buildTokenMapKey({
                networkId,
                tokenAddress: approval.tokenAddress,
              })
            ]?.info;
          if (!tokenInfo) {
            setIsBuildingRevokeTxs(false);
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred_desc,
              }),
            });
            return;
          }
          if (
            hasPermit2Metadata &&
            (!approval.permit2Address || !permit2Expiration)
          ) {
            setIsBuildingRevokeTxs(false);
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.wallet_approval_permit2_data_invalid__msg,
              }),
            });
            return;
          }
          const accountAddress =
            await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
              networkId,
              accountId,
            });
          revokeInfos.push({
            accountId,
            networkId,
            owner: accountAddress,
            spender: approval.spenderAddress,
            amount: '0',
            tokenInfo,
            permit2Info:
              approval.permit2Address && permit2Expiration
                ? {
                    permit2Address: approval.permit2Address,
                    expirationSeconds: permit2Expiration.expirationSeconds,
                  }
                : undefined,
          });
        }

        // Several are built at a time, so the list opens sooner and a tx
        // that expires (TRON) is younger when its turn comes. The txs keep
        // the order of the selection.
        const builtTxs = await promiseAllSettledSlidingWindow(
          revokeInfos.map((revokeInfo) => async () => {
            const {
              accountId,
              networkId,
              owner,
              spender,
              amount,
              tokenInfo,
              permit2Info,
            } = revokeInfo;
            const unsignedTx =
              await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
                {
                  networkId,
                  accountId,
                  approveInfo: {
                    owner,
                    spender,
                    amount,
                    tokenInfo,
                    permit2Info,
                  },
                  withoutNonce: true,
                  withUuid: true,
                },
              );
            return unsignedTx as IUnsignedTxPro & IHasId;
          }),
          { concurrency: BUILD_REVOKE_TXS_CONCURRENCY },
        );
        builtTxs.forEach((unsignedTx) => {
          if (unsignedTx) {
            unsignedTxs.push(unsignedTx);
          }
        });
      } catch (error) {
        setIsBuildingRevokeTxs(false);
        throw error;
      }

      setIsBuildingRevokeTxs(false);

      if (unsignedTxs.length === 1 || !isPrimeAvailable) {
        void navigationToOneByOneRevoke({
          unsignedTxs,
        });
        return;
      }

      const dialog = Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.wallet_approval_bulk_revoke_method_title,
        }),

        renderContent: (
          <YStack gap="$3">
            <ListItem
              mx="$0"
              drillIn
              nativePressableStyle={{ flexShrink: 0 }}
              borderWidth={StyleSheet.hairlineWidth}
              borderColor="$borderSubdued"
              icon="HandPinchOutline"
              onPress={async () => {
                await dialog.close();

                void navigationToOneByOneRevoke({
                  unsignedTxs,
                });
              }}
              title={intl.formatMessage({
                id: ETranslations.wallet_approval_bulk_revoke_method_one_by_one_title,
              })}
              subtitle={intl.formatMessage({
                id: ETranslations.wallet_approval_bulk_revoke_method_one_by_one_desc,
              })}
            />
            <ListItem
              mx="$0"
              drillIn
              nativePressableStyle={{ flexShrink: 0 }}
              icon="FlashOutline"
              borderWidth={StyleSheet.hairlineWidth}
              borderColor="$borderSubdued"
              onPress={async () => {
                await dialog.close();

                if (isPrimeAvailable) {
                  void startBulkRevokeWithAccess({
                    unsignedTxs,
                    contractMap,
                  });
                } else {
                  void navigationToBulkRevoke({
                    unsignedTxs,
                    contractMap,
                  });
                }
              }}
            >
              <ListItem.Text
                flex={1}
                primary={
                  <XStack alignItems="center" gap="$2">
                    <SizableText size="$bodyLgMedium">
                      {intl.formatMessage({
                        id: ETranslations.wallet_approval_bulk_revoke_method_bulk_revoke,
                      })}
                    </SizableText>
                    {!isPrimeUser ? (
                      <Badge badgeSize="sm">
                        <Badge.Text>
                          {intl.formatMessage({
                            id: ETranslations.prime_status_prime,
                          })}
                        </Badge.Text>
                      </Badge>
                    ) : null}
                  </XStack>
                }
                secondary={intl.formatMessage({
                  id: ETranslations.wallet_approval_bulk_revoke_method_bulk_desc,
                })}
              />
            </ListItem>
          </YStack>
        ),
        showCancelButton: false,
        showConfirmButton: false,
      });
    },
    [
      intl,
      isPrimeAvailable,
      isPrimeUser,
      navigationToBulkRevoke,
      navigationToOneByOneRevoke,
      startBulkRevokeWithAccess,
    ],
  );

  return {
    isBuildingRevokeTxs,
    navigationToBulkRevoke,
    navigationToOneByOneRevoke,
    navigationToBulkRevokeProcess,
  };
}

export { useBulkRevoke };
