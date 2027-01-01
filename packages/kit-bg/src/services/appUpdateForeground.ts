import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isFirstLaunchAfterUpdated,
  isStoreUpdateChannel,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type ServiceAppUpdate from './ServiceAppUpdate';

export async function reconcileForeground(
  service: Pick<
    ServiceAppUpdate,
    | 'reconcileAppShellPackage'
    | 'readyToInstall'
    | 'getUpdateInfo'
    | 'invalidateCorruptedReadyPackage'
  >,
) {
  const snapshot = await service.reconcileAppShellPackage();
  return Machine.flow(
    'ResumeDesktop',
    {
      desktop: !!platformEnv.isDesktop,
      ready: snapshot.status === EAppUpdateStatus.ready,
      shell: getUpdateFileType(snapshot) === EUpdateFileType.appShell,
      forced: snapshot.updateStrategy === EUpdateStrategy.force,
      store: isStoreUpdateChannel(snapshot),
      installed: !!isFirstLaunchAfterUpdated(snapshot),
    },
    {
      false: () => snapshot,
      true: async () => {
        try {
          const result = await service.readyToInstall(undefined, snapshot);
          // oxlint-disable-next-line typescript/return-await -- existing site, to be reviewed separately
          return Machine.flow(
            'Prepared',
            { result },
            {
              Publish: () => service.getUpdateInfo(),
              Stop: () => undefined,
            },
          );
        } catch (readyError: unknown) {
          const classified = getUpdateError(readyError, 'install');
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            createUpdateError(classified),
          );
          return Machine.flow(
            'ReadyError',
            { code: classified.code },
            {
              Reconcile: () =>
                service.reconcileAppShellPackage({
                  forceMissing: true,
                  allowJsBundle: false,
                  expected: snapshot,
                }),
              Invalidate: async () =>
                (await service.invalidateCorruptedReadyPackage?.(
                  classified,
                  snapshot,
                )) ?? service.getUpdateInfo(),
              Ignore: () => undefined,
            },
          );
        }
      },
    },
  );
}

const getBuilderNumber = (builderNumber?: string) => {
  return builderNumber ? Number(builderNumber.split('-')[0]) : -1;
};

export async function checkDesktopRecovery(
  service: Pick<ServiceAppUpdate, 'getUpdateInfo' | 'resetToManualInstall'>,
) {
  const updateInfo = await service.getUpdateInfo();
  const fileType = getUpdateFileType(updateInfo);
  await Machine.flow(
    'DesktopCheck',
    {
      ready: updateInfo.status === EAppUpdateStatus.ready,
      shell: fileType === EUpdateFileType.appShell,
    },
    {
      Skip: () => undefined,
      ReadBuild: async () => {
        const previousBuildNumber =
          await globalThis.desktopApiProxy.appUpdate.getPreviousUpdateBuildNumber();
        defaultLogger.app.appUpdate.isInstallFailed(
          previousBuildNumber,
          platformEnv.buildNumber || '',
        );
        await Machine.flow(
          'DesktopRecovery',
          {
            known: !!previousBuildNumber,
            advanced: !(
              getBuilderNumber(previousBuildNumber) >=
              getBuilderNumber(platformEnv.buildNumber)
            ),
          },
          {
            Skip: () => undefined,
            Manual: () => service.resetToManualInstall(updateInfo),
          },
        );
      },
    },
  );
}
