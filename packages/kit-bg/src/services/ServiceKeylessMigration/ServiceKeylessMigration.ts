import BigNumber from 'bignumber.js';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type {
  IFeeInfoUnit,
  IGasAccountUiState,
} from '@onekeyhq/shared/types/fee';
import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAccountOption,
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
  type IKeylessMigrationScanResult,
  type IKeylessMigrationTargetRecipient,
  type IKeylessNonDirectHoldingsSummary,
  KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
} from '@onekeyhq/shared/types/keylessMigration';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import {
  INITIAL_KEYLESS_MIGRATION_PROGRESS,
  keylessMigrationProgressAtom,
} from '../../states/jotai/atoms/keyless';
import ServiceBase from '../ServiceBase';

import {
  buildKeylessMigrationGroupKey,
  computeNativeMaxSweepAmount,
  computeRequiredEmergencyNativeGasAmount,
  createEmptyNonDirectHoldingsSummary,
  estimateNativeFeeFromUnit,
  extractDefaultFeeInfoUnit,
  flattenChainPlans,
  sortChainMigrationItems,
  sumTotalFiatValue,
  summarizeProgressCounts,
} from './keylessMigrationHelpers';

import type { IDBWallet, IDBWalletIdSingleton } from '../../dbs/local/types';
import type {
  ISignTransactionPrefetchedCredentials,
  ITransferInfo,
} from '../../vaults/types';

type IStoredMigrationItemExecution = {
  item: IKeylessMigrationAssetItem;
  encodedTx?: IEncodedTx;
  feeInfoUnit?: IFeeInfoUnit;
  gasAccountUiState?: IGasAccountUiState;
  usesTronEnergySubsidy?: boolean;
};

type IStoredMigrationPlanState = {
  plan: IKeylessMigrationPlan;
  itemExecutionMap: Map<string, IStoredMigrationItemExecution>;
  isExecuting: boolean;
  cancelRequested: boolean;
};

const TRON_NETWORK_PREFIX = 'tron--';

function isAllowedMigrationTargetWallet(params: {
  walletId: string;
  deprecated?: boolean;
}): boolean {
  const { walletId, deprecated } = params;
  if (!walletId || deprecated) return false;
  if (accountUtils.isKeylessWallet({ walletId })) return false;
  if (accountUtils.isBotWallet({ walletId })) return false;
  if (accountUtils.isOthersWallet({ walletId })) return false;
  return (
    accountUtils.isHdWallet({ walletId }) ||
    accountUtils.isHwWallet({ walletId }) ||
    accountUtils.isQrWallet({ walletId })
  );
}

