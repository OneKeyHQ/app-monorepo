import { useCallback, useRef, useState } from 'react';

import {
  Button,
  Dialog,
  Select,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { HardwareCloudSyncDevicePicker } from '@onekeyhq/kit/src/views/Prime/pages/PrimeCloudSync/HardwareCloudSyncDevicePicker';
import type {
  IHardwareEip712TestPreset,
  IHardwareEip712TestResult,
} from '@onekeyhq/kit-bg/src/services/hardwareEip712Test';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalSettingRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

const PRESET_OPTIONS: { label: string; value: IHardwareEip712TestPreset }[] = [
  {
    label: 'Oversized string >1536 B (OK-66706)',
    value: 'oversized_string_v4',
  },
  { label: 'Oversized nested bytes 2048 B', value: 'oversized_bytes_v4' },
  { label: 'Normal EIP-712 <=1536 B (clear sign)', value: 'normal_v4' },
];

export function HardwareEip712DevSettings() {
  const [connectId, setConnectId] = useState<string>();
  const [preset, setPreset] = useState<IHardwareEip712TestPreset>(
    'oversized_string_v4',
  );
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [result, setResult] = useState<IHardwareEip712TestResult>();
  const [error, setError] = useState<string>();
  const { copyText } = useClipboard();

  const selectDevice = useCallback(async () => {
    if (
      platformEnv.isExtensionUiPopup ||
      platformEnv.isExtensionUiSidePanel ||
      platformEnv.isExtensionUiStandaloneWindow
    ) {
      // WebUSB device chooser requires a full extension tab.
      await backgroundApiProxy.serviceApp.openExtensionExpandTab({
        routes: [
          ERootRoutes.Modal,
          EModalRoutes.SettingModal,
          EModalSettingRoutes.SettingListModal,
        ],
      });
      return;
    }
    const picker = Dialog.show({
      title: 'Select a OneKey device',
      showConfirmButton: false,
      onClose: async () => {
        await backgroundApiProxy.serviceHardware.clearForceTransportType();
      },
      renderContent: (
        <HardwareCloudSyncDevicePicker
          onPick={async (id) => {
            setConnectId(id);
            setResult(undefined);
            setError(undefined);
            await picker.close();
          }}
        />
      ),
    });
  }, []);

  const run = useCallback(async () => {
    if (!connectId || runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setResult(undefined);
    setError(undefined);
    try {
      setResult(
        await backgroundApiProxy.serviceDevSetting.testHardwareEip712({
          connectId,
          preset,
        }),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'EIP-712 hardware test failed.',
      );
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [connectId, preset]);

  return (
    <YStack gap="$3" testID="hardware-eip712-test-panel">
      <SizableText size="$bodySm" color="$textSubdued">
        Connect OneKey Pro/Pro2 (Blind Signing enabled for oversized cases).
        Signs on m/44&apos;/60&apos;/0&apos;/0/0 and verifies ecrecover.
      </SizableText>
      <Button
        testID="hardware-eip712-select-device"
        onPress={selectDevice}
        disabled={running}
      >
        {connectId ? 'Change device' : 'Select device'}
      </Button>
      <Select
        title="EIP-712 Test Preset"
        items={PRESET_OPTIONS}
        value={preset}
        onChange={(value) => {
          setPreset(value as IHardwareEip712TestPreset);
          setResult(undefined);
          setError(undefined);
        }}
      />
      <Button
        testID="hardware-eip712-run"
        variant="primary"
        onPress={run}
        loading={running}
        disabled={!connectId || running}
      >
        {running ? 'Confirm on your device…' : 'Run EIP-712 signing test'}
      </Button>
      {error ? (
        <SizableText
          testID="hardware-eip712-error"
          size="$bodySm"
          color="$textCritical"
          selectable
        >
          {error}
        </SizableText>
      ) : null}
      {result ? (
        <YStack gap="$2" testID="hardware-eip712-result">
          <XStack alignItems="center" justifyContent="space-between">
            <SizableText
              size="$bodyLgMedium"
              color={
                result.signatureVerified ? '$textSuccess' : '$textCritical'
              }
            >
              {result.signatureVerified ? 'PASS' : 'FAIL'}
            </SizableText>
            <Button
              size="small"
              onPress={() => copyText(JSON.stringify(result, null, 2))}
            >
              Copy report
            </Button>
          </XStack>
          <SizableText size="$bodySm" selectable>
            {`${result.deviceType} · fw ${result.firmwareVersion} · ${result.maxFieldBytes} B · ${result.durationMs} ms\necrecover: ${result.signatureVerified ? 'match' : 'mismatch'}\nDevice: ${result.expectedAddress}\nRecovered: ${result.recoveredAddress}`}
          </SizableText>
        </YStack>
      ) : null}
    </YStack>
  );
}
