/* oxlint-disable @cspell/spellchecker */
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  Button,
  Input,
  Notice,
  Page,
  SizableText,
  Switch,
  Toast,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import type {
  IPQChainStatusSummary,
  IPQDevnetPreparedEnvStatus,
} from '@onekeyhq/kit-bg/src/services/ServiceHardware/pqDevnetManager';
import {
  PQ_DEMO_SETTINGS_DEFAULT,
  usePqDemoSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/hardware';
import {
  type IPQDemoProtocolMode,
  PQ_DEMO_AMOUNT,
  getDefaultPQRpcUrl,
  getPqDemoPresetDeployment,
  parsePqDemoQaPreset,
  serializePqDemoQaPreset,
} from '@onekeyhq/shared/src/config/pqDemo';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

const SEPOLIA_CHAIN_ID = 11_155_111;
const MAINNET_CHAIN_ID = 1;
const SEPOLIA_NETWORK_ID = 'evm--11155111';

function formatWeiToEth(wei?: string): string {
  if (!wei) return '0 ETH';
  try {
    const val = BigInt(wei);
    const base = BigInt('1000000000000000000');
    const whole = val / base;
    const frac = (val % base).toString().padStart(18, '0').slice(0, 6);
    return `${whole.toString()}.${frac} ETH`;
  } catch {
    return `${wei} wei`;
  }
}

function shortAddr(addr?: string): string {
  if (!addr) return 'Not set';
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
}

function PQDemoSettingsContent() {
  const [settings] = usePqDemoSettingsPersistAtom();
  const { copyText } = useClipboard();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const actions = useAccountSelectorActions();

  const isConcreteEvm =
    activeAccount.network?.impl === IMPL_EVM &&
    !activeAccount.network?.isAllNetworks;
  const activeEvmAddress = isConcreteEvm
    ? activeAccount.account?.address
    : undefined;
  const activeNetworkId = isConcreteEvm
    ? activeAccount.network?.id || SEPOLIA_NETWORK_ID
    : SEPOLIA_NETWORK_ID;
  const activeChainId = useMemo(() => {
    const parsed = Number(activeAccount.network?.chainId);
    if (isConcreteEvm && Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
    return SEPOLIA_CHAIN_ID;
  }, [activeAccount.network?.chainId, isConcreteEvm]);
  const activeChainKey = String(activeChainId);
  const protocolMode: IPQDemoProtocolMode =
    settings.protocolMode ?? 'pq_digest';
  const defaultRpcPlaceholder = useMemo(
    () =>
      getDefaultPQRpcUrl(activeChainId) || getDefaultPQRpcUrl(SEPOLIA_CHAIN_ID),
    [activeChainId],
  );

  const [rpcUrl, setRpcUrl] = useState('');
  const [deployerPrivateKey, setDeployerPrivateKey] = useState('');
  const [verifierAddress, setVerifierAddress] = useState('');
  const [tokenAddress, setTokenAddress] = useState('');
  const [accountAddress, setAccountAddress] = useState('');
  const [externalDeployerUrl, setExternalDeployerUrl] = useState('');
  const [transferAssetType, setTransferAssetType] = useState<
    'erc20' | 'native'
  >('erc20');
  const [transferRecipient, setTransferRecipient] = useState('');
  const [transferAmount, setTransferAmount] = useState(String(PQ_DEMO_AMOUNT));
  const [lastTxHash, setLastTxHash] = useState('');
  const [showPresetImport, setShowPresetImport] = useState(false);
  const [presetInput, setPresetInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [chainStatus, setChainStatus] = useState<
    IPQChainStatusSummary | undefined
  >(undefined);
  const [prepStatus, setPrepStatus] = useState<
    IPQDevnetPreparedEnvStatus | undefined
  >(undefined);

  useEffect(() => {
    void backgroundApiProxy.serviceHardware.getPqDemoSettings?.();
  }, []);

  useEffect(() => {
    const dep = settings.deploymentsByChainId?.[activeChainKey];
    const presetDep = getPqDemoPresetDeployment(activeChainId);
    setRpcUrl(dep?.rpcUrl || getDefaultPQRpcUrl(activeChainId));
    setDeployerPrivateKey(settings.deployerPrivateKey || '');
    setVerifierAddress(
      dep?.verifierAddress || presetDep?.verifierAddress || '',
    );
    setTokenAddress(dep?.tokenAddress || presetDep?.tokenAddress || '');
    setAccountAddress(dep?.accountAddress || presetDep?.accountAddress || '');
    setExternalDeployerUrl(
      settings.externalDeployerUrl || presetDep?.externalDeployerUrl || '',
    );
    setPrepStatus(undefined);
    setLastTxHash('');
  }, [settings, activeChainId, activeChainKey]);

  useEffect(() => {
    if (activeEvmAddress && !transferRecipient) {
      setTransferRecipient(activeEvmAddress);
    }
  }, [activeEvmAddress, transferRecipient]);

  const refreshChainStatus = useCallback(
    async (overrideToken?: string) => {
      try {
        const status =
          await backgroundApiProxy.serviceHardware.getPqChainStatus({
            networkId: activeNetworkId,
            chainId: activeChainId,
            rpcUrl: rpcUrl.trim() || undefined,
            ownerAddress: activeEvmAddress,
            accountPath: activeAccount.account?.path,
            tokenAddress: (overrideToken ?? tokenAddress).trim() || undefined,
          });
        setChainStatus(status);
      } catch {
        // Ignore transient RPC refresh failures cleanly.
      }
    },
    [
      activeNetworkId,
      activeChainId,
      rpcUrl,
      activeEvmAddress,
      activeAccount.account?.path,
      tokenAddress,
    ],
  );

  useEffect(() => {
    void refreshChainStatus();
  }, [refreshChainStatus]);

  const buildChainSettingsPatch = useCallback(() => {
    const nextChainDep = {
      ...settings.deploymentsByChainId?.[activeChainKey],
      rpcUrl: rpcUrl.trim(),
      verifierAddress: verifierAddress.trim(),
      tokenAddress: tokenAddress.trim(),
      accountAddress: accountAddress.trim(),
    };
    return {
      deployerPrivateKey: deployerPrivateKey.trim(),
      externalDeployerUrl: externalDeployerUrl.trim().replace(/\/+$/, ''),
      deploymentsByChainId: {
        ...settings.deploymentsByChainId,
        [activeChainKey]: nextChainDep,
      },
    };
  }, [
    rpcUrl,
    deployerPrivateKey,
    externalDeployerUrl,
    verifierAddress,
    tokenAddress,
    accountAddress,
    settings.deploymentsByChainId,
    activeChainKey,
  ]);

  const handleSwitchNetwork = useCallback(
    async (targetChainId: number) => {
      setIsBusy(true);
      try {
        const networkId =
          await backgroundApiProxy.serviceHardware.ensurePqPresetNetwork({
            chainId: targetChainId,
          });
        await actions.current.updateSelectedAccountNetwork({
          num: 0,
          networkId,
        });
        Toast.success({
          title:
            targetChainId === SEPOLIA_CHAIN_ID
              ? 'Switched to Ethereum Sepolia Testnet'
              : 'Switched to Ethereum Mainnet',
        });
      } catch (error) {
        Toast.error({
          title: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setIsBusy(false);
      }
    },
    [actions],
  );

  const handleToggleEnabled = useCallback(async (enabled: boolean) => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        enabled,
      });
      Toast.success({
        title: enabled ? 'Pro 2 PQ Demo enabled' : 'Pro 2 PQ Demo disabled',
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const handleToggleRouteNativeEth = useCallback(async (enabled: boolean) => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        routeNativeEthSends: enabled,
      });
      Toast.success({
        title: enabled
          ? 'Home native ETH sends routed via LeanAccount PQ'
          : 'Home native ETH sends sign normally',
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const handleSelectProtocolMode = useCallback(
    async (mode: IPQDemoProtocolMode) => {
      setIsBusy(true);
      try {
        await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
          protocolMode: mode,
        });
        if (mode === 'legacy_transfer' && transferAssetType === 'native') {
          setTransferAssetType('erc20');
          setTransferAmount(String(PQ_DEMO_AMOUNT));
        }
        await refreshChainStatus();
      } catch (error) {
        Toast.error({
          title: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setIsBusy(false);
      }
    },
    [refreshChainStatus, transferAssetType],
  );

  const handleSaveConfig = useCallback(async () => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings(
        buildChainSettingsPatch(),
      );
      await refreshChainStatus();
      Toast.success({ title: `Chain ${activeChainId} settings saved` });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [buildChainSettingsPatch, refreshChainStatus, activeChainId]);

  const handleGenerateRelayerKey = useCallback(async () => {
    setIsBusy(true);
    try {
      const wallet =
        await backgroundApiProxy.serviceHardware.generatePqRelayerKey();
      setDeployerPrivateKey(wallet.privateKey);
      Toast.success({
        title: `Generated Relayer: ${shortAddr(wallet.address)}`,
      });
      await refreshChainStatus();
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [refreshChainStatus]);

  const handlePrepareChain = useCallback(
    async ({ forceNewAccount = false }: { forceNewAccount?: boolean } = {}) => {
      if (!activeEvmAddress) {
        Toast.error({
          title: 'Click Sepolia Testnet or Ethereum Mainnet above first',
        });
        return;
      }
      setIsBusy(true);
      try {
        await backgroundApiProxy.serviceHardware.updatePqDemoSettings(
          buildChainSettingsPatch(),
        );
        const status =
          await backgroundApiProxy.serviceHardware.preparePqDevnetEnvironment({
            ownerAddress: activeEvmAddress,
            networkId: activeNetworkId,
            chainId: activeChainId,
            rpcUrl: rpcUrl.trim() || undefined,
            accountPath: activeAccount.account?.path,
            tokenAddress: tokenAddress.trim() || undefined,
            deployAccount: true,
            forceNewAccount,
          });
        setPrepStatus(status);
        setVerifierAddress(status.verifier);
        setTokenAddress(status.token);
        if (status.account) {
          setAccountAddress(status.account);
        }
        await refreshChainStatus(status.token);
        Toast.success({
          title: `Chain ${status.chainId} LeanAccount & token ready`,
        });
      } catch (error) {
        Toast.error({
          title: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setIsBusy(false);
      }
    },
    [
      buildChainSettingsPatch,
      activeEvmAddress,
      activeNetworkId,
      activeChainId,
      rpcUrl,
      activeAccount.account?.path,
      tokenAddress,
      refreshChainStatus,
    ],
  );

  const handleDirectPQTransfer = useCallback(async () => {
    if (
      !activeEvmAddress ||
      !activeAccount.wallet?.id ||
      !activeAccount.account?.id
    ) {
      Toast.error({
        title: 'Click Sepolia Testnet or Ethereum Mainnet above first',
      });
      return;
    }
    const recipient = transferRecipient.trim() || activeEvmAddress;
    const amount = transferAmount.trim() || String(PQ_DEMO_AMOUNT);
    setIsBusy(true);
    setLastTxHash('');
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings(
        buildChainSettingsPatch(),
      );
      const res =
        await backgroundApiProxy.serviceHardware.executePqDirectTransfer({
          walletId: activeAccount.wallet.id,
          accountId: activeAccount.account.id,
          networkId: activeNetworkId,
          ownerAddress: activeEvmAddress,
          accountPath: activeAccount.account.path,
          assetType: transferAssetType,
          tokenAddress:
            transferAssetType === 'erc20'
              ? tokenAddress.trim() || undefined
              : undefined,
          recipientAddress: recipient,
          amount,
          rpcUrl: rpcUrl.trim() || undefined,
        });
      if (res.verifierAddress) {
        setVerifierAddress(res.verifierAddress);
      }
      if (res.tokenAddress) {
        setTokenAddress(res.tokenAddress);
      }
      if (res.accountAddress) {
        setAccountAddress(res.accountAddress);
      }
      setLastTxHash(res.txid);
      await refreshChainStatus(res.tokenAddress);
      Toast.success({
        title: `PQ ${
          transferAssetType === 'native' ? 'ETH' : 'ERC-20'
        } broadcast: ${res.txid.slice(0, 12)}...`,
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [
    activeEvmAddress,
    activeAccount.wallet?.id,
    activeAccount.account?.id,
    activeAccount.account?.path,
    transferAssetType,
    transferRecipient,
    transferAmount,
    buildChainSettingsPatch,
    activeNetworkId,
    tokenAddress,
    rpcUrl,
    refreshChainStatus,
  ]);

  const handleResetDefaults = useCallback(async () => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        ...PQ_DEMO_SETTINGS_DEFAULT,
        enabled: settings.enabled,
      });
      setPrepStatus(undefined);
      setChainStatus(undefined);
      setLastTxHash('');
      Toast.success({ title: 'PQ Demo settings cleared' });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [settings.enabled]);

  const handleCopyQaPreset = useCallback(() => {
    const json = serializePqDemoQaPreset({
      version: 1,
      chainId: activeChainId,
      rpcUrl: rpcUrl.trim() || undefined,
      verifierAddress:
        chainStatus?.verifierAddress || verifierAddress.trim() || undefined,
      tokenAddress:
        chainStatus?.tokenAddress || tokenAddress.trim() || undefined,
      accountAddress:
        prepStatus?.account ||
        chainStatus?.accountAddress ||
        accountAddress.trim() ||
        undefined,
      deployerPrivateKey: deployerPrivateKey.trim() || undefined,
      externalDeployerUrl: externalDeployerUrl.trim() || undefined,
    });
    copyText(json);
    Toast.success({
      title: deployerPrivateKey.trim()
        ? 'QA Preset copied (includes Relayer key for QA team only)'
        : 'QA Preset copied',
    });
  }, [
    activeChainId,
    rpcUrl,
    chainStatus?.verifierAddress,
    chainStatus?.tokenAddress,
    chainStatus?.accountAddress,
    verifierAddress,
    tokenAddress,
    prepStatus?.account,
    accountAddress,
    deployerPrivateKey,
    externalDeployerUrl,
    copyText,
  ]);

  const handleApplyQaPreset = useCallback(async () => {
    setIsBusy(true);
    try {
      const payload = parsePqDemoQaPreset(presetInput);
      const targetKey = String(payload.chainId);
      const prevChainDep = settings.deploymentsByChainId?.[targetKey] ?? {};
      const nextChainDep = {
        ...prevChainDep,
        rpcUrl:
          payload.rpcUrl ||
          prevChainDep.rpcUrl ||
          getDefaultPQRpcUrl(payload.chainId),
        verifierAddress:
          payload.verifierAddress ?? prevChainDep.verifierAddress ?? '',
        tokenAddress: payload.tokenAddress ?? prevChainDep.tokenAddress ?? '',
        accountAddress:
          payload.accountAddress ?? prevChainDep.accountAddress ?? '',
      };
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        ...(payload.deployerPrivateKey
          ? { deployerPrivateKey: payload.deployerPrivateKey }
          : {}),
        ...(payload.externalDeployerUrl
          ? { externalDeployerUrl: payload.externalDeployerUrl }
          : {}),
        deploymentsByChainId: {
          ...settings.deploymentsByChainId,
          [targetKey]: nextChainDep,
        },
      });
      const networkId =
        await backgroundApiProxy.serviceHardware.ensurePqPresetNetwork({
          chainId: payload.chainId,
        });
      await actions.current.updateSelectedAccountNetwork({
        num: 0,
        networkId,
      });
      setRpcUrl(nextChainDep.rpcUrl || '');
      if (payload.deployerPrivateKey) {
        setDeployerPrivateKey(payload.deployerPrivateKey);
      }
      if (payload.externalDeployerUrl) {
        setExternalDeployerUrl(payload.externalDeployerUrl);
      }
      setVerifierAddress(nextChainDep.verifierAddress || '');
      setTokenAddress(nextChainDep.tokenAddress || '');
      setAccountAddress(nextChainDep.accountAddress || '');
      setShowPresetImport(false);
      setPresetInput('');
      await refreshChainStatus(nextChainDep.tokenAddress || undefined);
      Toast.success({
        title: `QA Preset applied for chain ${payload.chainId}`,
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [presetInput, settings.deploymentsByChainId, actions, refreshChainStatus]);

  const displayAccount = prepStatus?.account || chainStatus?.accountAddress;
  const displayEthWei =
    prepStatus?.accountEthBalanceWei ?? chainStatus?.accountEthBalanceWei;
  const displayTokenBal =
    prepStatus?.accountTokenBalance ?? chainStatus?.accountTokenBalance;
  const effectiveTokenDisplay = chainStatus?.tokenAddress || tokenAddress;
  let verifierSummary = 'Auto on 1st tx';
  if (chainStatus?.verifierValid) {
    verifierSummary = `Ready (${shortAddr(chainStatus.verifierAddress)})`;
  } else if (verifierAddress) {
    verifierSummary = shortAddr(verifierAddress);
  }
  const tokenSummary = effectiveTokenDisplay
    ? shortAddr(effectiveTokenDisplay)
    : 'Auto MockUSDC';

  return (
    <Page scrollEnabled>
      <Page.Header title="Pro 2 PQ Demo" />
      <Page.Body>
        <YStack p="$4" gap="$3">
          <ListItem
            title="Enable PQ Demo"
            subtitle="Pro 2 (20140/20141 leanSPHINCS + evmSignTransaction)"
          >
            <Switch
              value={settings.enabled}
              disabled={isBusy}
              onChange={(checked) => {
                void handleToggleEnabled(checked);
              }}
              testID="pq-demo-enable-switch"
            />
          </ListItem>

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$2"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMdMedium">
                Network (Testnet / Mainnet)
              </SizableText>
              <Button
                testID="pq-demo-refresh-status-btn"
                size="small"
                variant="secondary"
                disabled={isBusy}
                onPress={() => {
                  void refreshChainStatus();
                }}
              >
                Refresh
              </Button>
            </XStack>
            <XStack gap="$2" flexWrap="wrap">
              <Button
                testID="pq-demo-switch-sepolia-btn"
                size="small"
                variant={
                  activeChainId === SEPOLIA_CHAIN_ID && isConcreteEvm
                    ? 'primary'
                    : 'secondary'
                }
                disabled={isBusy}
                onPress={() => {
                  void handleSwitchNetwork(SEPOLIA_CHAIN_ID);
                }}
              >
                Sepolia Testnet (11155111)
              </Button>
              <Button
                testID="pq-demo-switch-mainnet-btn"
                size="small"
                variant={
                  activeChainId === MAINNET_CHAIN_ID && isConcreteEvm
                    ? 'primary'
                    : 'secondary'
                }
                disabled={isBusy}
                onPress={() => {
                  void handleSwitchNetwork(MAINNET_CHAIN_ID);
                }}
              >
                Ethereum Mainnet (1)
              </Button>
            </XStack>
            <SizableText size="$bodySm" color="$textSubdued">
              {isConcreteEvm
                ? `Active: ${activeAccount.network?.name || activeNetworkId} · Owner: ${shortAddr(activeEvmAddress)} (${formatWeiToEth(chainStatus?.ownerEthBalanceWei)})`
                : 'Click Sepolia Testnet or Ethereum Mainnet above to bind the active EVM account.'}
            </SizableText>
            {chainStatus?.rpcError ? (
              <SizableText size="$bodySm" color="$textCritical">
                {`RPC Error: ${chainStatus.rpcError}`}
              </SizableText>
            ) : null}
          </YStack>

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$2"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMdMedium">
                Relayer &amp; LeanAccount
              </SizableText>
              <XStack gap="$2">
                {chainStatus?.verifierAddress ||
                verifierAddress ||
                deployerPrivateKey ? (
                  <Button
                    testID="pq-demo-copy-preset-btn"
                    size="small"
                    variant="tertiary"
                    onPress={handleCopyQaPreset}
                  >
                    Copy QA Preset
                  </Button>
                ) : null}
                <Button
                  testID="pq-demo-toggle-import-preset-btn"
                  size="small"
                  variant="tertiary"
                  onPress={() => {
                    setShowPresetImport((prev) => !prev);
                  }}
                >
                  {showPresetImport ? 'Close Import' : 'Import QA Preset'}
                </Button>
              </XStack>
            </XStack>
            <SizableText size="$bodySm" color="$textSubdued">
              {chainStatus?.externalDeployerUrl && !deployerPrivateKey.trim()
                ? `Relayer: Hosted (${chainStatus.externalDeployerUrl})${
                    chainStatus.deployerAddress
                      ? ` · ${shortAddr(chainStatus.deployerAddress)} (${formatWeiToEth(chainStatus.deployerEthBalanceWei)})`
                      : ''
                  }`
                : `Relayer: ${shortAddr(chainStatus?.deployerAddress)} (${formatWeiToEth(chainStatus?.deployerEthBalanceWei)})`}
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              {`Contracts: Verifier ${verifierSummary} · Token ${tokenSummary}`}
            </SizableText>
            {displayAccount ? (
              <SizableText size="$bodySm" color="$textSuccess">
                {`LeanAccount: ${shortAddr(displayAccount)} · ${formatWeiToEth(displayEthWei)}${
                  displayTokenBal !== undefined
                    ? ` · Token raw: ${displayTokenBal}`
                    : ''
                }${
                  chainStatus?.accountNonce !== undefined
                    ? ` · nonce=${chainStatus.accountNonce}`
                    : ''
                }`}
              </SizableText>
            ) : (
              <SizableText size="$bodySm" color="$textSubdued">
                ERC-20 auto-deploys LeanAccount on 1st send. Prepare in advance
                if funding Native ETH.
              </SizableText>
            )}
            {showPresetImport ? (
              <XStack gap="$2" alignItems="center">
                <Input
                  testID="pq-demo-import-preset-input"
                  flex={1}
                  value={presetInput}
                  onChangeText={setPresetInput}
                  placeholder="Paste QA Preset JSON..."
                />
                <Button
                  testID="pq-demo-apply-preset-btn"
                  size="small"
                  variant="primary"
                  disabled={isBusy}
                  onPress={() => {
                    void handleApplyQaPreset();
                  }}
                >
                  Apply
                </Button>
              </XStack>
            ) : null}
            <XStack gap="$2" flexWrap="wrap">
              <Button
                testID="pq-demo-generate-relayer-btn"
                size="small"
                variant="secondary"
                disabled={isBusy}
                onPress={() => {
                  void handleGenerateRelayerKey();
                }}
              >
                Generate Relayer
              </Button>
              {chainStatus?.deployerAddress ? (
                <Button
                  testID="pq-demo-copy-relayer-btn"
                  size="small"
                  variant="secondary"
                  onPress={() => {
                    copyText(chainStatus.deployerAddress || '');
                    Toast.success({ title: 'Relayer address copied' });
                  }}
                >
                  Copy Relayer
                </Button>
              ) : null}
              {displayAccount ? (
                <Button
                  testID="pq-demo-copy-account-btn"
                  size="small"
                  variant="secondary"
                  onPress={() => {
                    copyText(displayAccount);
                    Toast.success({ title: 'LeanAccount address copied' });
                  }}
                >
                  Copy LeanAccount
                </Button>
              ) : null}
              <Button
                testID="pq-demo-prepare-devnet-btn"
                size="small"
                variant="primary"
                disabled={isBusy || !activeEvmAddress}
                onPress={() => {
                  void handlePrepareChain();
                }}
              >
                {`Prepare Contracts (${activeChainId})`}
              </Button>
            </XStack>
          </YStack>

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$2.5"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <SizableText size="$bodyMdMedium">Direct PQ Transfer</SizableText>
            <XStack gap="$2" flexWrap="wrap">
              <Button
                testID="pq-demo-asset-erc20-btn"
                size="small"
                variant={
                  transferAssetType === 'erc20' ? 'primary' : 'secondary'
                }
                disabled={isBusy}
                onPress={() => {
                  setTransferAssetType('erc20');
                  if (transferAmount === '1000000000000000') {
                    setTransferAmount(String(PQ_DEMO_AMOUNT));
                  }
                }}
              >
                ERC-20 Token
              </Button>
              <Button
                testID="pq-demo-asset-native-btn"
                size="small"
                variant={
                  transferAssetType === 'native' ? 'primary' : 'secondary'
                }
                disabled={isBusy || protocolMode === 'legacy_transfer'}
                onPress={() => {
                  setTransferAssetType('native');
                  if (transferAmount === String(PQ_DEMO_AMOUNT)) {
                    setTransferAmount('1000000000000000');
                  }
                }}
              >
                Native ETH
              </Button>
            </XStack>
            <XStack gap="$2" alignItems="center">
              <Input
                testID="pq-demo-transfer-recipient-input"
                flex={1}
                value={transferRecipient}
                onChangeText={setTransferRecipient}
                placeholder={activeEvmAddress || 'Recipient 0x...'}
              />
              {activeEvmAddress ? (
                <Button
                  testID="pq-demo-transfer-use-owner-btn"
                  size="small"
                  variant="secondary"
                  onPress={() => setTransferRecipient(activeEvmAddress)}
                >
                  Use Owner
                </Button>
              ) : null}
            </XStack>
            <Input
              testID="pq-demo-transfer-amount-input"
              value={transferAmount}
              onChangeText={setTransferAmount}
              placeholder={
                transferAssetType === 'native'
                  ? 'Wei (e.g. 1000000000000000 = 0.001 ETH)'
                  : 'Raw token units (e.g. 1000000)'
              }
            />
            <Button
              testID="pq-demo-direct-transfer-btn"
              variant="primary"
              disabled={isBusy || !activeEvmAddress}
              onPress={() => {
                void handleDirectPQTransfer();
              }}
            >
              {transferAssetType === 'native'
                ? 'Sign & Broadcast PQ Native ETH'
                : 'Sign & Broadcast PQ ERC-20'}
            </Button>
            {lastTxHash ? (
              <XStack gap="$2" alignItems="center" flexWrap="wrap">
                <SizableText size="$bodySm" color="$textSuccess">
                  {`Tx: ${shortAddr(lastTxHash)}`}
                </SizableText>
                <Button
                  testID="pq-demo-copy-txhash-btn"
                  size="small"
                  variant="secondary"
                  onPress={() => {
                    copyText(lastTxHash);
                    Toast.success({ title: 'Transaction hash copied' });
                  }}
                >
                  Copy Tx Hash
                </Button>
              </XStack>
            ) : null}
          </YStack>

          <ListItem title="Advanced Settings">
            <Switch
              value={showAdvanced}
              onChange={setShowAdvanced}
              testID="pq-demo-advanced-switch"
            />
          </ListItem>

          {showAdvanced ? (
            <YStack gap="$2.5">
              <Notice
                type="info"
                title="Can't find Sepolia in Home network search? Click the Network (Single Network) tab in the popup modal, or use the Sepolia Testnet button above."
              />
              <YStack gap="$1">
                <SizableText size="$bodySm">Protocol Mode</SizableText>
                <XStack gap="$2" flexWrap="wrap">
                  <Button
                    testID="pq-demo-mode-digest-btn"
                    size="small"
                    variant={
                      protocolMode === 'pq_digest' ? 'primary' : 'secondary'
                    }
                    disabled={isBusy}
                    onPress={() => {
                      void handleSelectProtocolMode('pq_digest');
                    }}
                  >
                    Generic Digest (20140/20141)
                  </Button>
                  <Button
                    testID="pq-demo-mode-legacy-btn"
                    size="small"
                    variant={
                      protocolMode === 'legacy_transfer'
                        ? 'primary'
                        : 'secondary'
                    }
                    disabled={isBusy}
                    onPress={() => {
                      void handleSelectProtocolMode('legacy_transfer');
                    }}
                  >
                    Legacy (20130/20131)
                  </Button>
                </XStack>
              </YStack>
              {protocolMode === 'pq_digest' ? (
                <ListItem
                  title="Route Home Native ETH Sends via LeanAccount PQ"
                  subtitle="Keeps deposits to Relayer/LeanAccount normal"
                >
                  <Switch
                    value={Boolean(settings.routeNativeEthSends)}
                    disabled={isBusy}
                    onChange={(checked) => {
                      void handleToggleRouteNativeEth(checked);
                    }}
                    testID="pq-demo-route-native-eth-switch"
                  />
                </ListItem>
              ) : null}
              <Input
                testID="pq-demo-rpc-url-input"
                value={rpcUrl}
                onChangeText={setRpcUrl}
                placeholder={`RPC URL (${defaultRpcPlaceholder})`}
              />
              <Input
                testID="pq-demo-deployer-key-input"
                value={deployerPrivateKey}
                onChangeText={setDeployerPrivateKey}
                placeholder="Relayer Private Key (0x...)"
                secureTextEntry
              />
              <Input
                testID="pq-demo-external-deployer-url-input"
                value={externalDeployerUrl}
                onChangeText={setExternalDeployerUrl}
                placeholder="Hosted Relayer URL (optional https://...)"
              />
              <Input
                testID="pq-demo-verifier-address-input"
                value={verifierAddress}
                onChangeText={setVerifierAddress}
                placeholder="LeanSphincs Verifier Address (auto on Prepare)"
              />
              <Input
                testID="pq-demo-token-address-input"
                value={tokenAddress}
                onChangeText={setTokenAddress}
                placeholder="ERC-20 Token Address (optional, deploys MockUSDC if blank)"
              />
              <Input
                testID="pq-demo-account-address-input"
                value={accountAddress}
                onChangeText={setAccountAddress}
                placeholder="LeanAccount Address (auto on Prepare)"
              />
              <XStack gap="$2" flexWrap="wrap">
                <Button
                  testID="pq-demo-save-settings-btn"
                  flex={1}
                  size="small"
                  variant="primary"
                  disabled={isBusy}
                  onPress={() => {
                    void handleSaveConfig();
                  }}
                >
                  Save Settings
                </Button>
                {accountAddress ? (
                  <Button
                    testID="pq-demo-new-account-btn"
                    size="small"
                    variant="secondary"
                    disabled={isBusy || !activeEvmAddress}
                    onPress={() => {
                      void handlePrepareChain({ forceNewAccount: true });
                    }}
                  >
                    Deploy Fresh Account
                  </Button>
                ) : null}
                <Button
                  testID="pq-demo-reset-defaults-btn"
                  size="small"
                  variant="secondary"
                  disabled={isBusy}
                  onPress={() => {
                    void handleResetDefaults();
                  }}
                >
                  Reset
                </Button>
              </XStack>
            </YStack>
          ) : null}
        </YStack>
      </Page.Body>
    </Page>
  );
}

export default function PQDemoSettingsPage() {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
    >
      <PQDemoSettingsContent />
    </AccountSelectorProviderMirror>
  );
}
