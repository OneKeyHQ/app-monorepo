import { type ComponentProps, useCallback, useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';
import { isUndefined } from 'lodash';
import { useIntl } from 'react-intl';

import type { IYStackProps } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Divider,
  ESwitchSize,
  PROPORTIONAL_NUMS,
  SizableText,
  Skeleton,
  Stack,
  Switch,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDialogShowProps } from '@onekeyhq/components/src/composite/Dialog/type';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { LocalWalletFrozenLines } from '@onekeyhq/kit/src/components/LocalWalletPoolStatus/LocalWalletFrozenLines';
import { useHelpLink } from '@onekeyhq/kit/src/hooks/useHelpLink';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { formatPrivacyChainPoolKindLabel } from '@onekeyhq/kit/src/utils/privacyChainEndpointLabel';
import { useInscriptionProtectionStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  ILocalWalletAccountBalance,
  ILocalWalletAccountState,
  ILocalWalletPoolDescriptor,
} from '@onekeyhq/kit-bg/src/vaults/localWallet/types';
import type { IAccountDeriveInfoItems } from '@onekeyhq/kit-bg/src/vaults/types';
import { IMPL_ZCASH } from '@onekeyhq/shared/src/engine/engineConsts';
import {
  type IAppEventBusPayload,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  isTaprootAddress,
  isTaprootPath,
} from '@onekeyhq/shared/src/utils/btcUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  openUrlExternal,
  openUrlInDiscovery,
} from '@onekeyhq/shared/src/utils/openUrlUtils';
import { getPrivacyChainMainPools } from '@onekeyhq/shared/src/utils/privacyChainDisplayUtils';
import type { IFetchAccountDetailsResp } from '@onekeyhq/shared/types/address';

import type { IntlShape } from 'react-intl';

const detailsBlockStyles: ComponentProps<typeof Stack> = {
  borderRadius: '$2',
  backgroundColor: '$bgStrong',
  py: '$2',
  px: '$3',
};

function getZcashPoolAmounts({
  pools,
  balance,
  state,
  total,
}: {
  pools: ILocalWalletPoolDescriptor[];
  balance?: ILocalWalletAccountBalance | null;
  state?: ILocalWalletAccountState;
  total?: string;
}): { public?: string; private?: string; privacyOff?: boolean } {
  // Total can include private funds. Showing Public alone would reveal
  // the private amount by subtraction while the account state is untrusted.
  if (
    !state ||
    state.pendingOperation ||
    state.privacyDisabled ||
    state.identityMismatch
  ) {
    return {};
  }
  const readAmount = (kind: ILocalWalletPoolDescriptor['kind']) => {
    const key = pools.find((pool) => pool.kind === kind)?.key;
    return balance?.pools.find((pool) => pool.key === key)?.totalParsed;
  };
  const publicAmount = readAmount('public');
  const privateAmount = readAmount('private');
  const overviewTotal = new BigNumber(total ?? '');
  const hasTotal = overviewTotal.isFinite() && overviewTotal.gte(0);
  if (!state.enabled && !state.paused) {
    // The public-only overview is fresher than the transparent cache. A
    // private read here means the two snapshots straddle a state change.
    return {
      privacyOff: true,
      public:
        hasTotal && balance && !balance.totalParsed && !privateAmount
          ? total
          : undefined,
    };
  }

  const pub = new BigNumber(publicAmount ?? '');
  const hasPublic = pub.isFinite() && pub.gte(0);
  // The first private scan can leave the overview unavailable. The
  // transparent pool is still independently readable, but isn't the total.
  if (!hasTotal) {
    return { public: hasPublic ? publicAmount : undefined };
  }
  if (balance?.totalParsed && !overviewTotal.eq(balance.totalParsed)) {
    return {};
  }
  const priv = new BigNumber(privateAmount ?? '');
  // A partial scan can already have funds, but cannot confirm a zero.
  const hasPrivate =
    priv.isFinite() &&
    (priv.gt(0) || (priv.isZero() && !!balance?.totalParsed));
  // The combined pool total is absent during a partial scan. Check the
  // individual reads too, without inferring an unknown side by subtraction.
  if (hasPublic && hasPrivate && !pub.plus(priv).eq(overviewTotal)) {
    return {};
  }
  return {
    public: hasPublic && pub.lte(overviewTotal) ? publicAmount : undefined,
    private: hasPrivate && priv.lte(overviewTotal) ? privateAmount : undefined,
  };
}

