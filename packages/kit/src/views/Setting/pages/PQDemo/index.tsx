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
  PQ_DEMO_CHAIN_ID,
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_NETWORK_ID,
  getDefaultPQRpcUrl,
  resolvePQHardwarePath,
} from '@onekeyhq/shared/src/config/pqDemo';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

function formatWeiToEth(wei?: string): string {
  if (!wei) return 'Unknown';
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

function PQDemoSettingsContent() {
  const [settings] = usePqDemoSettingsPersistAtom();
  const { copyText } = useClipboard();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const isActiveEvm = activeAccount.network?.impl === IMPL_EVM;
  const activeEvmAddress = isActiveEvm
    ? activeAccount.account?.address
    : undefined;
  const activeNetworkId = isActiveEvm
    ? activeAccount.network?.id
    : PQ_DEMO_NETWORK_ID;
  const activeChainId = useMemo(() => {
    const parsed = Number(activeAccount.network?.chainId);
    if (isActiveEvm && Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
    return PQ_DEMO_CHAIN_ID;
  }, [activeAccount.network?.chainId, isActiveEvm]);
  const activeChainKey = String(activeChainId);
  const protocolMode: IPQDemoProtocolMode =
    settings.protocolMode ?? 'pq_digest';
  const effectiveHardwarePath = useMemo(
    () =>
      resolvePQHardwarePath(
        activeChainId,
        activeAccount.account?.path,
        protocolMode,
      ),
    [activeChainId, activeAccount.account?.path, protocolMode],
  );
  const defaultRpcPlaceholder = useMemo(
    () => getDefaultPQRpcUrl(activeChainId) || PQ_DEMO_DEFAULT_RPC_URL,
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
    const fallbackRpc =
      activeChainId === PQ_DEMO_CHAIN_ID
        ? settings.rpcUrl || PQ_DEMO_DEFAULT_RPC_URL
        : '';
    setRpcUrl(dep?.rpcUrl || fallbackRpc || getDefaultPQRpcUrl(activeChainId));
    setDeployerPrivateKey(
      settings.deployerPrivateKey ||
        (activeChainId === PQ_DEMO_CHAIN_ID
          ? PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY
          : ''),
    );
    setVerifierAddress(
      dep?.verifierAddress ||
        (activeChainId === PQ_DEMO_CHAIN_ID ? settings.verifierAddress : ''),
    );
    setTokenAddress(
      dep?.tokenAddress ||
        (activeChainId === PQ_DEMO_CHAIN_ID ? settings.tokenAddress : ''),
    );
    setAccountAddress(
      dep?.accountAddress ||
        (activeChainId === PQ_DEMO_CHAIN_ID ? settings.accountAddress : ''),
    );
    setExternalDeployerUrl(settings.externalDeployerUrl || '');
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
        // Ignore transient background refresh errors cleanly.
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
    const trimmedRpc = rpcUrl.trim();
    const trimmedKey = deployerPrivateKey.trim();
    const trimmedVerifier = verifierAddress.trim();
    const trimmedToken = tokenAddress.trim();
    const trimmedAccount = accountAddress.trim();
    const trimmedExt = externalDeployerUrl.trim();

    const nextChainDep = {
      ...settings.deploymentsByChainId?.[activeChainKey],
      rpcUrl: trimmedRpc,
      verifierAddress: trimmedVerifier,
      tokenAddress: trimmedToken,
      accountAddress: trimmedAccount,
    };

    const patch: Record<string, unknown> = {
      deployerPrivateKey: trimmedKey,
      externalDeployerUrl: trimmedExt,
      deploymentsByChainId: {
        ...settings.deploymentsByChainId,
        [activeChainKey]: nextChainDep,
      },
    };
    if (activeChainId === PQ_DEMO_CHAIN_ID) {
      patch.rpcUrl = trimmedRpc || PQ_DEMO_DEFAULT_RPC_URL;
      patch.verifierAddress = trimmedVerifier;
      patch.tokenAddress = trimmedToken;
      patch.accountAddress = trimmedAccount;
    }
    return patch;
  }, [
    rpcUrl,
    deployerPrivateKey,
    verifierAddress,
    tokenAddress,
    accountAddress,
    externalDeployerUrl,
    settings.deploymentsByChainId,
    activeChainKey,
    activeChainId,
  ]);

  const handleToggleEnabled = useCallback(async (enabled: boolean) => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        enabled,
      });
      Toast.success({
        title: enabled
          ? `PQ Demo enabled for ${PQ_DEMO_NETWORK_ID} & live EVM chains`
          : 'PQ Demo disabled',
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
          ? 'Home Wallet native ETH sends will route through LeanAccount PQ'
          : 'Home Wallet native ETH sends will sign normally (recommended for funding)',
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
        Toast.success({
          title:
            mode === 'pq_digest'
              ? 'Switched to Generic PQ Digest (20140/20141)'
              : 'Switched to Legacy PQ Transfer (20130/20131)',
        });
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
      Toast.success({ title: `Chain ${activeChainId} PQ settings saved` });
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
        title: `Generated Local Relayer: ${wallet.address.slice(0, 10)}...`,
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
          title: `Chain ${status.chainId} verifier, token & LeanAccount ready`,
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
      Toast.error({ title: 'Select an active EVM hardware account first' });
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
          networkId: activeNetworkId || PQ_DEMO_NETWORK_ID,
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
      setLastTxHash(res.txid);
      await refreshChainStatus();
      Toast.success({
        title: `PQ ${
          transferAssetType === 'native' ? 'Native ETH' : 'ERC-20'
        } transfer broadcast: ${res.txid.slice(0, 12)}...`,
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

  return (
    <Page scrollEnabled>
      <Page.Header title="Pro 2 PQ Dual-Sign Demo" />
      <Page.Body>
        <YStack p="$4" gap="$4">
          <Notice
            type="info"
            title="Pro 2 V3 (leanSPHINCS:160-v1 + ECDSA) Pure-Client Multi-Chain Demo"
          />

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$1.5"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <SizableText size="$bodySm" color="$textSubdued">
              Works on Ethereum Mainnet, Sepolia, Base, Arbitrum, and local
              Devnet 31337 with zero backend changes. In Generic PQ Digest mode
              (20140/20141, firmware 3c0f2a7+), Pro 2 signs any EIP-712
              LeanAccount digest (Native ETH or ERC-20) via pqGetPublicKey →
              Relayer setSessionPublicKey → pqSignDigest → evmSignTransaction.
            </SizableText>
          </YStack>

          <ListItem
            title="Enable PQ Dual-Sign Demo Mode"
            subtitle="USB Protocol V2 + EVM Networks (31337, Sepolia, Mainnet, L2s)"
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
            <SizableText size="$bodyMdMedium">
              Firmware Protocol Mode
            </SizableText>
            <XStack gap="$2" flexWrap="wrap">
              <Button
                testID="pq-demo-mode-digest-btn"
                size="small"
                variant={protocolMode === 'pq_digest' ? 'primary' : 'secondary'}
                disabled={isBusy}
                onPress={() => {
                  void handleSelectProtocolMode('pq_digest');
                }}
              >
                Generic PQ Digest (20140/20141)
              </Button>
              <Button
                testID="pq-demo-mode-legacy-btn"
                size="small"
                variant={
                  protocolMode === 'legacy_transfer' ? 'primary' : 'secondary'
                }
                disabled={isBusy}
                onPress={() => {
                  void handleSelectProtocolMode('legacy_transfer');
                }}
              >
                Legacy Transfer (20130/20131)
              </Button>
            </XStack>
            {protocolMode === 'pq_digest' ? (
              <ListItem
                title="Route Wallet Native ETH Sends via LeanAccount PQ"
                subtitle="Off by default so funding Relayer & LeanAccount uses normal EOA signing; Direct PQ Transfer below always supports Native ETH"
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
          </YStack>

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$1.5"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <XStack justifyContent="space-between" alignItems="center">
              <SizableText size="$bodyMdMedium">
                Active EVM Network &amp; Hardware Signer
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
                Refresh Status
              </Button>
            </XStack>
            <SizableText size="$bodySm">
              {`Network: ${activeAccount.network?.name || PQ_DEMO_NETWORK_ID} (chainId ${activeChainId})`}
            </SizableText>
            <SizableText size="$bodySm">
              {`Hardware Owner: ${activeEvmAddress || 'Select an EVM account on Home'}`}
            </SizableText>
            <SizableText size="$bodySm">
              {`Firmware BIP-32 Path: ${effectiveHardwarePath}${
                protocolMode === 'legacy_transfer' &&
                activeChainId === 11_155_111
                  ? " (Sepolia SLIP-44 coin 1')"
                  : ''
              }`}
            </SizableText>
            <SizableText size="$bodySm">
              {`Owner ETH Balance: ${formatWeiToEth(chainStatus?.ownerEthBalanceWei)}`}
            </SizableText>
            {chainStatus?.rpcError ? (
              <SizableText size="$bodySm" color="$textCritical">
                {`RPC Status: ${chainStatus.rpcError}`}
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
            <SizableText size="$bodyMdMedium">
              Client-Side Local Relayer (Deploy &amp; Session Key Updater)
            </SizableText>
            <SizableText size="$bodySm" color="$textSubdued">
              Only funds gas for deploying contracts &amp; setSessionPublicKey;
              cannot spend your LeanAccount funds (execute() enforces msg.sender
              == Hardware Owner + LeanSphincs proof).
            </SizableText>
            <SizableText size="$bodySm">
              {`Relayer Address: ${chainStatus?.deployerAddress || 'Not configured'}`}
            </SizableText>
            <SizableText size="$bodySm">
              {`Relayer ETH Balance: ${formatWeiToEth(chainStatus?.deployerEthBalanceWei)}`}
            </SizableText>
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
                Generate Random Relayer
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
                  Copy Relayer Address
                </Button>
              ) : null}
              {activeChainId === PQ_DEMO_CHAIN_ID ? (
                <Button
                  testID="pq-demo-use-anvil-relayer-btn"
                  size="small"
                  variant="secondary"
                  onPress={() => {
                    setDeployerPrivateKey(PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY);
                  }}
                >
                  Use Anvil #0 (31337)
                </Button>
              ) : null}
            </XStack>
          </YStack>

          <XStack gap="$2" flexWrap="wrap">
            <Button
              testID="pq-demo-register-network-btn"
              variant="secondary"
              disabled={isBusy}
              onPress={() => {
                void backgroundApiProxy.serviceHardware
                  .ensurePqDevnetNetwork({ rpcUrl })
                  .then(() => {
                    Toast.success({ title: 'Devnet 31337 network registered' });
                  })
                  .catch((error: unknown) => {
                    Toast.error({
                      title:
                        error instanceof Error ? error.message : String(error),
                    });
                  });
              }}
            >
              Register Devnet 31337
            </Button>
            <Button
              testID="pq-demo-prepare-devnet-btn"
              variant="primary"
              disabled={isBusy}
              onPress={() => {
                void handlePrepareChain();
              }}
            >
              {`Prepare PQ Contracts (Chain ${activeChainId})`}
            </Button>
            {accountAddress ? (
              <Button
                testID="pq-demo-new-account-btn"
                variant="secondary"
                disabled={isBusy}
                onPress={() => {
                  void handlePrepareChain({ forceNewAccount: true });
                }}
              >
                Deploy Fresh LeanAccount
              </Button>
            ) : null}
          </XStack>

          {chainStatus?.accountDeployed || prepStatus ? (
            <YStack
              bg="$bgSuccessSubdued"
              borderRadius="$3"
              p="$3"
              gap="$1"
              borderWidth="$px"
              borderColor="$borderSuccess"
            >
              <SizableText size="$bodyMdMedium" color="$textSuccess">
                {`Chain ${prepStatus?.chainId ?? chainStatus?.chainId} PQ Status`}
              </SizableText>
              <SizableText size="$bodySm">
                {`LeanSphincs Verifier: ${
                  prepStatus?.verifier || chainStatus?.verifierAddress || 'None'
                }${
                  chainStatus?.verifierValid !== undefined
                    ? ` (codehash valid: ${String(chainStatus.verifierValid)})`
                    : ''
                }`}
              </SizableText>
              <SizableText size="$bodySm">
                {`Token Contract: ${
                  prepStatus?.token || chainStatus?.tokenAddress || 'None'
                }`}
              </SizableText>
              <SizableText size="$bodySm">
                {`LeanAccount: ${
                  prepStatus?.account ||
                  chainStatus?.accountAddress ||
                  'Auto per tx'
                }${
                  chainStatus?.accountNonce !== undefined
                    ? ` (nonce=${chainStatus.accountNonce})`
                    : ''
                }`}
              </SizableText>
              {chainStatus?.accountEthBalanceWei !== undefined ||
              prepStatus?.accountEthBalanceWei !== undefined ? (
                <SizableText size="$bodySm">
                  {`LeanAccount ETH Balance: ${formatWeiToEth(
                    prepStatus?.accountEthBalanceWei ??
                      chainStatus?.accountEthBalanceWei,
                  )}`}
                </SizableText>
              ) : null}
              {chainStatus?.accountTokenBalance !== undefined ||
              prepStatus?.accountTokenBalance !== undefined ? (
                <SizableText size="$bodySm">
                  {`LeanAccount Token Balance (raw): ${
                    prepStatus?.accountTokenBalance ??
                    chainStatus?.accountTokenBalance
                  } | Owner Token Balance (raw): ${
                    prepStatus?.ownerTokenBalance ??
                    chainStatus?.ownerTokenBalance ??
                    '0'
                  }`}
                </SizableText>
              ) : null}
              {prepStatus?.account || chainStatus?.accountAddress ? (
                <XStack gap="$2" pt="$1">
                  <Button
                    testID="pq-demo-copy-account-btn"
                    size="small"
                    variant="secondary"
                    onPress={() => {
                      copyText(
                        prepStatus?.account ||
                          chainStatus?.accountAddress ||
                          '',
                      );
                      Toast.success({ title: 'LeanAccount address copied' });
                    }}
                  >
                    Copy LeanAccount Address
                  </Button>
                </XStack>
              ) : null}
            </YStack>
          ) : null}

          <YStack
            bg="$bgSubdued"
            borderRadius="$3"
            p="$3"
            gap="$2.5"
            borderWidth="$px"
            borderColor="$borderSubdued"
          >
            <SizableText size="$bodyMdMedium">
              Direct PQ Transfer (Uses LeanAccount Balance)
            </SizableText>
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
                Native ETH (20140/20141)
              </Button>
            </XStack>
            <YStack gap="$1">
              <SizableText size="$bodySm">Recipient Address</SizableText>
              <XStack gap="$2" alignItems="center">
                <Input
                  testID="pq-demo-transfer-recipient-input"
                  flex={1}
                  value={transferRecipient}
                  onChangeText={setTransferRecipient}
                  placeholder={activeEvmAddress || '0x...'}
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
            </YStack>
            <YStack gap="$1">
              <SizableText size="$bodySm">
                {transferAssetType === 'native'
                  ? 'Amount (wei, e.g. 1000000000000000 = 0.001 ETH)'
                  : 'Amount (raw token units, e.g. 1000000 = 1 USDC / mUSDC)'}
              </SizableText>
              <Input
                testID="pq-demo-transfer-amount-input"
                value={transferAmount}
                onChangeText={setTransferAmount}
                placeholder={
                  transferAssetType === 'native'
                    ? '1000000000000000'
                    : String(PQ_DEMO_AMOUNT)
                }
              />
            </YStack>
            <Button
              testID="pq-demo-direct-transfer-btn"
              variant="primary"
              disabled={isBusy || !activeEvmAddress}
              onPress={() => {
                void handleDirectPQTransfer();
              }}
            >
              {transferAssetType === 'native'
                ? 'Sign & Broadcast PQ Native ETH Transfer'
                : 'Sign & Broadcast PQ ERC-20 Transfer'}
            </Button>
            {lastTxHash ? (
              <YStack gap="$1">
                <SizableText size="$bodySm" color="$textSuccess">
                  {`Broadcast Tx Hash: ${lastTxHash}`}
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
              </YStack>
            ) : null}
          </YStack>

          <YStack gap="$3">
            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                {`Chain ${activeChainId} RPC URL`}
              </SizableText>
              <Input
                testID="pq-demo-rpc-url-input"
                value={rpcUrl}
                onChangeText={setRpcUrl}
                placeholder={defaultRpcPlaceholder}
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                Local Relayer / Deployer Private Key
              </SizableText>
              <Input
                testID="pq-demo-deployer-key-input"
                value={deployerPrivateKey}
                onChangeText={setDeployerPrivateKey}
                placeholder="0x... (Generate Random Relayer above)"
                secureTextEntry
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                {`LeanSphincs Verifier Address (Chain ${activeChainId})`}
              </SizableText>
              <Input
                testID="pq-demo-verifier-address-input"
                value={verifierAddress}
                onChangeText={setVerifierAddress}
                placeholder="Leave blank & click Prepare to deploy verified LeanSphincs"
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                {`ERC-20 Token Address (Chain ${activeChainId})`}
              </SizableText>
              <Input
                testID="pq-demo-token-address-input"
                value={tokenAddress}
                onChangeText={setTokenAddress}
                placeholder="Paste USDC/ERC-20 address or leave blank to deploy MockUSDC"
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                {`LeanAccount Address (Chain ${activeChainId})`}
              </SizableText>
              <Input
                testID="pq-demo-account-address-input"
                value={accountAddress}
                onChangeText={setAccountAddress}
                placeholder="Auto-filled on Prepare or leave blank on 31337"
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                External Deployer Service URL (optional)
              </SizableText>
              <Input
                testID="pq-demo-external-deployer-url-input"
                value={externalDeployerUrl}
                onChangeText={setExternalDeployerUrl}
                placeholder="http://127.0.0.1:8787 (optional)"
              />
            </YStack>
          </YStack>

          <XStack gap="$2">
            <Button
              testID="pq-demo-save-settings-btn"
              flex={1}
              variant="primary"
              disabled={isBusy}
              onPress={() => {
                void handleSaveConfig();
              }}
            >
              Save Settings
            </Button>
            <Button
              testID="pq-demo-reset-defaults-btn"
              variant="secondary"
              disabled={isBusy}
              onPress={() => {
                void handleResetDefaults();
              }}
            >
              Reset Defaults
            </Button>
          </XStack>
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
