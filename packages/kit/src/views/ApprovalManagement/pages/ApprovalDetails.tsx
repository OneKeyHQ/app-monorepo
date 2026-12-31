import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import type { ICheckedState } from '@onekeyhq/components';
import {
  Badge,
  Button,
  Divider,
  IconButton,
  ListView,
  Notice,
  Page,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
} from '@onekeyhq/shared/src/routes';
import type { IModalApprovalManagementParamList } from '@onekeyhq/shared/src/routes/approvalManagement';
import { EModalApprovalManagementRoutes } from '@onekeyhq/shared/src/routes/approvalManagement';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import approvalUtils from '@onekeyhq/shared/src/utils/approvalUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IApproval } from '@onekeyhq/shared/types/approval';
import type { IToken } from '@onekeyhq/shared/types/token';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { Token } from '../../../components/Token';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useIsMounted } from '../../../hooks/useIsMounted';
import { useIsConfirmSheetEnabled } from '../../../hooks/useSignatureConfirm';
import {
  ProviderJotaiContextApprovalList,
  useApprovalListActions,
  useContractMapAtom,
  useTokenMapAtom,
} from '../../../states/jotai/contexts/approvalList';
import { openExplorerAddressUrl } from '../../../utils/explorerUtils';
import ApprovalActions from '../components/ApprovalActions';
import {
  ApprovalManagementContext,
  useApprovalManagementContext,
} from '../components/ApprovalManagementContext';
import ApprovedTokenItem from '../components/ApprovedTokenItem';
import { useBulkRevoke } from '../hooks/useBulkRevoke';
import { ApprovalManagementTestIDs } from '../testIDs';
import { getRevokeConfirmTransferPayload } from '../utils/revokeConfirmUtils';

import type { RouteProp } from '@react-navigation/core';