function BalanceDetailsContent({
  accountId,
  networkId,
  deriveInfoItems,
  indexedAccountId,
  mergeDeriveAssetsEnabled,
  onClose,
}: {
  accountId: string;
  networkId: string;
  deriveInfoItems?: IAccountDeriveInfoItems[];
  indexedAccountId?: string;
  mergeDeriveAssetsEnabled?: boolean;
  onClose?: () => void;
}) {
  const intl = useIntl();
  const isZcash =
    !!networkId && networkUtils.getNetworkImpl({ networkId }) === IMPL_ZCASH;
  const [inscriptionProtectionState] = useInscriptionProtectionStateAtom();
  const { result } = usePromiseResult(async () => {
    const [vaultSettings, { networkAccounts: n }] = await Promise.all([
      backgroundApiProxy.serviceNetwork.getVaultSettings({ networkId }),
      backgroundApiProxy.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
        {
          networkId,
          indexedAccountId: indexedAccountId ?? '',
          excludeEmptyAccount: true,
        },
      ),
    ]);

    const effectiveMergeDeriveAssetsEnabled =
      mergeDeriveAssetsEnabled ?? vaultSettings?.mergeDeriveAssetsEnabled;
    const i =
      await backgroundApiProxy.serviceSetting.checkInscriptionProtectionEnabled(
        {
          networkId,
          accountId,
          mergeDeriveAssetsEnabled: effectiveMergeDeriveAssetsEnabled,
        },
      );

    const s = !!(
      vaultSettings.mergeDeriveAssetsEnabled &&
      !accountUtils.isOthersAccount({
        accountId,
      }) &&
      deriveInfoItems &&
      deriveInfoItems?.length > 1
    );

    return {
      inscriptionEnabled: i,
      effectiveMergeDeriveAssetsEnabled,
      showDeriveItems: s,
      networkAccounts: n,
      isLocalWallet: !!vaultSettings.localWallet,
      zcashPools:
        isZcash && vaultSettings.localWallet?.balanceShape === 'pooled'
          ? getPrivacyChainMainPools(vaultSettings.localWallet.pools)
          : undefined,
    };
  }, [
    networkId,
    isZcash,
    indexedAccountId,
    accountId,
    mergeDeriveAssetsEnabled,
    deriveInfoItems,
  ]);

  const {
    inscriptionEnabled,
    effectiveMergeDeriveAssetsEnabled,
    showDeriveItems,
    networkAccounts,
    isLocalWallet,
    zcashPools,
  } = result ?? {};

  // Invalidate both reads immediately, even if the dialog is blurred and
  // usePromiseResult must wait for focus before it can fetch again.
  const [balanceRevision, setBalanceRevision] = useState(0);
  const {
    result: walletResult,
    isLoading: isLoadingPools,
    run: refreshLocalWallet,
  } = usePromiseResult(
    async () => {
      if (!isLocalWallet || !accountId) return undefined;
      const params = { networkId, accountId };
      const service = backgroundApiProxy.servicePrivacyChain;
      const [balance, state] = await Promise.all([
        service.getLocalWalletAccountBalance(params),
        zcashPools
          ? service.getLocalWalletAccountState(params).catch(() => undefined)
          : undefined,
      ]);
      return { balance, state, revision: balanceRevision };
    },
    [isLocalWallet, accountId, networkId, zcashPools, balanceRevision],
    {
      watchLoading: isZcash,
      undefinedResultIfError: isZcash,
      undefinedResultIfReRun: isZcash,
    },
  );
  const localWallet =
    walletResult?.revision === balanceRevision ? walletResult : undefined;
  const localWalletFrozen = localWallet?.balance?.frozen;

  const {
    result: details,
    isLoading,
    run: refreshDetails,
  } = usePromiseResult(
    async () => {
      if (
        !accountId ||
        !networkId ||
        isUndefined(inscriptionEnabled) ||
        isUndefined(showDeriveItems) ||
        isUndefined(networkAccounts)
      )
        return;
      const n = await backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      });
      const a = await backgroundApiProxy.serviceAccount.getAccount({
        networkId,
        accountId,
      });
      const withCheckInscription =
        await backgroundApiProxy.serviceSetting.getEffectiveInscriptionProtection(
          {
            networkId,
            accountId,
            mergeDeriveAssetsEnabled: effectiveMergeDeriveAssetsEnabled,
          },
        );
      let r: Partial<IFetchAccountDetailsResp> & {
        deriveItems?: {
          deriveType: string;
          balanceParsed: string;
          totalBalanceParsed: string;
          frozenBalanceParsed: string;
        }[];
      } = {};

      try {
        if (showDeriveItems) {
          const resp = await Promise.all(
            networkAccounts.map(async (networkAccount) => {
              // Only check inscription and frozen balance for Taproot (BIP86) addresses
              const isTaproot = networkAccount.deriveType === 'BIP86';
              return backgroundApiProxy.serviceAccountProfile.fetchAccountDetails(
                {
                  networkId,
                  accountId: networkAccount.account?.id ?? '',
                  withNonce: false,
                  withFrozenBalance: isTaproot,
                  withCheckInscription: isTaproot
                    ? withCheckInscription
                    : false,
                },
              );
            }),
          );

          r.deriveItems = [];

          resp.forEach((item, index) => {
            // For non-Taproot accounts, totalBalanceParsed is not returned from API
            // In this case, use balanceParsed as totalBalanceParsed (no frozen balance)
            const itemTotalBalance =
              item.totalBalanceParsed ?? item.balanceParsed ?? '0';
            const itemFrozenBalance = item.frozenBalanceParsed ?? '0';

            r.balanceParsed = new BigNumber(r.balanceParsed ?? 0)
              .plus(item.balanceParsed ?? 0)
              .toFixed();
            r.totalBalanceParsed = new BigNumber(r.totalBalanceParsed ?? 0)
              .plus(itemTotalBalance)
              .toFixed();
            r.frozenBalanceParsed = new BigNumber(r.frozenBalanceParsed ?? 0)
              .plus(itemFrozenBalance)
              .toFixed();

            r.deriveItems?.push({
              deriveType: networkAccounts[index].deriveInfo.label ?? '',
              balanceParsed: item.balanceParsed ?? '0',
              totalBalanceParsed: itemTotalBalance,
              frozenBalanceParsed: itemFrozenBalance,
            });
          });
        } else {
          r =
            await backgroundApiProxy.serviceAccountProfile.fetchAccountDetails({
              networkId,
              accountId,
              withNonce: false,
              withFrozenBalance: true,
              withCheckInscription,
            });
        }
      } catch {
        r = {
          balanceParsed: '-',
          totalBalanceParsed: '-',
          frozenBalanceParsed: isZcash ? undefined : '-',
        } as IFetchAccountDetailsResp;
      }
      if (isZcash) {
        // An incomplete scan can return an empty string instead of an amount.
        r = {
          ...r,
          balanceParsed: r.balanceParsed || '-',
          totalBalanceParsed: r.totalBalanceParsed || '-',
          frozenBalanceParsed: r.frozenBalanceParsed || undefined,
        };
      }
      return {
        overview: r,
        account: a,
        network: n,
        revision: balanceRevision,
      };
    },
    // The policy state is an intentional invalidation signal; bg computes the final value.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      accountId,
      networkId,
      inscriptionEnabled,
      balanceRevision,
      isZcash,
      effectiveMergeDeriveAssetsEnabled,
      showDeriveItems,
      inscriptionProtectionState.localEnabled,
      inscriptionProtectionState.serverEnabled,
      networkAccounts,
    ],
    {
      watchLoading: true,
    },
  );
  const { overview, network, account } =
    details?.revision === balanceRevision ? details : {};

  useEffect(() => {
    if (!zcashPools?.length || !accountId) return;
    const onLanded = (
      payload: IAppEventBusPayload[EAppEventBusNames.LocalWalletBalanceLanded],
    ) => {
      if (payload.networkId === networkId && payload.accountId === accountId) {
        setBalanceRevision((revision) => revision + 1);
      }
    };
    const onAccountsChanged = (
      payload: IAppEventBusPayload[EAppEventBusNames.LocalWalletAccountsChanged],
    ) => {
      // A pause or resume retains the same scan data.
      if (
        payload.change !== 'syncState' &&
        payload.networkId === networkId &&
        payload.accountIds.includes(accountId)
      ) {
        setBalanceRevision((revision) => revision + 1);
      }
    };
    appEventBus.on(EAppEventBusNames.LocalWalletBalanceLanded, onLanded);
    appEventBus.on(
      EAppEventBusNames.LocalWalletAccountsChanged,
      onAccountsChanged,
    );
    return () => {
      appEventBus.off(EAppEventBusNames.LocalWalletBalanceLanded, onLanded);
      appEventBus.off(
        EAppEventBusNames.LocalWalletAccountsChanged,
        onAccountsChanged,
      );
    };
  }, [accountId, networkId, zcashPools]);

  const whatIsFrozenBalanceUrl = useHelpLink({
    path: 'articles/11461179',
  });

  const howToTransferOrdinalsAssetsUrl = useHelpLink({
    path: 'articles/11461175',
  });

  const renderFrozenBalance = useCallback(() => {
    if (
      isZcash &&
      (overview?.frozenBalanceParsed
        ? new BigNumber(overview.frozenBalanceParsed).isZero()
        : !localWalletFrozen?.length)
    ) {
      return null;
    }
    if (
      networkUtils.isBTCNetwork(networkId) &&
      !inscriptionProtectionState.serverEnabled
    ) {
      return null;
    }
    if (!deriveInfoItems && networkUtils.isBTCNetwork(networkId)) {
      if (
        !(
          isTaprootAddress(account?.address ?? '') ||
          isTaprootPath(account?.path ?? '')
        )
      ) {
        return null;
      }
    }
    // A cached hold breakdown can also predate the account overview.
    const reasonsExceedHold =
      isZcash &&
      overview?.frozenBalanceParsed &&
      localWalletFrozen
        ?.reduce((sum, part) => sum.plus(part.amountParsed), new BigNumber(0))
        .gt(overview.frozenBalanceParsed);
    return (
      <YStack {...(detailsBlockStyles as IYStackProps)}>
        <XStack justifyContent="space-between" alignItems="center">
          {isLocalWallet ? (
            // Scanned chains freeze funds for their own reasons; the ordinals
            // label and article below are about Bitcoin inscriptions only.
            <SizableText size="$bodyLg" color="$textSubdued" flex={1} pr="$3">
              {intl.formatMessage({
                id: ETranslations.privacy_balance_frozen__title,
              })}
            </SizableText>
          ) : (
            <XStack>
              <Button
                testID="home-render-frozen-balance-btn"
                variant="tertiary"
                iconAfter="QuestionmarkOutline"
                color="$textSubdued"
                onPress={() => {
                  if (platformEnv.isDesktop || platformEnv.isNative) {
                    onClose?.();
                    openUrlInDiscovery({ url: whatIsFrozenBalanceUrl });
                  } else {
                    openUrlExternal(whatIsFrozenBalanceUrl);
                  }
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.balance_detail_protected_ordinals,
                })}
              </Button>
            </XStack>
          )}
          {isLoading ? (
            <Skeleton.BodyLg />
          ) : (
            <SizableText textAlign="right" size="$bodyLgMedium" minWidth={125}>
              {`${overview?.frozenBalanceParsed ?? '-'} ${
                network?.symbol ?? ''
              }`}
            </SizableText>
          )}
        </XStack>
        {isLocalWallet && accountId && !reasonsExceedHold ? (
          <YStack mt="$3">
            <LocalWalletFrozenLines
              networkId={networkId}
              accountId={accountId}
              frozen={localWalletFrozen}
              symbol={network?.symbol}
              onVerified={() => {
                void refreshDetails();
                void refreshLocalWallet();
              }}
            />
          </YStack>
        ) : null}
        {showDeriveItems && networkAccounts ? (
          <YStack gap="$2" mt="$3">
            {networkAccounts.map((item, index) => {
              if (item.deriveType === 'BIP86') {
                return (
                  <XStack
                    justifyContent="space-between"
                    alignItems="center"
                    key={item.deriveType}
                  >
                    <SizableText size="$bodyMd" color="$textSubdued">
                      {item.deriveInfo.label ?? ''}
                    </SizableText>
                    {isLoading ? (
                      <Skeleton.BodyMd />
                    ) : (
                      <SizableText
                        textAlign="right"
                        size="$bodyMd"
                        color="$textSubdued"
                      >
                        {`${
                          overview?.deriveItems?.[index]?.frozenBalanceParsed ??
                          '-'
                        } ${network?.symbol ?? ''}`}
                      </SizableText>
                    )}
                  </XStack>
                );
              }
              return null;
            })}
          </YStack>
        ) : null}
        {inscriptionEnabled && inscriptionProtectionState.serverEnabled ? (
          <>
            <Divider my="$3" />
            <XStack justifyContent="space-between" alignItems="center">
              <Stack>
                <SizableText size="$bodyLgMedium" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.balance_detail_frozen_by_inscription,
                  })}
                </SizableText>
                <XStack
                  alignItems="center"
                  userSelect="none"
                  onPress={() => {
                    if (platformEnv.isDesktop || platformEnv.isNative) {
                      onClose?.();
                      openUrlInDiscovery({
                        url: howToTransferOrdinalsAssetsUrl,
                      });
                    } else {
                      openUrlExternal(howToTransferOrdinalsAssetsUrl);
                    }
                  }}
                  hoverStyle={{
                    opacity: 0.75,
                  }}
                >
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.open_ordinals_transfer_tutorial_url_message,
                    })}
                  </SizableText>
                </XStack>
              </Stack>
              <Switch
                testID="home-switch"
                size={ESwitchSize.small}
                value={inscriptionProtectionState.localEnabled}
                onChange={async (value) => {
                  await backgroundApiProxy.serviceSetting.setInscriptionProtection(
                    value,
                  );
                  await refreshDetails();
                }}
              />
            </XStack>
          </>
        ) : null}
      </YStack>
    );
  }, [
    account?.address,
    account?.path,
    deriveInfoItems,
    howToTransferOrdinalsAssetsUrl,
    inscriptionEnabled,
    inscriptionProtectionState.localEnabled,
    inscriptionProtectionState.serverEnabled,
    isLoading,
    network?.symbol,
    networkAccounts,
    networkId,
    onClose,
    overview?.deriveItems,
    overview?.frozenBalanceParsed,
    refreshDetails,
    showDeriveItems,
    whatIsFrozenBalanceUrl,
    intl,
    isLocalWallet,
    isZcash,
    accountId,
    localWalletFrozen,
    refreshLocalWallet,
  ]);

  const amounts = zcashPools
    ? getZcashPoolAmounts({
        pools: zcashPools,
        ...localWallet,
        total: overview?.totalBalanceParsed,
      })
    : undefined;
  const zcashRows = zcashPools?.map(({ key, kind }) => {
    const amount = amounts?.[kind];
    const label = formatPrivacyChainPoolKindLabel({ intl, kind });
    if (kind === 'private' && amounts?.privacyOff) {
      return {
        key,
        label,
        value: intl.formatMessage({
          id: ETranslations.privacy_balance_privacy_off__title,
        }),
      };
    }
    return {
      key,
      label,
      value: amount ? `${amount} ${network?.symbol ?? ''}` : '—',
    };
  });

  return (
    <>
      <Dialog.Header>
        <Dialog.Title>
          {isLoading ? (
            <Skeleton.Heading3Xl />
          ) : (
            <SizableText size="$heading3xl" fontVariant={PROPORTIONAL_NUMS}>
              {`${overview?.balanceParsed ?? '-'} ${network?.symbol ?? ''}`}
            </SizableText>
          )}
        </Dialog.Title>
        <Dialog.Description>
          {intl.formatMessage({
            id: ETranslations.balance_detail_spendable,
          })}
        </Dialog.Description>
      </Dialog.Header>
      <YStack gap="$3">
        <YStack {...(detailsBlockStyles as IYStackProps)}>
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyLgMedium" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.balance_detail_total,
              })}
            </SizableText>
            {isLoading ? (
              <Skeleton.BodyLg />
            ) : (
              <SizableText textAlign="right" size="$bodyLgMedium">
                {`${overview?.totalBalanceParsed ?? '-'} ${
                  network?.symbol ?? ''
                }`}
              </SizableText>
            )}
          </XStack>
          {zcashRows?.length ? (
            <YStack gap="$2" mt="$3">
              {zcashRows.map(({ key, label, value }) => (
                <XStack
                  key={key}
                  justifyContent="space-between"
                  alignItems="center"
                  gap="$2"
                >
                  <SizableText
                    size="$bodyMd"
                    color="$textSubdued"
                    flexShrink={1}
                  >
                    {label}
                  </SizableText>
                  {!overview || isLoading || isLoadingPools ? (
                    <Skeleton.BodyMd />
                  ) : (
                    <SizableText
                      textAlign="right"
                      size="$bodyMd"
                      color="$textSubdued"
                    >
                      {value}
                    </SizableText>
                  )}
                </XStack>
              ))}
            </YStack>
          ) : null}
          {showDeriveItems && networkAccounts ? (
            <YStack gap="$2" mt="$3">
              {networkAccounts.map((item, index) => (
                <XStack
                  justifyContent="space-between"
                  alignItems="center"
                  key={item.deriveType}
                >
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {networkAccounts[index]?.deriveInfo.label ?? ''}
                  </SizableText>
                  {isLoading ? (
                    <Skeleton.BodyMd />
                  ) : (
                    <SizableText
                      textAlign="right"
                      size="$bodyMd"
                      color="$textSubdued"
                    >
                      {`${
                        overview?.deriveItems?.[index]?.totalBalanceParsed ??
                        '-'
                      } ${network?.symbol ?? ''}`}
                    </SizableText>
                  )}
                </XStack>
              ))}
            </YStack>
          ) : null}
        </YStack>
        {renderFrozenBalance()}
      </YStack>
    </>
  );
}

export const showBalanceDetailsDialog = ({
  accountId,
  networkId,
  indexedAccountId,
  deriveInfoItems,
  mergeDeriveAssetsEnabled,
  intl,
  ...dialogProps
}: IDialogShowProps & {
  accountId: string;
  networkId: string;
  indexedAccountId?: string;
  deriveInfoItems?: IAccountDeriveInfoItems[];
  mergeDeriveAssetsEnabled?: boolean;
  intl: IntlShape;
}) => {
  const dialogInstance = Dialog.show({
    icon: 'CryptoCoinOutline',
    renderContent: (
      <BalanceDetailsContent
        accountId={accountId}
        networkId={networkId}
        deriveInfoItems={deriveInfoItems}
        indexedAccountId={indexedAccountId}
        mergeDeriveAssetsEnabled={mergeDeriveAssetsEnabled}
        onClose={() => {
          void dialogInstance?.close();
        }}
      />
    ),
    showCancelButton: false,
    onConfirmText: intl.formatMessage({
      id: ETranslations.global_ok,
    }),
    onConfirm: async ({ close }) => {
      await close();
    },
    ...dialogProps,
  });
  return dialogInstance;
};
