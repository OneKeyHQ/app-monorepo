import { encodeSensitiveTextAsync } from '@onekeyhq/core/src/secret';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import { biologyAuthUtils } from '../../services/ServicePassword/biologyAuthUtils';
import { settingsPersistAtom } from '../../states/jotai/atoms/settings';

import { V4MigrationManagerBase } from './V4MigrationManagerBase';

export class V4MigrationForSecurePassword extends V4MigrationManagerBase {
  private async getV4SecurePassword(): Promise<string> {
    const v4SecurePassword =
      await appStorage.secureStorage.getSecureItem('password');
    if (v4SecurePassword) {
      return encodeSensitiveTextAsync({ text: v4SecurePassword });
    }
    return '';
  }

  async convertV4SecurePasswordToV5() {
    const v4SecurePassword = await this.getV4SecurePassword();
    if (v4SecurePassword) {
      await biologyAuthUtils.savePassword(v4SecurePassword);
      return true;
    }
    return false;
  }

  async writeSecurePasswordToV5() {
    const { isBiologyAuthSwitchOn, isBiologyAuthConfigured } =
      await settingsPersistAtom.get();
    if (isBiologyAuthSwitchOn && !isBiologyAuthConfigured) {
      const password =
        await this.backgroundApi.servicePassword.getCachedPassword();
      if (password) {
        await biologyAuthUtils.savePassword(password);
      }
    }
  }
}