function ApprovalDetails() {
  const route =
    useRoute<
      RouteProp<
        IModalApprovalManagementParamList,
        EModalApprovalManagementRoutes.ApprovalDetails
      >
    >();
  const {
    approval,
    isSelectMode,
    onSelected,
    selectedTokens: selectedTokensProp,
    tokenMap: tokenMapProp,
    contractMap: contractMapProp,
  } = route.params;

  const intl = useIntl();

  const { copyText } = useClipboard();

  const navigation = useAppNavigation();
  const isConfirmSheetEnabled = useIsConfirmSheetEnabled();

  const isMountedRef = useIsMounted();

  const [isBulkRevokeMode, setIsBulkRevokeMode] = useState(false);

  const { updateTokenMap, updateContractMap } =
    useApprovalListActions().current;

  const [{ tokenMap }] = useTokenMapAtom();

  const {
    selectedTokens,
    setSelectedTokens,
    setIsBuildingRevokeTxs,
    isBuildingRevokeTxs,
  } = useApprovalManagementContext();

  const { isSelectAllTokens, selectedCount } = useMemo(() => {
    return approvalUtils.checkIsSelectAllTokens({
      approvals: [approval],
      selectedTokens,
    });
  }, [approval, selectedTokens]);

  const [{ contractMap }] = useContractMapAtom();

  const { navigationToBulkRevokeProcess } = useBulkRevoke();

  const contract = contractMap[
    approvalUtils.buildContractMapKey({
      networkId: approval.networkId,
      contractAddress: approval.contractAddress,
    })
  ] ?? {
    label: intl.formatMessage({ id: ETranslations.global_unknown }),
    icon: 'Document2Outline',
  };

  const [searchText, setSearchText] = useState('');

  const handleTokenOnSelect = useCallback(
    async ({
      approval: tokenApproval,
      isSelected,
    }: {
      approval: IApproval;
      isSelected: boolean;
    }) => {
      if (!isMountedRef.current) return;

      setSelectedTokens((prev) => ({
        ...prev,
        [approvalUtils.buildSelectedTokenKey({
          accountId: approval.accountId,
          networkId: approval.networkId,
          contractAddress: approval.contractAddress,
          tokenAddress: tokenApproval.tokenAddress,
          permit2Address: tokenApproval.permit2Address,
        })]: isSelected,
      }));
    },
    [
      approval.accountId,
      approval.contractAddress,
      approval.networkId,
      setSelectedTokens,
      isMountedRef,
    ],
  );

  const handleSelectAll = useCallback(
    (_isSelectAll: ICheckedState) => {
      if (!isMountedRef.current) return;

      const isSelectAll = _isSelectAll === true;
      const selectedAllTokens = approval.approvals.reduce(
        (acc, item) => {
          acc[
            approvalUtils.buildSelectedTokenKey({
              accountId: approval.accountId,
              networkId: approval.networkId,
              contractAddress: approval.contractAddress,
              tokenAddress: item.tokenAddress,
              permit2Address: item.permit2Address,
            })
          ] = isSelectAll;
          return acc;
        },
        {} as Record<string, boolean>,
      );
      setSelectedTokens(selectedAllTokens);
    },
    [
      approval.accountId,
      approval.approvals,
      approval.contractAddress,
      approval.networkId,
      setSelectedTokens,
      isMountedRef,
    ],
  );

  const handleOnConfirm = useCallback(async () => {
    if (isSelectMode) {
      onSelected?.({
        selectedTokens,
      });
      navigation.pop();
      return;
    }

    await navigationToBulkRevokeProcess({
      selectedTokens,
      tokenMap,
      contractMap,
      approvals: [approval],
    });
  }, [
    isSelectMode,
    navigation,
    navigationToBulkRevokeProcess,
    onSelected,
    selectedTokens,
    tokenMap,
    contractMap,
    approval,
  ]);

  const handleOnCancel = useCallback(() => {
    setIsBulkRevokeMode(false);
  }, [setIsBulkRevokeMode]);

  const handleTokenOnRevoke = useCallback(
    async ({
      approval: tokenApproval,
      tokenInfo,
    }: {
      approval: IApproval;
      tokenInfo: IToken;
    }) => {
      if (!isMountedRef.current) return;

      if (
        accountUtils.isWatchingAccount({
          accountId: approval.accountId,
        })
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.wallet_approval_revocation_not_available_for_watch_only_wallets,
          }),
        });
        return;
      }

      const hasPermit2Metadata = approvalUtils.hasPermit2ApprovalMetadata({
        approval: tokenApproval,
      });
      const permit2Expiration = tokenApproval.permit2Address
        ? approvalUtils.normalizePermit2ExpirationMs(tokenApproval.expirationMs)
        : undefined;
      if (
        hasPermit2Metadata &&
        (!tokenApproval.permit2Address || !permit2Expiration)
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.wallet_approval_permit2_data_invalid__msg,
          }),
        });
        return;
      }

      setIsBuildingRevokeTxs(true);
      setSelectedTokens({
        [approvalUtils.buildSelectedTokenKey({
          accountId: approval.accountId,
          networkId: approval.networkId,
          contractAddress: approval.contractAddress,
          tokenAddress: tokenInfo.address,
          permit2Address: tokenApproval.permit2Address,
        })]: true,
      });

      try {
        const revokeInfo: IApproveInfo = {
          owner: approval.owner,
          spender: tokenApproval.spenderAddress,
          amount: '0',
          tokenInfo,
          permit2Info:
            tokenApproval.permit2Address && permit2Expiration
              ? {
                  permit2Address: tokenApproval.permit2Address,
                  expirationSeconds: permit2Expiration.expirationSeconds,
                }
              : undefined,
        };

        const unsignedTx =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
            networkId: approval.networkId,
            accountId: approval.accountId,
            approveInfo: revokeInfo,
          });

        if (!isMountedRef.current) return;

        const transferPayload = await getRevokeConfirmTransferPayload({
          unsignedTxs: [unsignedTx],
        });

        if (!isMountedRef.current) return;

        const confirmParams = {
          accountId: approval.accountId,
          networkId: approval.networkId,
          unsignedTxs: [unsignedTx],
          ...(transferPayload ? { transferPayload } : {}),
        };
        // On a phone the confirmation floats over these details in its own sheet, as revoking from the list does.
        if (isConfirmSheetEnabled) {
          navigation.pushConfirmSheet(EModalRoutes.SignatureConfirmModal, {
            screen: EModalSignatureConfirmRoutes.TxConfirm,
            // Once revoked, these details leave with the sheet, as they do when the request is confirmed in their own
            // modal: the approval they show is no longer there.
            params: { ...confirmParams, isOverSendForm: true },
          });
        } else {
          navigation.push(
            EModalApprovalManagementRoutes.TxConfirm,
            confirmParams,
          );
        }

        await timerUtils.wait(1000);

        if (isMountedRef.current) {
          setIsBuildingRevokeTxs(false);
        }
      } catch (error) {
        if (isMountedRef.current) {
          setIsBuildingRevokeTxs(false);
        }
        throw error;
      }
    },

    [
      approval.accountId,
      approval.contractAddress,
      approval.networkId,
      approval.owner,
      intl,
      isConfirmSheetEnabled,
      navigation,
      setIsBuildingRevokeTxs,
      setSelectedTokens,
      isMountedRef,
    ],
  );

  const renderApprovalOverview = useCallback(() => {
    if (isSelectMode) {
      return null;
    }

    return (
      <Stack>
        {approval.isRiskContract && approval.riskReason ? (
          <Notice type="critical" title={approval.riskReason} mx="$5" mt="$2" />
        ) : null}
        <XStack alignItems="center" gap="$6" padding="$5">
          <XStack flex={1} gap="$3" alignItems="center">
            <Token
              isNFT
              size="xl"
              showNetworkIcon
              networkId={approval.networkId}
              tokenImageUri={contract.logoURI}
              fallbackIcon={contract.icon}
            />
            <YStack flex={1}>
              <SizableText size="$heading2xl" numberOfLines={1}>
                {contract.label ??
                  intl.formatMessage({ id: ETranslations.global_unknown })}
              </SizableText>
              <SizableText size="$bodyLgMedium" color="$textSubdued">
                {intl.formatMessage(
                  {
                    id: ETranslations.wallet_approval_number,
                  },
                  {
                    number: approval.approvals.length,
                  },
                )}
              </SizableText>
            </YStack>
          </XStack>
          {approval.isRiskContract ? (
            <XStack>
              <Badge badgeSize="lg" badgeType="critical">
                <Badge.Text>
                  {intl.formatMessage({
                    id: ETranslations.global_risk,
                  })}
                </Badge.Text>
              </Badge>
            </XStack>
          ) : null}
        </XStack>
        <Divider />
        <XStack
          px="$5"
          py="$3.5"
          gap="$6"
          alignItems="center"
          hoverStyle={{
            bg: '$bgHover',
          }}
          pressStyle={{
            bg: '$bgActive',
          }}
          onPress={() => {
            copyText(approval.contractAddress);
          }}
        >
          <YStack flex={1} gap="$1">
            <SizableText size="$bodyMdMedium" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.global_contract_address,
              })}
            </SizableText>
            <SizableText size="$bodyLgMedium" flexWrap="wrap">
              {approval.contractAddress}
            </SizableText>
          </YStack>
          <XStack gap="$5" alignItems="center">
            <IconButton
              testID={ApprovalManagementTestIDs.copyContractAddressBtn}
              title={intl.formatMessage({ id: ETranslations.global_copy })}
              variant="tertiary"
              icon="Copy3Outline"
              iconColor="$iconSubdued"
              size="small"
              onPress={() => {
                copyText(approval.contractAddress);
              }}
            />
            <IconButton
              testID={ApprovalManagementTestIDs.viewInExplorerBtn}
              title={intl.formatMessage({
                id: ETranslations.global_view_in_blockchain_explorer,
              })}
              variant="tertiary"
              icon="OpenOutline"
              iconColor="$iconSubdued"
              size="small"
              onPress={() =>
                openExplorerAddressUrl({
                  networkId: approval.networkId,
                  address: approval.contractAddress,
                  openInExternal: true,
                })
              }
            />
          </XStack>
        </XStack>
        <Divider />
      </Stack>
    );
  }, [
    approval.approvals.length,
    approval.contractAddress,
    approval.isRiskContract,
    approval.networkId,
    approval.riskReason,
    contract.icon,
    contract.label,
    contract.logoURI,
    copyText,
    intl,
    isSelectMode,
  ]);

  const filteredApprovals = useMemo(() => {
    if (!searchText) {
      return approval.approvals;
    }

    return approval.approvals.filter((item) => {
      const searchTextLower = searchText.toLowerCase();
      if (item.tokenAddress.toLowerCase() === searchTextLower) {
        return true;
      }

      const tokenInfo =
        tokenMap[
          approvalUtils.buildTokenMapKey({
            networkId: approval.networkId,
            tokenAddress: item.tokenAddress,
          })
        ].info;

      return (
        tokenInfo.name?.toLowerCase().includes(searchTextLower) ||
        tokenInfo.symbol?.toLowerCase().includes(searchTextLower)
      );
    });
  }, [approval.approvals, approval.networkId, searchText, tokenMap]);

  const renderApprovedTokens = useCallback(() => {
    return (
      <ListView
        ListHeaderComponent={
          isSelectMode ? null : (
            <XStack
              justifyContent="space-between"
              alignItems="center"
              gap="$3"
              mt="$3"
              px="$5"
              py="$2"
            >
              <SizableText
                size="$bodyMdMedium"
                color="$textSubdued"
                numberOfLines={1}
                flex={1}
                minWidth={0}
              >
                {intl.formatMessage({
                  id: ETranslations.tokens__title,
                })}
              </SizableText>
              <Button
                testID={ApprovalManagementTestIDs.bulkRevokeToggleBtn}
                variant="tertiary"
                size="small"
                flexShrink={0}
                onPress={() => {
                  if (
                    accountUtils.isWatchingAccount({
                      accountId: approval.accountId,
                    })
                  ) {
                    Toast.error({
                      title: intl.formatMessage({
                        id: ETranslations.wallet_approval_revocation_not_available_for_watch_only_wallets,
                      }),
                    });
                    return;
                  }
                  setIsBulkRevokeMode((v) => !v);
                }}
              >
                {isBulkRevokeMode
                  ? intl.formatMessage({ id: ETranslations.global_done })
                  : intl.formatMessage({ id: ETranslations.global_edit })}
              </Button>
            </XStack>
          )
        }
        data={filteredApprovals}
        keyExtractor={(item) =>
          approvalUtils.buildSelectedTokenKey({
            accountId: approval.accountId,
            networkId: approval.networkId,
            contractAddress: approval.contractAddress,
            tokenAddress: item.tokenAddress,
            permit2Address: item.permit2Address,
          })
        }
        renderItem={({ item }) => (
          <ApprovedTokenItem
            networkId={approval.networkId}
            accountId={approval.accountId}
            contractAddress={approval.contractAddress}
            approval={item}
            isSelectMode={!!(isSelectMode || isBulkRevokeMode)}
            onSelect={handleTokenOnSelect}
            onRevoke={handleTokenOnRevoke}
          />
        )}
      />
    );
  }, [
    filteredApprovals,
    handleTokenOnSelect,
    handleTokenOnRevoke,
    isBulkRevokeMode,
    isSelectMode,
    intl,
    approval.accountId,
    approval.contractAddress,
    approval.networkId,
  ]);

  const renderBulkRevokeActions = useCallback(() => {
    if (isBulkRevokeMode || isSelectMode) {
      return (
        <ApprovalActions
          isSelectAll={isSelectAllTokens}
          setIsSelectAll={handleSelectAll}
          onConfirm={handleOnConfirm}
          onCancel={handleOnCancel}
          onCancelText={
            isBulkRevokeMode
              ? intl.formatMessage({
                  id: ETranslations.wallet_approval_cancel,
                })
              : intl.formatMessage({
                  id: ETranslations.global_cancel,
                })
          }
          isSelectMode={isSelectMode}
          isBulkRevokeMode={isBulkRevokeMode}
          selectedCount={selectedCount}
          isBuildingRevokeTxs={isBuildingRevokeTxs}
        />
      );
    }

    return null;
  }, [
    handleOnCancel,
    handleOnConfirm,
    handleSelectAll,
    isBuildingRevokeTxs,
    isBulkRevokeMode,
    isSelectAllTokens,
    isSelectMode,
    selectedCount,
    intl,
  ]);

  const handleSearchTextChange = useDebouncedCallback((text: string) => {
    if (isMountedRef.current) {
      setSearchText(text);
    }
  }, 500);

  useEffect(() => {
    if (selectedTokensProp && isMountedRef.current) {
      setSelectedTokens(selectedTokensProp);
    }
  }, [selectedTokensProp, setSelectedTokens, isMountedRef]);

  useEffect(() => {
    if (isMountedRef.current) {
      if (tokenMapProp) {
        updateTokenMap({ data: tokenMapProp });
      }
      if (contractMapProp) {
        updateContractMap({ data: contractMapProp });
      }
    }
  }, [
    tokenMapProp,
    contractMapProp,
    updateTokenMap,
    updateContractMap,
    isMountedRef,
  ]);

  return (
    <Page scrollEnabled>
      <Page.Header
        title={
          isSelectMode
            ? intl.formatMessage({
                id: ETranslations.wallet_approval_select_tokens,
              })
            : intl.formatMessage({
                id: ETranslations.wallet_approval_approval_details,
              })
        }
        headerSearchBarOptions={
          isSelectMode
            ? {
                placeholder: intl.formatMessage({
                  id: ETranslations.global_search,
                }),
                onSearchTextChange: handleSearchTextChange,
              }
            : undefined
        }
      />
      <Page.Body>
        {renderApprovalOverview()}
        {renderApprovedTokens()}
      </Page.Body>
      {renderBulkRevokeActions()}
    </Page>
  );
}

const ApprovalDetailsWithProvider = memo(() => {
  const [isBuildingRevokeTxs, setIsBuildingRevokeTxs] = useState(false);
  const [selectedTokens, setSelectedTokens] = useState<Record<string, boolean>>(
    {},
  );

  const contextValue = useMemo(
    () => ({
      isBuildingRevokeTxs,
      setIsBuildingRevokeTxs,
      selectedTokens,
      setSelectedTokens,
    }),
    [
      isBuildingRevokeTxs,
      setIsBuildingRevokeTxs,
      selectedTokens,
      setSelectedTokens,
    ],
  );
  return (
    <ProviderJotaiContextApprovalList>
      <ApprovalManagementContext.Provider value={contextValue}>
        <ApprovalDetails />
      </ApprovalManagementContext.Provider>
    </ProviderJotaiContextApprovalList>
  );
});
ApprovalDetailsWithProvider.displayName = 'ApprovalDetailsWithProvider';

export default ApprovalDetailsWithProvider;
