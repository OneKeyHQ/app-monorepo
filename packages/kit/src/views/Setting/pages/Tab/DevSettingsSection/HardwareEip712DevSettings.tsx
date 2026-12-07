import { useCallback, useRef, useState } from 'react';

import {
  Button,
  Dialog,
  Select,
  SizableText,
  Switch,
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

const PRESET_OPTIONS: {
  label: string;
  value: IHardwareEip712TestPreset;
  description: string;
}[] = [
  {
    label: 'Oversized string >1536 B (V4, OK-66706)',
    value: 'pro_oversized_string_v4',
    description:
      'Extended-style spot-terms UTF-8 string (~2 KB). On OneKey Pro (>= 4.2.0) with blind signing enabled, routes to typed-hash signing.',
  },
  {
    label: 'Oversized nested bytes >1536 B (V4)',
    value: 'pro_oversized_bytes_v4',
    description:
      'Nested struct array containing a 2048-byte `bytes` field (not `message.data`). Verifies recursive dynamic-size routing on Pro.',
  },
  {
    label: 'Normal-length EIP-712 (V4 regression)',
    value: 'normal_v4',
    description:
      'Short string (<= 1536 B). Should stay on structured clear signing on Pro without degrading to blind signing.',
  },
  {
    label: 'Oversized string >1536 B (V3 / non-V4)',
    value: 'pro_oversized_string_v3',
    description:
      'Same >2 KB string with metamaskV4Compat=false. Verifies V3 hash computation and ecrecover.',
  },
  {
    label: 'Domain-only oversized EIP712Domain (V4)',
    value: 'domain_only_oversized_v4',
    description:
      'primaryType=EIP712Domain with >2 KB domain.name and omitted messageHash.',
  },
];

export function HardwareEip712DevSettings() {
  const [connectId, setConnectId] = useState<string>();
  const [preset, setPreset] = useState<IHardwareEip712TestPreset>(
    'pro_oversized_string_v4',
  );
  const [omitHashes, setOmitHashes] = useState(false);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [result, setResult] = useState<IHardwareEip712TestResult>();
  const [error, setError] = useState<string>();
  const { copyText } = useClipboard();

  const activePreset =
    PRESET_OPTIONS.find((item) => item.value === preset) ?? PRESET_OPTIONS[0];

  const selectDevice = useCallback(() => {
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
      const next =
        await backgroundApiProxy.serviceDevSetting.testHardwareEip712({
          connectId,
          preset,
          omitHashes,
        });
      setResult(next);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'EIP-712 hardware test failed.',
      );
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [connectId, preset, omitHashes]);

  return (
    <YStack gap="$3" testID="hardware-eip712-test-panel">
      <SizableText size="$bodySm" color="$textSubdued">
        Connect a OneKey device (Pro fw &gt;= 4.2.0 with Blind Signing enabled
        for oversized cases). Signs a fixed dev EIP-712 payload on
        m/44&apos;/60&apos;/0&apos;/0/0 and verifies ecrecover against the
        device address.
      </SizableText>
      <Button
        testID="hardware-eip712-select-device"
        onPress={selectDevice}
        disabled={running}
      >
        {connectId ? 'Change device' : 'Select device'}
      </Button>
      <SizableText size="$bodySm" color="$textSubdued">
        {connectId ? 'Device selected' : 'No device selected'}
      </SizableText>
      <YStack gap="$1.5">
        <SizableText size="$bodyMdMedium">Test preset</SizableText>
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
        <SizableText size="$bodySm" color="$textSubdued">
          {activePreset.description}
        </SizableText>
      </YStack>
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText size="$bodySm" flex={1}>
          Omit domainHash / messageHash (verify opt-out)
        </SizableText>
        <Switch
          testID="hardware-eip712-omit-hashes"
          value={omitHashes}
          disabled={running}
          onChange={(checked) => {
            setOmitHashes(Boolean(checked));
            setResult(undefined);
            setError(undefined);
          }}
        />
      </XStack>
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
            {[
              `${result.deviceType} · firmware ${result.firmwareVersion}`,
              `Preset: ${result.preset} (${result.metamaskV4Compat ? 'V4' : 'V3'})`,
              `Max dynamic value: ${result.maxFieldBytes} bytes · omitHashes: ${result.omitHashes ? 'yes' : 'no'}`,
              `ecrecover matches device: ${result.signatureVerified ? 'yes' : 'no'}`,
              `Device address: ${result.expectedAddress}`,
              `Recovered address: ${result.recoveredAddress}`,
              `domainHash: ${result.domainHash}`,
              result.messageHash
                ? `messageHash: ${result.messageHash}`
                : 'messageHash: (none / domain-only)',
              `Duration: ${result.durationMs} ms`,
            ].join('\n')}
          </SizableText>
        </YStack>
      ) : null}
    </YStack>
  );
}
