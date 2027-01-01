import { useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import { Button, Checkbox, Dialog, Toast, YStack } from '@onekeyhq/components';
import {
  thirdPartyAppInstallAtom,
  thirdPartyBatchInstallAtom,
  useThirdPartyAppInstallAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { convertThirdPartyDeviceError } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import {
  type ILedgerCoreAppName,
  LEDGER_CORE_APPS,
  hasAnyRequiredLedgerAppInstalled,
} from '@onekeyhq/shared/src/hardware/config/ledger';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { yieldDeviceStageToDialog } from '../DeviceStageContainer/waitForDeviceStageExit';

import { installLedgerCoreApps } from './installLedgerCoreApps';

import type {
  ILedgerInstallAppResponse,
  ILedgerInstalledAppNamesResponse,
} from './installLedgerCoreApps';
import type {
  IEnsureLedgerCoreAppsReadyResult,
  IInstallCoreAppsResult,
} from './ledgerCoreAppsReadyUtils';

// Header copy for a caller that installs an app for one task (e.g. referral
// binding); setup flows keep the generic "Get started" copy.
type ILedgerInstallCoreAppsDialogCopy = {
  title?: string;
  description?: string;
  // False once the caller's flow is gone (dialog closed, another wallet
  // picked): no install prompt opens for it after the device was read.
  isActive?: () => boolean;
};

function InstallCoreAppsContent({
  apps = LEDGER_CORE_APPS,
  connectId,
  onClose,
  onResult,
  installCtx,
  title,
  description,
}: {
  apps?: readonly ILedgerCoreAppName[];
  connectId: string;
  onClose: () => void;
  onResult?: (result: IInstallCoreAppsResult) => void;
  installCtx?: { started: boolean };
} & ILedgerInstallCoreAppsDialogCopy) {
  const intl = useIntl();
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(apps.map((appName) => [appName, true])),
  );
  const [installing, setInstalling] = useState(false);
  const [appInstallState] = useThirdPartyAppInstallAtom();

  const hasSelection = apps.some((appName) => selected[appName]);

  useEffect(() => {
    if (installing && appInstallState) {
      onClose();
    }
  }, [installing, appInstallState, onClose]);

  const onInstall = async () => {
    const selectedApps = apps.filter((appName) => selected[appName]);
    if (selectedApps.length === 0) {
      return;
    }
    if (installCtx) installCtx.started = true;
    setInstalling(true);
    let installedOk = false;
    let installError: unknown;
    try {
      await thirdPartyBatchInstallAtom.set({
        queue: [...selectedApps],
        currentIndex: 0,
      });
      await installLedgerCoreApps({
        apps: selectedApps,
        connectId,
        installApp: (params) =>
          backgroundApiProxy.serviceHardware.thirdPartyHardwareInstallApp({
            vendor: EHardwareVendor.ledger,
            ...params,
          }) as Promise<ILedgerInstallAppResponse>,
        listInstalledAppNames: (params) =>
          backgroundApiProxy.serviceHardware.thirdPartyHardwareListInstalledAppNames(
            { vendor: EHardwareVendor.ledger, ...params },
          ) as Promise<ILedgerInstalledAppNamesResponse>,
        onAppStart: async (index) => {
          await thirdPartyBatchInstallAtom.set({
            queue: [...selectedApps],
            currentIndex: index,
          });
        },
      });
      installedOk = true;
      await thirdPartyBatchInstallAtom.set({
        queue: [...selectedApps],
        currentIndex: selectedApps.length,
      });
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 600);
      });
    } catch (error) {
      installError = error;
      Toast.error({
        title:
          (error instanceof Error ? error.message : '') || 'Install failed',
      });
    } finally {
      await thirdPartyAppInstallAtom.set(undefined);
      await thirdPartyBatchInstallAtom.set(undefined);
      onResult?.(
        installedOk
          ? { ok: true }
          : {
              ok: false,
              reason: 'installNotCompleted',
              error: installError instanceof Error ? installError : undefined,
            },
      );
      onClose();
    }
  };

  return (
    <YStack gap="$5">
      {/* In the dialog header, so the title lines up with the close button. */}
      <Dialog.Header
        title={
          title ?? intl.formatMessage({ id: ETranslations.global_get_started })
        }
        description={
          description ??
          intl.formatMessage({
            id: ETranslations.hardware_third_party_app_install_required_desc,
          })
        }
      />
      <YStack gap="$3" p="$4" borderRadius="$3" bg="$bgSubdued">
        {apps.map((appName) => (
          <Checkbox
            key={appName}
            testID={`ledger-install-core-app-${appName.toLowerCase()}`}
            label={appName}
            value={selected[appName]}
            onChange={(checked) =>
              setSelected((prev) => ({ ...prev, [appName]: !!checked }))
            }
          />
        ))}
      </YStack>
      <Button
        testID="ledger-install-core-apps-btn"
        variant="primary"
        // Same size as other dialogs' footer buttons on phones.
        $md={{ size: 'large' }}
        loading={installing}
        disabled={installing || !hasSelection}
        onPress={onInstall}
      >
        {intl.formatMessage({ id: ETranslations.global_install })}
      </Button>
    </YStack>
  );
}

