// Picking an account, as the app's own rows do it. True once it is the one in use.
import { useCallback } from 'react';

import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  useAccountSelectorSceneInfo,
  useSelectedAccount,
} from '../../states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '../../states/jotai/contexts/accountSelector/actions';
import {
  HOME_TOKEN_LIST_PREWARM_TAP_TIMEOUT_MS,
  buildAccountSelectorRowPrewarmParams,
  prewarmHomeTokenListOwnerWithin,
} from '../../states/jotai/contexts/tokenList/cells/prewarmOwnerFrames';

import type { IPerson, IPickParams } from './types';

export function usePick({ num, allowSelectEmptyAccount }: IPickParams) {
  const actions = useAccountSelectorActions();
  const { selectedAccount } = useSelectedAccount({ num });
  const { sceneName } = useAccountSelectorSceneInfo();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const { networkId, deriveType } = selectedAccount;
  return useCallback(
    async (person: IPerson) => {
      if (person.creating) return false;
      if (person.needsAddress && !allowSelectEmptyAccount) return false;
      const isHome = sceneName === EAccountSelectorSceneName.home;
      // A field or a task still has to be told about the one that is on.
      if (person.current && isHome) return true;
      const others = Boolean(person.account);
      // The wallet page then has its tokens in the first frame.
      if (isHome) {
        await prewarmHomeTokenListOwnerWithin(
          buildAccountSelectorRowPrewarmParams({
            row: person,
            isOthersUniversal: others,
            selectedNetworkId: networkId,
            selectedDeriveType: deriveType,
            currencyId: currencyInfo.id,
          }),
          HOME_TOKEN_LIST_PREWARM_TAP_TIMEOUT_MS,
        );
      }
      const keepsAll =
        networkId && networkUtils.isAllNetwork({ networkId })
          ? networkId
          : person.avatarNetworkId;
      const confirmed = await actions.current.confirmAccountSelect({
        num,
        indexedAccount: person.indexedAccount,
        othersWalletAccount: person.account,
        autoChangeToAccountMatchedNetworkId: others ? keepsAll : undefined,
      });
      return Boolean(confirmed);
    },
    [
      actions,
      allowSelectEmptyAccount,
      currencyInfo.id,
      deriveType,
      networkId,
      num,
      sceneName,
    ],
  );
}
