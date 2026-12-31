// What the list does with its accounts: pick one, make a missing address, open a menu, and leave for something of the app's.
import { useCallback, useMemo, useRef, useState } from 'react';

import { Toast } from '@onekeyhq/components';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import type { ILocalSecretEnvelopeCredentialIssue } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';

import { AccountSelectorCreateAddressActionV2 } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/AccountSelectorActionV2';
import { useToOnBoardingPage } from '../../views/Onboarding/hooks/useToOnBoardingPage';
import { showWalletLocalSecretEnvelopeRecoveryDialog } from '../LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';

import { homesOf } from './homes';
import { leaveFor } from './leave';
import { useAccounts } from './useAccounts';
import { usePick } from './usePick';
import { useWords } from './words';

import type { IMenus } from './Menus';
import type { IPerson, IPickParams } from './types';

// Done sooner than this, a spinner would only flash.
export const LATE_MS = 150;

export type IPlaceProps = {
  params: IPickParams;
  menus: IMenus;
  // Puts the list away.
  close: () => void;
};

export function usePlace({ params, menus, close }: IPlaceProps) {
  const words = useWords();
  // Chosen here, it is the one the list is for from then on, whatever it was asked for with.
  const [chosenType, chooseType] = useState<IAccountDeriveTypes>();
  const {
    groups: every,
    linkedNetworkId,
    networkName,
    deriveType,
    focusedWallet,
    reload,
  } = useAccounts({
    ...params,
    linkNetworkDeriveType: chosenType ?? params.linkNetworkDeriveType,
  });
  const homes = useMemo(
    () => homesOf(every, words.standardWallet),
    [every, words.standardWallet],
  );
  // Every wallet, on a device or not.
  const groups = useMemo(
    () => homes?.flatMap(({ wallets }) => wallets),
    [homes],
  );
  const current = useMemo(
    () =>
      groups?.flatMap(({ people }) => people).find((person) => person.current),
    [groups],
  );

  const pickOne = usePick(params);
  const toOnboarding = useToOnBoardingPage();
  const [making, setMaking] = useState<IPerson>();
  // Being picked, said only once it takes a moment.
  const [picking, setPicking] = useState<string>();
  const isPicking = useRef(false);
  const pick = useCallback(
    async (person: IPerson) => {
      if (person.creating || isPicking.current) return;
      if (person.needsAddress && !params.allowSelectEmptyAccount) {
        setMaking(person);
        return;
      }
      isPicking.current = true;
      const late = setTimeout(() => setPicking(person.key), LATE_MS);
      try {
        // The list goes only once it is the account in use: gone before, it looks done when it is not.
        if (await pickOne(person)) close();
      } catch {
        Toast.error({
          title: words.cannotSwitch(person.name),
          message: words.notSwitched,
        });
      } finally {
        clearTimeout(late);
        isPicking.current = false;
        setPicking(undefined);
      }
    },
    [close, params.allowSelectEmptyAccount, pickOne, words],
  );
  const addWallet = useCallback(() => {
    close();
    void toOnboarding();
  }, [close, toOnboarding]);
  const leave = useCallback(
    (open: () => void) => leaveFor(close, open),
    [close],
  );

  return {
    num: params.num,
    homes,
    groups,
    current,
    linkedNetworkId,
    networkName,
    deriveType,
    chooseType,
    focusedWallet,
    reload,
    // One network is meant, so each account has one address there: the one a site sees or a field gets.
    withAddress: Boolean(linkedNetworkId) && !params.hideAddress,
    // Asked for by a site or a field, it is only to choose from.
    editable: Boolean(params.editable),
    pick,
    makeAddress: setMaking,
    addWallet,
    close,
    leave,
    // The app says what can be done, over the page.
    fix: (issue: ILocalSecretEnvelopeCredentialIssue) =>
      leave(() => showWalletLocalSecretEnvelopeRecoveryDialog(issue)),
    ask: menus.ask,
    asks: menus.asks,
    menu: menus.menu,
    work: making?.indexedAccount ? (
      <AccountSelectorCreateAddressActionV2
        num={params.num}
        walletId={making.indexedAccount.walletId}
        networkId={linkedNetworkId}
        indexedAccountId={making.indexedAccount.id}
        deriveType={deriveType}
        onDone={() => setMaking(undefined)}
      />
    ) : null,
    // Whose row is at work.
    busy: making?.key ?? picking,
  };
}
export type IPlace = ReturnType<typeof usePlace>;