export async function showLedgerInstallCoreAppsDialog(
  params: {
    walletId?: string;
    connectId?: string;
    requiredApps?: readonly ILedgerCoreAppName[];
  } & ILedgerInstallCoreAppsDialogCopy,
): Promise<IInstallCoreAppsResult> {
  let connectId = params.connectId ?? '';
  if (!connectId && params.walletId) {
    const device = await backgroundApiProxy.serviceAccount.getWalletDevice({
      walletId: params.walletId,
    });
    // Legacy connectId last: a BLE rebind only writes bleConnectId, so the
    // legacy column can hold a stale locator on pre-existing rows.
    connectId =
      device?.usbConnectId || device?.bleConnectId || device?.connectId || '';
  }

  // A flow's hold (onboarding's, the accounts phase's) spans this dialog,
  // and on a phone the stage's capsule docks exactly where the sheet's
  // Install button sits (OK-62656): the stage leaves before the sheet
  // rises; the install's progress brings it back.
  await yieldDeviceStageToDialog();
  if (params.isActive && !params.isActive()) {
    return { ok: false, reason: 'installNotCompleted' };
  }

  return new Promise<IInstallCoreAppsResult>((resolve) => {
    let settled = false;
    const settle = (result: IInstallCoreAppsResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const installCtx = { started: false };
    const holder: { instance?: IDialogInstance } = {};
    holder.instance = Dialog.show({
      // A caller's own copy is known up front: the header shows it on the
      // first frame. The default copy is set by the content (needs intl).
      title: params.title,
      description: params.description,
      showFooter: false,
      onClose: () => {
        if (!installCtx.started) {
          settle({ ok: false, reason: 'installNotCompleted' });
        }
      },
      renderContent: (
        <InstallCoreAppsContent
          apps={params.requiredApps}
          connectId={connectId}
          installCtx={installCtx}
          title={params.title}
          description={params.description}
          onResult={settle}
          onClose={() => {
            void holder.instance?.close();
          }}
        />
      ),
    });
  });
}

export async function ensureLedgerCoreAppsReady(
  params: {
    walletId?: string;
    connectId?: string;
    requiredApps?: readonly ILedgerCoreAppName[];
  } & ILedgerInstallCoreAppsDialogCopy,
): Promise<IEnsureLedgerCoreAppsReadyResult> {
  let connectId = params.connectId ?? '';
  if (!connectId && params.walletId) {
    const device = await backgroundApiProxy.serviceAccount.getWalletDevice({
      walletId: params.walletId,
    });
    // Legacy connectId last: a BLE rebind only writes bleConnectId, so the
    // legacy column can hold a stale locator on pre-existing rows.
    connectId =
      device?.usbConnectId || device?.bleConnectId || device?.connectId || '';
  }

  const probeRes =
    (await backgroundApiProxy.serviceHardware.thirdPartyHardwareListInstalledAppNames(
      { vendor: EHardwareVendor.ledger, connectId },
    )) as {
      success: boolean;
      payload: string[] | { error: string; code: number };
    };
  if (!probeRes?.success) {
    return {
      ok: false,
      reason: 'probeFailed',
      error: convertThirdPartyDeviceError(
        probeRes.payload as { error: string; code: number },
        { vendor: EHardwareVendor.ledger },
      ),
    };
  }
  const installed = (probeRes.payload as string[]) ?? [];
  const requiredApps = params.requiredApps?.length
    ? params.requiredApps
    : LEDGER_CORE_APPS;
  const hasCoreApp = hasAnyRequiredLedgerAppInstalled({
    installedApps: installed,
    requiredApps: [...requiredApps],
  });
  if (hasCoreApp) {
    return { ok: true };
  }
  if (params.isActive && !params.isActive()) {
    return { ok: false, reason: 'installNotCompleted' };
  }

  const dialogResult = await showLedgerInstallCoreAppsDialog({
    connectId,
    requiredApps,
    title: params.title,
    description: params.description,
    isActive: params.isActive,
  });
  return dialogResult;
}
