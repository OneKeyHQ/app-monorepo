import { useIntl } from 'react-intl';

import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import type {
  IDBDevice,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AddListItem } from '../../../components/AddListItem';
import { AccountManagerTestIDs } from '../../../testIDs';

import {
  type IInlineAccountCreation,
  useAddAccount,
} from './hooks/useAddAccount';

export function AccountSelectorAddAccountButton({
  num,
  isOthersUniversal,
  focusedWalletInfo,
  inline,
  isAdding,
  subtitle,
}: {
  inline?: IInlineAccountCreation;
  isAdding?: boolean;
  subtitle?: string;
  num: number;
  isOthersUniversal: boolean;
  focusedWalletInfo:
    | {
        wallet: IDBWallet;
        device: IDBDevice | undefined;
      }
    | undefined;
}) {
  const intl = useIntl();
  const { handleAddAccount } = useAddAccount({
    num,
    isOthersUniversal,
    focusedWalletInfo,
    inline,
  });

  return (
    <AddListItem
      testID={AccountManagerTestIDs.accountAddAccount}
      subtitle={subtitle}
      isLoading={isAdding}
      onPress={handleAddAccount}
      title={intl.formatMessage({
        id: platformEnv.isWebDappMode
          ? ETranslations.onboarding_connect_external_wallet
          : ETranslations.global_add_account,
      })}
    />
  );
}

export function InlineAddAccountButton({
  isAdding,
  subtitle,
  ...inline
}: IInlineAccountCreation & { isAdding: boolean; subtitle?: string }) {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{ sceneName: EAccountSelectorSceneName.home, sceneUrl: '' }}
    >
      <AccountSelectorAddAccountButton
        num={0}
        isOthersUniversal={false}
        focusedWalletInfo={undefined}
        subtitle={subtitle}
        isAdding={isAdding}
        inline={inline}
      />
    </AccountSelectorProviderMirror>
  );
}