@backgroundClass()
export default class ServiceKeylessMigration extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private activeScanController: AbortController | null = null;

  private plans = new Map<string, IStoredMigrationPlanState>();

  private async publishProgress(
    progress: IKeylessMigrationProgress,
  ): Promise<void> {
    await keylessMigrationProgressAtom.set(progress);
  }

  @backgroundMethod()
  async getEligibleTargetWallets(): Promise<IDBWallet[]> {
    const { wallets } = await this.backgroundApi.serviceAccount.getAllWallets();
    return (wallets ?? []).filter((w) =>
      isAllowedMigrationTargetWallet({
        walletId: w.id,
        deprecated: w.deprecated,
      }),
    );
  }

  @backgroundMethod()
  async getWalletAccountOptions(params: {
    walletId: string;
  }): Promise<IKeylessMigrationAccountOption[]> {
    const { walletId } = params;
    if (!walletId) return [];

    if (accountUtils.isImportedWallet({ walletId })) {
      const { accounts } =
        await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet({
          walletId: walletId as IDBWalletIdSingleton,
          activeNetworkId: getNetworkIdsMap().onekeyall,
        });
      return (accounts ?? []).map((acc) => ({
        id: acc.id,
        name: acc.name || 'Account',
        addressPreview: acc.address || undefined,
        existingNetworkCount: acc.address ? 1 : 0,
        isIndexedAccount: false,
      }));
    }

    const { accounts: indexedAccounts } =
      await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
        walletId,
      });

    const options: IKeylessMigrationAccountOption[] = [];
    for (const indexedAccount of indexedAccounts ?? []) {
      let existingNetworkCount: number | undefined;
      let addressPreview: string | undefined;
      try {
        // eslint-disable-next-line no-await-in-loop
        const { accountsInfo } =
          await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
            {
              accountId: indexedAccount.id,
              networkId: getNetworkIdsMap().onekeyall,
              excludeTestNetwork: true,
            },
          );
        const validEntries = (accountsInfo ?? []).filter(
          (info) =>
            Boolean(info?.accountId) &&
            Boolean(info?.networkId) &&
            Boolean(info?.dbAccount?.address || info?.apiAddress),
        );
        existingNetworkCount = validEntries.length;
        const preferred =
          validEntries.find((info) => info.networkId?.startsWith('evm--')) ??
          validEntries[0];
        addressPreview =
          preferred?.dbAccount?.address || preferred?.apiAddress || undefined;
      } catch {
        // Non-blocking: keep account selectable even if summary lookup fails.
      }
      options.push({
        id: indexedAccount.id,
        name: indexedAccount.name || `Account #${indexedAccount.index + 1}`,
        addressPreview,
        existingNetworkCount,
        isIndexedAccount: true,
      });
    }
    return options;
  }

  @backgroundMethod()
  async getMigrationProgress(): Promise<IKeylessMigrationProgress> {
    return keylessMigrationProgressAtom.get();
  }

  @backgroundMethod()
  async getMigrationPlan(params: {
    planId: string;
  }): Promise<IKeylessMigrationPlan | undefined> {
    return this.plans.get(params.planId)?.plan;
  }

  @backgroundMethod()
  async resetMigrationState(): Promise<void> {
    this.cancelScanSync();
    await this.publishProgress(INITIAL_KEYLESS_MIGRATION_PROGRESS);
  }

  private cancelScanSync(): void {
    if (this.activeScanController) {
      this.activeScanController.abort();
      this.activeScanController = null;
    }
  }

  @backgroundMethod()
  async cancelScan(): Promise<void> {
    this.cancelScanSync();
    const current = await keylessMigrationProgressAtom.get();
    if (current.phase === EKeylessMigrationPhase.Scanning) {
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Idle,
      });
    }
  }

  /**
   * On-demand full-chain scan for a local Keyless wallet.
   * NEVER invoked automatically on startup, account switch, or home render.
   * Must only be called when the user explicitly confirms scanning in the migration UI.
   */
  @backgroundMethod()
  async scanSourceWalletAssets(params: {
    sourceWalletId: string;
    sourceIndexedAccountIds?: string[];
  }): Promise<IKeylessMigrationScanResult> {
    const { sourceWalletId, sourceIndexedAccountIds } = params;
    if (!accountUtils.isKeylessWallet({ walletId: sourceWalletId })) {
      throw new OneKeyLocalError(
        'Keyless asset migration only supports local Keyless wallets as source.',
      );
    }

    this.cancelScanSync();
    const controller = new AbortController();
    this.activeScanController = controller;

    const assertNotAborted = () => {
      if (controller.signal.aborted) {
        throw new OneKeyLocalError({
          message: 'Keyless asset scan cancelled',
          autoToast: false,
        });
      }
    };

    try {
      const wallet = await this.backgroundApi.serviceAccount.getWallet({
        walletId: sourceWalletId,
      });
      const sourceWalletName = wallet?.name || 'Keyless Wallet';
      const { accounts: allIndexedAccounts } =
        await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
          walletId: sourceWalletId,
        });
      const selectedIdSet =
        sourceIndexedAccountIds && sourceIndexedAccountIds.length > 0
          ? new Set(sourceIndexedAccountIds)
          : undefined;
      const indexedAccounts = selectedIdSet
        ? allIndexedAccounts.filter((acc) => selectedIdSet.has(acc.id))
        : allIndexedAccounts;

      const accountEntries: Array<{
        indexedAccountId: string;
        accountId: string;
        accountName: string;
        networkId: string;
        networkName: string;
        networkLogoURI?: string;
        address: string;
      }> = [];

      for (const indexedAccount of indexedAccounts) {
        assertNotAborted();
        try {
          // eslint-disable-next-line no-await-in-loop
          const { accountsInfo } =
            await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
              {
                accountId: indexedAccount.id,
                networkId: getNetworkIdsMap().onekeyall,
                excludeTestNetwork: true,
              },
            );
          for (const info of accountsInfo ?? []) {
            const addr = info?.dbAccount?.address || info?.apiAddress;
            if (info?.accountId && info?.networkId && addr) {
              accountEntries.push({
                indexedAccountId: indexedAccount.id,
                accountId: info.accountId,
                accountName:
                  indexedAccount.name || info.dbAccount?.name || 'Account',
                networkId: info.networkId,
                networkName: info.networkId,
                address: addr,
              });
            }
          }
        } catch (error) {
          console.error(
            'ServiceKeylessMigration: failed to enumerate accounts for indexedAccount',
            error,
          );
        }
      }

      const scanTotalCount = accountEntries.length;
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Scanning,
        sourceWalletId,
        scanScannedCount: 0,
        scanTotalCount,
      });

      const discoveredAssets: IKeylessMigrationAssetItem[] = [];
      let scannedCount = 0;

      for (const entry of accountEntries) {
        assertNotAborted();
        // eslint-disable-next-line no-await-in-loop
        await this.publishProgress({
          ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
          phase: EKeylessMigrationPhase.Scanning,
          sourceWalletId,
          scanScannedCount: scannedCount,
          scanTotalCount,
          scanCurrentNetworkName: entry.networkName,
        });

        try {
          // eslint-disable-next-line no-await-in-loop
          const resp = await this.backgroundApi.serviceToken.fetchAccountTokens(
            {
              accountId: entry.accountId,
              networkId: entry.networkId,
              expectedAccountAddress: entry.address,
              mergeTokens: true,
              flag: 'keyless-migration-scan',
            },
          );
          assertNotAborted();
          const tokens = resp?.tokens?.data ?? [];
          const tokenMap = resp?.tokens?.map ?? {};
          for (const token of tokens) {
            const fiatInfo =
              (token.uniqueKey ? tokenMap[token.uniqueKey] : undefined) ??
              tokenMap[token.address || ''];
            const balanceParsed = fiatInfo?.balanceParsed || '0';
            const balanceRaw = fiatInfo?.balance || balanceParsed;
            const fiatValue = fiatInfo?.fiatValue || '0';
            const balanceBN = new BigNumber(balanceParsed);
            const isRisky = (token.riskLevel ?? 0) > 2;
            const isValidPositive =
              balanceBN.isFinite() && balanceBN.gt(0) && !isRisky;
            if (isValidPositive) {
              const isNative = Boolean(token.isNative || !token.address);
              const itemId = `${entry.networkId}::${entry.accountId}::${
                token.address || 'native'
              }`;
              discoveredAssets.push({
                id: itemId,
                networkId: entry.networkId,
                networkName: entry.networkName,
                networkLogoURI: entry.networkLogoURI,
                sourceWalletId,
                sourceIndexedAccountId: entry.indexedAccountId,
                sourceAccountId: entry.accountId,
                sourceAccountName: entry.accountName,
                sourceAddress: entry.address,
                tokenAddress: token.address || '',
                symbol: token.symbol || '',
                name: token.name || token.symbol || '',
                logoURI: token.logoURI,
                decimals: token.decimals ?? 18,
                balance: balanceRaw,
                balanceParsed,
                fiatValue,
                isNative,
                isNativeMaxSweep: isNative,
                status: EKeylessMigrationItemStatus.Ready,
                payer: 'user',
              });
            }
          }
        } catch (error) {
          if (controller.signal.aborted) {
            throw error;
          }
          console.error(
            `ServiceKeylessMigration: token scan failed on ${entry.networkId}`,
            error,
          );
        }

        scannedCount += 1;
      }

      assertNotAborted();
      const nonDirectHoldings = await this.scanNonDirectHoldings({
        accountEntries,
      });

      const totalFiatValue = sumTotalFiatValue(discoveredAssets);
      await this.publishProgress({
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Ready,
        sourceWalletId,
        scanScannedCount: scanTotalCount,
        scanTotalCount,
        items: discoveredAssets,
        ...summarizeProgressCounts(discoveredAssets),
      });

      return {
        sourceWalletId,
        sourceWalletName,
        assets: discoveredAssets,
        nonDirectHoldings,
        totalFiatValue,
        scannedAt: Date.now(),
      };
    } finally {
      if (this.activeScanController === controller) {
        this.activeScanController = null;
      }
    }
  }

  private async scanNonDirectHoldings(params: {
    accountEntries: Array<{
      accountId: string;
      networkId: string;
      address: string;
    }>;
  }): Promise<IKeylessNonDirectHoldingsSummary> {
    const summary = createEmptyNonDirectHoldingsSummary();
    const { accountEntries } = params;
    if (!accountEntries.length) {
      return summary;
    }

    const firstAccount = accountEntries[0];

    try {
      const res =
        await this.backgroundApi.serviceDeFi.getAccountTotalDeFiNetWorth({
          accountId: firstAccount.accountId,
          networkId: firstAccount.networkId,
          targetCurrency: 'usd',
        });
      if (res?.netWorth) {
        summary.defiFiatValue = new BigNumber(res.netWorth || '0').toFixed(2);
      }
    } catch {
      // Non-blocking best-effort check.
    }

    try {
      const evmEntry = accountEntries.find((e) =>
        e.networkId.startsWith('evm--'),
      );
      const hlService = this.backgroundApi.serviceHyperliquid as unknown as
        | {
            fetchAccountEquity?: (p: {
              address: string;
            }) => Promise<{ accountValue?: string } | string>;
          }
        | undefined;
      if (evmEntry && hlService?.fetchAccountEquity) {
        const res = await hlService.fetchAccountEquity({
          address: evmEntry.address,
        });
        const val = typeof res === 'string' ? res : res?.accountValue;
        summary.perpsEquityUsd = new BigNumber(val || '0').toFixed(2);
      }
    } catch {
      // Non-blocking best-effort check.
    }

    try {
      const sampleEntries = accountEntries.slice(0, 6);
      const results = await Promise.allSettled(
        sampleEntries.map((entry) =>
          this.backgroundApi.serviceNFT.fetchAccountNFTs({
            accountId: entry.accountId,
            networkId: entry.networkId,
          }),
        ),
      );
      for (const r of results) {
        if (r.status === 'fulfilled' && Array.isArray(r.value?.data)) {
          summary.nftCount += r.value.data.length;
        }
      }
    } catch {
      // Non-blocking best-effort check.
    }

    summary.hasAny =
      new BigNumber(summary.defiFiatValue).gt(0) ||
      summary.defiPositionCount > 0 ||
      new BigNumber(summary.perpsEquityUsd).gt(0) ||
      summary.nftCount > 0;

    return summary;
  }

  /**
   * Validates the destination wallet and resolves (or derives) a receiving
   * address for each chain present in `sourceAssets`.
   */
  @backgroundMethod()
  async resolveTargetRecipients(params: {
    sourceAssets: IKeylessMigrationAssetItem[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
  }): Promise<Record<string, IKeylessMigrationTargetRecipient>> {
    const { sourceAssets, targetWalletId, targetIndexedAccountId } = params;

    if (!isAllowedMigrationTargetWallet({ walletId: targetWalletId })) {
      throw new OneKeyLocalError(
        'Invalid target wallet: Keyless, Watching, External, and Bot wallets cannot be used as migration targets.',
      );
    }

    const targetWallet = await this.backgroundApi.serviceAccount.getWallet({
      walletId: targetWalletId,
    });
    if (!targetWallet) {
      throw new OneKeyLocalError(`Target wallet not found: ${targetWalletId}`);
    }

    const uniqueNetworkIds = Array.from(
      new Set(sourceAssets.map((item) => item.networkId)),
    );
    const recipients: Record<string, IKeylessMigrationTargetRecipient> = {};

    const isImported = accountUtils.isImportedWallet({
      walletId: targetWalletId,
    });

    let resolvedIndexedAccountId = targetIndexedAccountId;
    if (!isImported && !resolvedIndexedAccountId) {
      const { accounts: indexedAccounts } =
        await this.backgroundApi.serviceAccount.getIndexedAccountsOfWallet({
          walletId: targetWalletId,
        });
      resolvedIndexedAccountId = indexedAccounts[0]?.id;
    }

    for (const networkId of uniqueNetworkIds) {
      let resolved: IKeylessMigrationTargetRecipient | undefined;
      try {
        if (!isImported && resolvedIndexedAccountId) {
          // eslint-disable-next-line no-await-in-loop
          const networkAccount =
            await this.backgroundApi.serviceAccount.getNetworkAccount({
              accountId: undefined,
              indexedAccountId: resolvedIndexedAccountId,
              deriveType: 'default',
              networkId,
            });
          if (networkAccount?.address) {
            resolved = {
              networkId,
              accountId: networkAccount.id,
              address: networkAccount.address,
              unsupported: false,
            };
          }
        } else if (isImported) {
          // eslint-disable-next-line no-await-in-loop
          const { accounts } =
            await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet(
              {
                walletId: targetWalletId as IDBWalletIdSingleton,
                activeNetworkId: networkId,
              },
            );
          const matched = accounts?.[0];
          if (matched?.address) {
            resolved = {
              networkId,
              accountId: matched.id,
              address: matched.address,
              unsupported: false,
            };
          }
        }
      } catch {
        // Fall through to mark unsupported_target for this chain.
      }
      recipients[networkId] = resolved ?? {
        networkId,
        unsupported: true,
      };
    }

    return recipients;
  }

  /**
   * Builds a deterministic anti-deadlock migration plan:
   * - Groups by (networkId, sourceAccountId)
   * - Places all 100%-sweep non-native tokens first, native Max sweep strictly last (payer='user')
   * - Enforces user-pays-first; only requests `scenario: 'keylessMigration'` subsidy when native gas < fee
   * - Computes minimal `requiredEmergencyNativeGasAmount` ONLY when non-native tokens are blocked with no subsidy
   */
  @backgroundMethod()
  async buildMigrationPlan(params: {
    sourceWalletId: string;
    sourceWalletName?: string;
    sourceAssets: IKeylessMigrationAssetItem[];
    targetWalletId: string;
    targetIndexedAccountId?: string;
    nonDirectHoldings?: IKeylessNonDirectHoldingsSummary;
  }): Promise<IKeylessMigrationPlan> {
    const {
      sourceWalletId,
      sourceAssets,
      targetWalletId,
      targetIndexedAccountId,
      nonDirectHoldings = createEmptyNonDirectHoldingsSummary(),
    } = params;

    if (!accountUtils.isKeylessWallet({ walletId: sourceWalletId })) {
      throw new OneKeyLocalError('Source wallet must be a Keyless wallet.');
    }

    const recipients = await this.resolveTargetRecipients({
      sourceAssets,
      targetWalletId,
      targetIndexedAccountId,
    });

    const targetWallet = await this.backgroundApi.serviceAccount.getWallet({
      walletId: targetWalletId,
    });
    const sourceWallet = await this.backgroundApi.serviceAccount.getWallet({
      walletId: sourceWalletId,
    });

    const grouped = new Map<string, IKeylessMigrationAssetItem[]>();
    for (const asset of sourceAssets) {
      const key = buildKeylessMigrationGroupKey({
        networkId: asset.networkId,
        sourceAccountId: asset.sourceAccountId,
      });
      const existing = grouped.get(key) ?? [];
      existing.push({ ...asset });
      grouped.set(key, existing);
    }

    const isPrimeLoggedIn = await this.backgroundApi.servicePrime
      .isLoggedIn()
      .catch(() => false);

    let requiresOneKeyIdLoginForSubsidy = false;
    const itemExecutionMap = new Map<string, IStoredMigrationItemExecution>();
    const chainPlans: IKeylessMigrationChainPlan[] = [];

    for (const [groupKey, rawItems] of grouped.entries()) {
      const sortedItems = sortChainMigrationItems(rawItems);
      const first = sortedItems[0];
      const recipient = recipients[first.networkId];
      const nativeItem = sortedItems.find((i) => i.isNative);
      const nonNativeItems = sortedItems.filter((i) => !i.isNative);
      const nativeBalance = nativeItem?.balanceParsed ?? '0';
      const nativeSymbol = nativeItem?.symbol || '';
      const nativeDecimals = nativeItem?.decimals ?? 8;

      if (!recipient || recipient.unsupported || !recipient.address) {
        const unsupportedItems = sortedItems.map((item) => ({
          ...item,
          targetWalletId,
          status: EKeylessMigrationItemStatus.UnsupportedTarget,
          payer: 'user' as const,
        }));
        for (const item of unsupportedItems) {
          itemExecutionMap.set(item.id, { item });
        }
        chainPlans.push({
          groupKey,
          networkId: first.networkId,
          networkName: first.networkName,
          networkLogoURI: first.networkLogoURI,
          sourceAccountId: first.sourceAccountId,
          sourceAccountName: first.sourceAccountName,
          sourceAddress: first.sourceAddress,
          nativeSymbol,
          nativeBalance,
          estimatedTotalGasNative: '0',
          usesSubsidy: false,
          insufficientGas: false,
          unsupportedTarget: true,
          items: unsupportedItems,
        });
      } else {
        const builtExecutions: Array<{
          item: IKeylessMigrationAssetItem;
          encodedTx?: IEncodedTx;
          feeInfoUnit?: IFeeInfoUnit;
          feeNative: string;
          feeSymbol: string;
        }> = [];

        let totalNonNativeGasBN = new BigNumber(0);

        for (const item of sortedItems) {
          const itemWithTarget: IKeylessMigrationAssetItem = {
            ...item,
            targetWalletId,
            targetAccountId: recipient.accountId,
            targetAddress: recipient.address,
            status: EKeylessMigrationItemStatus.Ready,
            payer: 'user',
          };

          const transferInfo: ITransferInfo = {
            from: item.sourceAddress,
            to: recipient.address,
            amount: item.balanceParsed,
            tokenInfo: item.isNative
              ? undefined
              : {
                  address: item.tokenAddress,
                  symbol: item.symbol,
                  name: item.name,
                  decimals: item.decimals,
                  logoURI: item.logoURI,
                  isNative: false,
                },
          };

          let encodedTx: IEncodedTx | undefined;
          let feeInfoUnit: IFeeInfoUnit | undefined;
          let feeNative = '0';
          let feeSymbol = nativeSymbol;

          try {
            // eslint-disable-next-line no-await-in-loop
            const unsignedTx =
              await this.backgroundApi.serviceSend.buildUnsignedTx({
                networkId: item.networkId,
                accountId: item.sourceAccountId,
                transfersInfo: [transferInfo],
              });
            encodedTx = unsignedTx.encodedTx;

            // eslint-disable-next-line no-await-in-loop
            const baseFeeResp = await this.backgroundApi.serviceGas.estimateFee(
              {
                networkId: item.networkId,
                accountId: item.sourceAccountId,
                accountAddress: item.sourceAddress,
                encodedTx,
                transfersInfo: [transferInfo],
                gasAccountEnabled: false,
              },
            );
            feeInfoUnit = extractDefaultFeeInfoUnit(baseFeeResp);
            feeNative = estimateNativeFeeFromUnit(feeInfoUnit);
            feeSymbol = baseFeeResp?.common?.nativeSymbol || nativeSymbol;
          } catch (error) {
            console.error(
              `ServiceKeylessMigration: fee estimate failed for ${item.symbol} on ${item.networkId}`,
              error,
            );
          }

          itemWithTarget.estimatedFeeNative = feeNative;
          itemWithTarget.estimatedFeeSymbol = feeSymbol;
          if (!item.isNative) {
            totalNonNativeGasBN = totalNonNativeGasBN.plus(
              new BigNumber(feeNative || '0'),
            );
          }

          builtExecutions.push({
            item: itemWithTarget,
            encodedTx,
            feeInfoUnit,
            feeNative,
            feeSymbol,
          });
        }

        const nativeBalanceBN = new BigNumber(nativeBalance || '0');
        const hasNonNative = nonNativeItems.length > 0;
        const selfPaySufficient =
          !hasNonNative || nativeBalanceBN.gte(totalNonNativeGasBN);

        let chainUsesSubsidy = false;
        let chainInsufficientGas = false;
        let chainRequiredEmergencyGas: string | undefined;

        if (!selfPaySufficient) {
          if (!isPrimeLoggedIn) {
            requiresOneKeyIdLoginForSubsidy = true;
            chainInsufficientGas = true;
            chainRequiredEmergencyGas = computeRequiredEmergencyNativeGasAmount(
              {
                estimatedTotalGasNative: totalNonNativeGasBN.toFixed(),
                currentNativeBalance: nativeBalance,
                decimals: nativeDecimals,
              },
            );
            for (const exec of builtExecutions) {
              if (!exec.item.isNative) {
                exec.item.status = EKeylessMigrationItemStatus.InsufficientGas;
                exec.item.requiredEmergencyNativeGasAmount =
                  chainRequiredEmergencyGas;
              }
            }
          } else {
            let allNonNativeSponsored = true;
            for (const exec of builtExecutions) {
              if (exec.item.isNative) {
                exec.item.payer = 'user';
              } else {
                let sponsored = false;
                try {
                  // eslint-disable-next-line no-await-in-loop
                  const subsidyResp =
                    await this.backgroundApi.serviceGas.estimateFee({
                      networkId: exec.item.networkId,
                      accountId: exec.item.sourceAccountId,
                      accountAddress: exec.item.sourceAddress,
                      encodedTx: exec.encodedTx,
                      gasAccountEnabled: true,
                      scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
                    });

                  const isGasAccountApproved =
                    subsidyResp?.payer === 'gasAccount' &&
                    Boolean(subsidyResp?.gasAccountQuote?.quoteId);

                  const isTronEnergySubsidy =
                    exec.item.networkId.startsWith(TRON_NETWORK_PREFIX) &&
                    Boolean(
                      (
                        subsidyResp as
                          | { tronResourceRental?: unknown }
                          | undefined
                      )?.tronResourceRental,
                    );

                  if (isGasAccountApproved) {
                    sponsored = true;
                    chainUsesSubsidy = true;
                    exec.item.payer = 'gasAccount';
                    exec.item.gasAccountQuote = subsidyResp.gasAccountQuote;
                    exec.item.status = EKeylessMigrationItemStatus.Ready;
                    exec.feeInfoUnit =
                      extractDefaultFeeInfoUnit(subsidyResp) ??
                      exec.feeInfoUnit;
                    itemExecutionMap.set(exec.item.id, {
                      item: exec.item,
                      encodedTx: exec.encodedTx,
                      feeInfoUnit: exec.feeInfoUnit,
                      gasAccountUiState: {
                        payer: 'gasAccount',
                        gasAccountEligible: true,
                        gasAccountQuote: subsidyResp.gasAccountQuote,
                      },
                    });
                  } else if (isTronEnergySubsidy) {
                    sponsored = true;
                    chainUsesSubsidy = true;
                    exec.item.usesTronEnergySubsidy = true;
                    exec.item.status = EKeylessMigrationItemStatus.Ready;
                    itemExecutionMap.set(exec.item.id, {
                      item: exec.item,
                      encodedTx: exec.encodedTx,
                      feeInfoUnit: exec.feeInfoUnit,
                      usesTronEnergySubsidy: true,
                    });
                  }
                } catch (error) {
                  console.error(
                    `ServiceKeylessMigration: subsidy probe failed for ${exec.item.symbol}`,
                    error,
                  );
                }

                if (!sponsored) {
                  allNonNativeSponsored = false;
                }
              }
            }

            if (!allNonNativeSponsored) {
              chainInsufficientGas = true;
              chainRequiredEmergencyGas =
                computeRequiredEmergencyNativeGasAmount({
                  estimatedTotalGasNative: totalNonNativeGasBN.toFixed(),
                  currentNativeBalance: nativeBalance,
                  decimals: nativeDecimals,
                });
              for (const exec of builtExecutions) {
                if (
                  !exec.item.isNative &&
                  exec.item.payer !== 'gasAccount' &&
                  !exec.item.usesTronEnergySubsidy
                ) {
                  exec.item.status =
                    EKeylessMigrationItemStatus.InsufficientGas;
                  exec.item.requiredEmergencyNativeGasAmount =
                    chainRequiredEmergencyGas;
                }
              }
            }
          }
        }

        for (const exec of builtExecutions) {
          if (!itemExecutionMap.has(exec.item.id)) {
            itemExecutionMap.set(exec.item.id, {
              item: exec.item,
              encodedTx: exec.encodedTx,
              feeInfoUnit: exec.feeInfoUnit,
            });
          }
        }

        const finalItems = builtExecutions.map((e) => e.item);
        chainPlans.push({
          groupKey,
          networkId: first.networkId,
          networkName: first.networkName,
          networkLogoURI: first.networkLogoURI,
          sourceAccountId: first.sourceAccountId,
          sourceAccountName: first.sourceAccountName,
          sourceAddress: first.sourceAddress,
          targetAccountId: recipient.accountId,
          targetAddress: recipient.address,
          nativeSymbol: nativeSymbol || finalItems[0]?.estimatedFeeSymbol || '',
          nativeBalance,
          estimatedTotalGasNative: totalNonNativeGasBN.toFixed(),
          usesSubsidy: chainUsesSubsidy,
          insufficientGas: chainInsufficientGas,
          requiredEmergencyNativeGasAmount: chainRequiredEmergencyGas,
          unsupportedTarget: false,
          items: finalItems,
        });
      }
    }

    const allItems = flattenChainPlans(chainPlans);
    const planId = generateUUID();
    const plan: IKeylessMigrationPlan = {
      planId,
      sourceWalletId,
      sourceWalletName:
        params.sourceWalletName || sourceWallet?.name || 'Keyless Wallet',
      targetWalletId,
      targetWalletName: targetWallet?.name || 'Target Wallet',
      targetIndexedAccountId,
      chains: chainPlans,
      items: allItems,
      nonDirectHoldings,
      requiresOneKeyIdLoginForSubsidy,
      hasNativeGasItems: allItems.some(
        (i) =>
          i.isNativeMaxSweep &&
          i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
      ),
      hasNonNativeTokenItems: allItems.some(
        (i) =>
          !i.isNative &&
          i.status !== EKeylessMigrationItemStatus.UnsupportedTarget,
      ),
      totalItemCount: allItems.length,
      readyItemCount: allItems.filter(
        (i) => i.status === EKeylessMigrationItemStatus.Ready,
      ).length,
      insufficientGasChainCount: chainPlans.filter((c) => c.insufficientGas)
        .length,
      unsupportedChainCount: chainPlans.filter((c) => c.unsupportedTarget)
        .length,
      totalFiatValue: sumTotalFiatValue(allItems),
      createdAt: Date.now(),
    };

    this.plans.set(planId, {
      plan,
      itemExecutionMap,
      isExecuting: false,
      cancelRequested: false,
    });

    await this.publishProgress({
      ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
      phase: EKeylessMigrationPhase.Ready,
      planId,
      sourceWalletId,
      targetWalletId,
      items: allItems,
      ...summarizeProgressCounts(allItems),
    });

    return plan;
  }

  /**
   * Executes a prepared migration plan with:
   * - Single password prompt (`prefetchedCredentials` held strictly in memory & scrubbed in `finally`)
   * - Explicit `includeNativeGasSweep` gate controlled by the UI secondary confirmation dialog
   * - Parallel across chains, strictly sequential within each chain
   * - Auto-skip native Max sweep if any preceding non-native token fails on that chain
   * - Live native balance re-fetch before computing the final Max sweep amount
   */
  @backgroundMethod()
  async executeMigrationPlan(params: {
    planId: string;
    selectedItemIds?: string[];
    includeNativeGasSweep: boolean;
  }): Promise<IKeylessMigrationProgress> {
    const { planId, selectedItemIds, includeNativeGasSweep } = params;
    const state = this.plans.get(planId);
    if (!state) {
      throw new OneKeyLocalError(`Migration plan not found: ${planId}`);
    }
    if (state.isExecuting) {
      throw new OneKeyLocalError('Migration plan is already executing');
    }

    state.isExecuting = true;
    state.cancelRequested = false;

    const selectedSet = selectedItemIds ? new Set(selectedItemIds) : undefined;
    const allItems = flattenChainPlans(state.plan.chains);

    for (const item of allItems) {
      if (selectedSet && !selectedSet.has(item.id)) {
        item.status = EKeylessMigrationItemStatus.Skipped;
      } else if (
        item.isNativeMaxSweep &&
        !includeNativeGasSweep &&
        item.status === EKeylessMigrationItemStatus.Ready
      ) {
        item.status = EKeylessMigrationItemStatus.Skipped;
        item.errorMessage = 'Native gas retained by user choice';
      }
    }

    const firstExecutable = allItems.find(
      (i) => i.status === EKeylessMigrationItemStatus.Ready,
    );

    if (!firstExecutable) {
      state.isExecuting = false;
      const doneProgress: IKeylessMigrationProgress = {
        ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
        phase: EKeylessMigrationPhase.Completed,
        planId,
        sourceWalletId: state.plan.sourceWalletId,
        targetWalletId: state.plan.targetWalletId,
        includeNativeGasSweep,
        items: allItems.map((i) => ({ ...i })),
        ...summarizeProgressCounts(allItems),
      };
      await this.publishProgress(doneProgress);
      return doneProgress;
    }

    let prefetchedCredentials:
      | ISignTransactionPrefetchedCredentials
      | undefined;

    try {
      const { password, deviceParams } =
        await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
          accountId: firstExecutable.sourceAccountId,
          reason: EReasonForNeedPassword.CreateTransaction,
        });
      prefetchedCredentials = { password, deviceParams };

      const syncProgress = async (
        phase: EKeylessMigrationPhase,
        currentItemId?: string,
      ) => {
        const snapshotItems = flattenChainPlans(state.plan.chains).map((i) => ({
          ...i,
        }));
        const progress: IKeylessMigrationProgress = {
          ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
          phase,
          planId,
          sourceWalletId: state.plan.sourceWalletId,
          targetWalletId: state.plan.targetWalletId,
          includeNativeGasSweep,
          currentItemId,
          items: snapshotItems,
          ...summarizeProgressCounts(snapshotItems),
        };
        await this.publishProgress(progress);
        return progress;
      };

      await syncProgress(EKeylessMigrationPhase.Executing);

      await Promise.all(
        state.plan.chains.map(async (chain) => {
          if (chain.unsupportedTarget) {
            return;
          }
          let anyPriorNonNativeFailed = false;
          let prevNonce: number | undefined;

          for (const item of chain.items) {
            if (state.cancelRequested) {
              if (item.status === EKeylessMigrationItemStatus.Ready) {
                item.status = EKeylessMigrationItemStatus.Skipped;
                item.errorMessage = 'Cancelled by user';
              }
            } else if (item.status !== EKeylessMigrationItemStatus.Ready) {
              if (
                !item.isNative &&
                (item.status === EKeylessMigrationItemStatus.Failed ||
                  item.status === EKeylessMigrationItemStatus.InsufficientGas)
              ) {
                anyPriorNonNativeFailed = true;
              }
            } else if (item.isNativeMaxSweep && anyPriorNonNativeFailed) {
              item.status = EKeylessMigrationItemStatus.Skipped;
              item.errorMessage =
                'Skipped native gas sweep because a preceding token transfer failed';
              // eslint-disable-next-line no-await-in-loop
              await syncProgress(EKeylessMigrationPhase.Executing, item.id);
            } else {
              const execRecord = state.itemExecutionMap.get(item.id);
              item.status = EKeylessMigrationItemStatus.Building;
              item.errorMessage = undefined;
              // eslint-disable-next-line no-await-in-loop
              await syncProgress(EKeylessMigrationPhase.Executing, item.id);

              try {
                let transferAmount = item.balanceParsed;
                let feeInfoUnit = execRecord?.feeInfoUnit;
                let shouldSkipSweep = false;

                if (item.isNativeMaxSweep) {
                  // eslint-disable-next-line no-await-in-loop
                  const latestNativeBalance =
                    await this.fetchLatestNativeBalance({
                      networkId: item.networkId,
                      accountId: item.sourceAccountId,
                      accountAddress: item.sourceAddress,
                      fallbackBalance: item.balanceParsed,
                    });

                  const maxProbeTransfer: ITransferInfo = {
                    from: item.sourceAddress,
                    to: item.targetAddress!,
                    amount: latestNativeBalance,
                  };
                  // eslint-disable-next-line no-await-in-loop
                  const probeUnsigned =
                    await this.backgroundApi.serviceSend.buildUnsignedTx({
                      networkId: item.networkId,
                      accountId: item.sourceAccountId,
                      transfersInfo: [maxProbeTransfer],
                      prevNonce,
                    });
                  // eslint-disable-next-line no-await-in-loop
                  const latestFeeResp =
                    await this.backgroundApi.serviceGas.estimateFee({
                      networkId: item.networkId,
                      accountId: item.sourceAccountId,
                      accountAddress: item.sourceAddress,
                      encodedTx: probeUnsigned.encodedTx,
                      transfersInfo: [maxProbeTransfer],
                      gasAccountEnabled: false,
                    });
                  feeInfoUnit =
                    extractDefaultFeeInfoUnit(latestFeeResp) ?? feeInfoUnit;
                  const latestFeeNative =
                    estimateNativeFeeFromUnit(feeInfoUnit);
                  item.estimatedFeeNative = latestFeeNative;

                  transferAmount = computeNativeMaxSweepAmount({
                    latestNativeBalance,
                    estimatedFeeNative: latestFeeNative,
                    decimals: item.decimals,
                  });
                  if (new BigNumber(transferAmount).lte(0)) {
                    item.status = EKeylessMigrationItemStatus.Skipped;
                    item.errorMessage =
                      'Remaining native balance is too small to cover network fee';
                    shouldSkipSweep = true;
                  } else {
                    item.balanceParsed = transferAmount;
                  }
                }

                if (!shouldSkipSweep) {
                  const transferInfo: ITransferInfo = {
                    from: item.sourceAddress,
                    to: item.targetAddress!,
                    amount: transferAmount,
                    tokenInfo: item.isNative
                      ? undefined
                      : {
                          address: item.tokenAddress,
                          symbol: item.symbol,
                          name: item.name,
                          decimals: item.decimals,
                          logoURI: item.logoURI,
                          isNative: false,
                        },
                  };

                  // eslint-disable-next-line no-await-in-loop
                  const unsignedTx =
                    await this.backgroundApi.serviceSend.buildUnsignedTx({
                      networkId: item.networkId,
                      accountId: item.sourceAccountId,
                      transfersInfo: [transferInfo],
                      feeInfo: feeInfoUnit,
                      prevNonce,
                    });

                  if (state.cancelRequested) {
                    item.status = EKeylessMigrationItemStatus.Skipped;
                    item.errorMessage = 'Cancelled by user';
                  } else {
                    item.status = EKeylessMigrationItemStatus.Signing;
                    // eslint-disable-next-line no-await-in-loop
                    await syncProgress(
                      EKeylessMigrationPhase.Executing,
                      item.id,
                    );

                    item.status = EKeylessMigrationItemStatus.Broadcasting;
                    // eslint-disable-next-line no-await-in-loop
                    await syncProgress(
                      EKeylessMigrationPhase.Executing,
                      item.id,
                    );

                    // eslint-disable-next-line no-await-in-loop
                    const signedTx =
                      await this.backgroundApi.serviceSend.signAndSendTransaction(
                        {
                          networkId: item.networkId,
                          accountId: item.sourceAccountId,
                          unsignedTx,
                          signOnly: false,
                          prefetchedCredentials,
                          gasAccountUiState: execRecord?.gasAccountUiState,
                        },
                      );

                    item.status = EKeylessMigrationItemStatus.Succeeded;
                    item.txid = signedTx?.txid;
                    if (typeof unsignedTx.nonce === 'number') {
                      prevNonce = unsignedTx.nonce;
                    } else if (
                      typeof (
                        unsignedTx.encodedTx as { nonce?: number } | undefined
                      )?.nonce === 'number'
                    ) {
                      prevNonce = (unsignedTx.encodedTx as { nonce: number })
                        .nonce;
                    }
                  }
                }
              } catch (error) {
                item.status = EKeylessMigrationItemStatus.Failed;
                item.errorMessage =
                  error instanceof Error ? error.message : String(error);
                if (!item.isNative) {
                  anyPriorNonNativeFailed = true;
                }
              }

              // eslint-disable-next-line no-await-in-loop
              await syncProgress(EKeylessMigrationPhase.Executing, item.id);
            }
          }
        }),
      );

      const finalPhase = state.cancelRequested
        ? EKeylessMigrationPhase.Cancelled
        : EKeylessMigrationPhase.Completed;
      return await syncProgress(finalPhase, undefined);
    } finally {
      if (prefetchedCredentials) {
        prefetchedCredentials.password = '';
        prefetchedCredentials.deviceParams = undefined;
        prefetchedCredentials = undefined;
      }
      state.isExecuting = false;
    }
  }

  private async fetchLatestNativeBalance(params: {
    networkId: string;
    accountId: string;
    accountAddress: string;
    fallbackBalance: string;
  }): Promise<string> {
    try {
      const resp = await this.backgroundApi.serviceToken.fetchAccountTokens({
        networkId: params.networkId,
        accountId: params.accountId,
        expectedAccountAddress: params.accountAddress,
        mergeTokens: true,
        flag: 'keyless-migration-native-recheck',
      });
      const nativeToken = (resp?.tokens?.data ?? []).find(
        (t) => t.isNative || !t.address,
      );
      const tokenMap = resp?.tokens?.map ?? {};
      const nativeFiat =
        (nativeToken?.uniqueKey
          ? tokenMap[nativeToken.uniqueKey]
          : undefined) ?? tokenMap[nativeToken?.address || ''];
      if (nativeFiat?.balanceParsed) {
        return String(nativeFiat.balanceParsed);
      }
    } catch {
      // Fallback to cached balance below.
    }

    return params.fallbackBalance;
  }

  @backgroundMethod()
  async cancelMigration(params: { planId: string }): Promise<void> {
    const state = this.plans.get(params.planId);
    if (!state) return;
    state.cancelRequested = true;
  }

  @backgroundMethod()
  async retryFailedItems(params: {
    planId: string;
    includeNativeGasSweep: boolean;
  }): Promise<IKeylessMigrationProgress> {
    const state = this.plans.get(params.planId);
    if (!state) {
      throw new OneKeyLocalError(`Migration plan not found: ${params.planId}`);
    }
    const retryIds: string[] = [];
    for (const chain of state.plan.chains) {
      const hasFailedToken = chain.items.some(
        (i) => !i.isNative && i.status === EKeylessMigrationItemStatus.Failed,
      );
      for (const item of chain.items) {
        if (item.status === EKeylessMigrationItemStatus.Failed) {
          item.status = EKeylessMigrationItemStatus.Ready;
          item.errorMessage = undefined;
          retryIds.push(item.id);
        } else if (
          item.isNativeMaxSweep &&
          params.includeNativeGasSweep &&
          item.status === EKeylessMigrationItemStatus.Skipped &&
          hasFailedToken
        ) {
          item.status = EKeylessMigrationItemStatus.Ready;
          item.errorMessage = undefined;
          retryIds.push(item.id);
        }
      }
    }
    return this.executeMigrationPlan({
      planId: params.planId,
      selectedItemIds: retryIds,
      includeNativeGasSweep: params.includeNativeGasSweep,
    });
  }
}
