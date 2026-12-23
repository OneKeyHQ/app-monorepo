/* oxlint-disable @cspell/spellchecker */
import { useCallback, useEffect, useState } from 'react';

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
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IPQDevnetPreparedEnvStatus } from '@onekeyhq/kit-bg/src/services/ServiceHardware/pqDevnetManager';
import {
  PQ_DEMO_SETTINGS_DEFAULT,
  usePqDemoSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/hardware';
import {
  PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  PQ_DEMO_DEFAULT_RPC_URL,
  PQ_DEMO_NETWORK_ID,
} from '@onekeyhq/shared/src/config/pqDemo';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

function PQDemoSettingsContent() {
  const [settings] = usePqDemoSettingsPersistAtom();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const activeEvmAddress =
    activeAccount.network?.impl === IMPL_EVM
      ? activeAccount.account?.address
      : undefined;

  const [rpcUrl, setRpcUrl] = useState(
    settings.rpcUrl || PQ_DEMO_DEFAULT_RPC_URL,
  );
  const [deployerPrivateKey, setDeployerPrivateKey] = useState(
    settings.deployerPrivateKey || PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
  );
  const [verifierAddress, setVerifierAddress] = useState(
    settings.verifierAddress || '',
  );
  const [tokenAddress, setTokenAddress] = useState(settings.tokenAddress || '');
  const [accountAddress, setAccountAddress] = useState(
    settings.accountAddress || '',
  );
  const [externalDeployerUrl, setExternalDeployerUrl] = useState(
    settings.externalDeployerUrl || '',
  );
  const [isBusy, setIsBusy] = useState(false);
  const [prepStatus, setPrepStatus] = useState<
    IPQDevnetPreparedEnvStatus | undefined
  >(undefined);

  useEffect(() => {
    void backgroundApiProxy.serviceHardware.getPqDemoSettings?.();
  }, []);

  useEffect(() => {
    setRpcUrl(settings.rpcUrl || PQ_DEMO_DEFAULT_RPC_URL);
    setDeployerPrivateKey(
      settings.deployerPrivateKey || PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
    );
    setVerifierAddress(settings.verifierAddress || '');
    setTokenAddress(settings.tokenAddress || '');
    setAccountAddress(settings.accountAddress || '');
    setExternalDeployerUrl(settings.externalDeployerUrl || '');
  }, [settings]);

  const handleToggleEnabled = useCallback(async (enabled: boolean) => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        enabled,
      });
      Toast.success({
        title: enabled
          ? `PQ Demo enabled (Devnet ${PQ_DEMO_NETWORK_ID} registered)`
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

  const handleSaveConfig = useCallback(async () => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        rpcUrl: rpcUrl.trim() || PQ_DEMO_DEFAULT_RPC_URL,
        deployerPrivateKey:
          deployerPrivateKey.trim() || PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
        verifierAddress: verifierAddress.trim(),
        tokenAddress: tokenAddress.trim(),
        accountAddress: accountAddress.trim(),
        externalDeployerUrl: externalDeployerUrl.trim(),
      });
      Toast.success({ title: 'PQ Demo settings saved' });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [
    rpcUrl,
    deployerPrivateKey,
    verifierAddress,
    tokenAddress,
    accountAddress,
    externalDeployerUrl,
  ]);

  const handlePrepareDevnet = useCallback(async () => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        rpcUrl: rpcUrl.trim() || PQ_DEMO_DEFAULT_RPC_URL,
        deployerPrivateKey:
          deployerPrivateKey.trim() || PQ_DEMO_DEFAULT_DEPLOYER_PRIVATE_KEY,
        verifierAddress: verifierAddress.trim(),
        tokenAddress: tokenAddress.trim(),
        accountAddress: accountAddress.trim(),
        externalDeployerUrl: externalDeployerUrl.trim(),
      });
      const status =
        await backgroundApiProxy.serviceHardware.preparePqDevnetEnvironment({
          ownerAddress: activeEvmAddress,
        });
      setPrepStatus(status);
      Toast.success({
        title: 'Devnet 31337 verifier & mUSDC prepared',
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setIsBusy(false);
    }
  }, [
    rpcUrl,
    deployerPrivateKey,
    verifierAddress,
    tokenAddress,
    accountAddress,
    externalDeployerUrl,
    activeEvmAddress,
  ]);

  const handleResetDefaults = useCallback(async () => {
    setIsBusy(true);
    try {
      await backgroundApiProxy.serviceHardware.updatePqDemoSettings({
        ...PQ_DEMO_SETTINGS_DEFAULT,
        enabled: settings.enabled,
      });
      setPrepStatus(undefined);
      Toast.success({ title: 'PQ Demo defaults restored' });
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
            title="Experimental Pro 2 V3 (leanSPHINCS:160-v1 + ECDSA) Demo"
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
              When enabled: (1) bypasses Pro 2 genuine / firmware-hash / upgrade
              blocks for PRO2_PQ_DEMO debug firmware; (2) registers local Devnet
              31337; (3) on EVM Account #0 (m/44'/60'/0'/0/0) Send over Devnet
              31337, automatically runs USB V2 CreateSession (20130), deploys &
              verifies LeanSphincs / MockUSDC / LeanAccount, then Dual-Sign 1
              mUSDC self-transfer (20131) & broadcasts.
            </SizableText>
          </YStack>

          <ListItem
            title="Enable PQ Dual-Sign Demo Mode"
            subtitle="Applies on USB Protocol V2 + Devnet 31337 + Account #0"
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
                void handlePrepareDevnet();
              }}
            >
              Prepare Devnet &amp; Fund Active EVM Account
            </Button>
          </XStack>

          {prepStatus ? (
            <YStack
              bg="$bgSuccessSubdued"
              borderRadius="$3"
              p="$3"
              gap="$1"
              borderWidth="$px"
              borderColor="$borderSuccess"
            >
              <SizableText size="$bodyMdMedium" color="$textSuccess">
                Devnet 31337 Ready
              </SizableText>
              <SizableText size="$bodySm">
                {`Deployer: ${prepStatus.deployerAddress}`}
              </SizableText>
              <SizableText size="$bodySm">
                {`LeanSphincs: ${prepStatus.verifier}`}
              </SizableText>
              <SizableText size="$bodySm">
                {`MockUSDC: ${prepStatus.token}`}
              </SizableText>
              {prepStatus.ownerAddress ? (
                <SizableText size="$bodySm">
                  {`Funded Owner: ${prepStatus.ownerAddress}`}
                </SizableText>
              ) : null}
            </YStack>
          ) : null}

          <YStack gap="$3">
            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                Devnet 31337 RPC URL
              </SizableText>
              <Input
                testID="pq-demo-rpc-url-input"
                value={rpcUrl}
                onChangeText={setRpcUrl}
                placeholder={PQ_DEMO_DEFAULT_RPC_URL}
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                Deployer Private Key (local devnet only)
              </SizableText>
              <Input
                testID="pq-demo-deployer-key-input"
                value={deployerPrivateKey}
                onChangeText={setDeployerPrivateKey}
                placeholder="0x..."
                secureTextEntry
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                LeanSphincs Verifier Address (optional override)
              </SizableText>
              <Input
                testID="pq-demo-verifier-address-input"
                value={verifierAddress}
                onChangeText={setVerifierAddress}
                placeholder="Leave blank to auto-deploy verified LeanSphincs"
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                MockUSDC Token Address (optional override)
              </SizableText>
              <Input
                testID="pq-demo-token-address-input"
                value={tokenAddress}
                onChangeText={setTokenAddress}
                placeholder="Leave blank to auto-deploy MockUSDC"
              />
            </YStack>

            <YStack gap="$1">
              <SizableText size="$bodyMdMedium">
                LeanAccount Contract Address (optional override)
              </SizableText>
              <Input
                testID="pq-demo-account-address-input"
                value={accountAddress}
                onChangeText={setAccountAddress}
                placeholder="Leave blank to predict & deploy per session"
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
