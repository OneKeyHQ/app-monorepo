import { LOCALES_OPTION } from '@onekeyhq/shared/src/locale';

import {
  cloudBackupPersistAtom,
  passwordAtomInitialValue,
  passwordPersistAtom,
  settingsPersistAtom,
} from '../../states/jotai/atoms';

import { V4MigrationManagerBase } from './V4MigrationManagerBase';

import type { IV4ReduxSettingsState } from './v4types/v4typesRedux';
import type { ICloudBackupPersistAtom } from '../../states/jotai/atoms';

const validThemeValue = new Set(['light', 'dark', 'system']);

export class V4MigrationForSettings extends V4MigrationManagerBase {
  private async getV4Settings(): Promise<IV4ReduxSettingsState | undefined> {
    const reduxData = await this?.v4dbHubs?.v4reduxDb?.reduxData;
    if (!reduxData) {
      return undefined;
    }
    return reduxData?.settings;
  }

  async migrateBaseSettings() {
    const v4Settings = await this.getV4Settings();
    if (!v4Settings) {
      return;
    }

    // instanceId
    await this.v4dbHubs.logger.runAsyncWithCatch(
      async () => {
        const { instanceId } = v4Settings;
        if (instanceId) {
          await settingsPersistAtom.set((prev) =>
            prev.instanceIdBackup
              ? prev
              : {
                  ...prev,
                  instanceIdBackup: {
                    v4MigratedInstanceId: instanceId,
                    v5InitializedInstanceId: prev.instanceId,
                  },
                  instanceId,
                },
          );
        }
      },
      {
        stage: 'settings',
        errorResultFn: () => undefined,
      },
    );

    // set valid theme value
    await this.v4dbHubs.logger.runAsyncWithCatch(
      async () => {
        if (v4Settings.theme && validThemeValue.has(v4Settings.theme)) {
          await this.backgroundApi.serviceSetting.setTheme(v4Settings.theme);
        }
      },
      {
        stage: 'settings',
        errorResultFn: () => undefined,
      },
    );

    // v4 language mn-MN, fil not support in v5
    await this.v4dbHubs.logger.runAsyncWithCatch(
      async () => {
        const existingLocale = LOCALES_OPTION.find(
          (item) => item.value === v4Settings.locale,
        );
        if (v4Settings.locale && existingLocale) {
          await this.backgroundApi.serviceSetting.setLocale(
            existingLocale.value,
          );
        }
      },
      {
        stage: 'settings',
        errorResultFn: () => undefined,
      },
    );

    // Currency
    if (v4Settings?.selectedFiatMoneySymbol) {
      await this.v4dbHubs.logger.runAsyncWithCatch(
        async () => {
          const currencyMap =
            await this.backgroundApi.serviceSetting.getCurrencyMap();
          const existingCurrencyItem =
            currencyMap[v4Settings.selectedFiatMoneySymbol];
          if (existingCurrencyItem) {
            await this.backgroundApi.serviceSetting.setCurrency({
              id: existingCurrencyItem.id,
              symbol: existingCurrencyItem.unit,
            });
          }
        },
        {
          stage: 'settings',
          errorResultFn: () => undefined,
        },
      );
    }

    // cloud backup
    await this.v4dbHubs.logger.runAsyncWithCatch(
      async () => {
        const reduxData = await this?.v4dbHubs?.v4reduxDb?.reduxData;
        if (reduxData?.cloudBackup) {
          await cloudBackupPersistAtom.set((v) => {
            const isEnabled = Boolean(reduxData?.cloudBackup?.enabled);
            const newValue: ICloudBackupPersistAtom = {
              ...v,
              isEnabled,
            };
            return newValue;
          });
        }
      },
      {
        stage: 'settings',
        errorResultFn: () => undefined,
      },
    );
  }

  async migrateSettings({
    migrateBiometricSettings,
  }: {
    migrateBiometricSettings: boolean;
  }) {
    const v4Settings = await this.getV4Settings();
    if (!v4Settings) {
      return;
    }

    await this.migrateBaseSettings();

    const appLockDuration = Number(v4Settings.appLockDuration);
    const defaultAppLockDuration = passwordAtomInitialValue.appLockDuration;
    if (
      v4Settings.enableAppLock &&
      Number.isFinite(appLockDuration) &&
      appLockDuration >= 0 &&
      appLockDuration < defaultAppLockDuration
    ) {
      await this.v4dbHubs.logger.runAsyncWithCatch(
        async () => {
          await passwordPersistAtom.set((prev) =>
            prev.isAppLockDurationConfigured ||
            prev.appLockDuration !== defaultAppLockDuration
              ? prev
              : { ...prev, appLockDuration },
          );
        },
        {
          stage: 'settings',
          errorResultFn: () => undefined,
        },
      );
    }

    await this.v4dbHubs.logger.runAsyncWithCatch(
      async () => {
        await settingsPersistAtom.set((prev) => {
          const next = { ...prev };
          if (
            !prev.isProtectCreateTransactionConfigured &&
            v4Settings.validationSetting?.Payment === true
          ) {
            next.protectCreateTransaction = true;
          }
          if (
            !prev.isProtectCreateOrRemoveWalletConfigured &&
            v4Settings.validationSetting?.Wallet === true
          ) {
            next.protectCreateOrRemoveWallet = true;
          }
          if (
            migrateBiometricSettings &&
            !prev.isBiologyAuthConfigured &&
            !v4Settings.enableLocalAuthentication
          ) {
            next.isBiologyAuthSwitchOn = false;
          }
          return next;
        });
      },
      {
        stage: 'settings',
        errorResultFn: () => undefined,
      },
    );
  }
}
