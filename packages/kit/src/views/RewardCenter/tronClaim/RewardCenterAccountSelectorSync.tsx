import { type ReactNode, useEffect, useState } from 'react';

import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useAccountSelectorActions } from '../../../states/jotai/contexts/accountSelector/actions';

import type { IRewardCenterParams } from './types';

// Moves the view's own account selector onto the account an entry was opened
// for, before anything below it renders.
export function RewardCenterAccountSelectorSync({
  children,
  renderLoading,
  params: { accountId, networkId, walletId, showAccountSelector = true },
}: {
  children: ReactNode;
  renderLoading?: () => ReactNode;
  params: IRewardCenterParams;
}) {
  const actions = useAccountSelectorActions();
  const [isReady, setIsReady] = useState(!showAccountSelector);
  const targetWalletId =
    walletId ||
    (accountId
      ? accountUtils.getWalletIdFromAccountId({
          accountId,
        })
      : undefined);

  useEffect(() => {
    let cancelled = false;

    const syncAccountSelector = async () => {
      if (!showAccountSelector || !accountId || !networkId) {
        setIsReady(true);
        return;
      }

      setIsReady(false);
      try {
        const [initAccount, initWallet] = await Promise.all([
          backgroundApiProxy.serviceAccount.getAccount({
            accountId,
            networkId,
          }),
          targetWalletId
            ? backgroundApiProxy.serviceAccount.getWallet({
                walletId: targetWalletId,
              })
            : undefined,
        ]);

        if (cancelled) {
          return;
        }

        await actions.current.waitForAutoSelectUnlock();
        if (cancelled) {
          return;
        }

        let confirmed = true;
        if (
          accountUtils.isOthersAccount({
            accountId,
          })
        ) {
          confirmed = await actions.current.confirmAccountSelect({
            num: 0,
            indexedAccount: undefined,
            othersWalletAccount: initAccount,
            entry: 'rewardCenter:othersWallet',
            forceSelectToNetworkId: networkId,
          });
        } else if (initWallet) {
          const indexedAccount =
            await backgroundApiProxy.serviceAccount.getIndexedAccountByAccount({
              account: initAccount,
            });
          if (cancelled) {
            return;
          }
          confirmed = await actions.current.confirmAccountSelect({
            num: 0,
            indexedAccount,
            othersWalletAccount: undefined,
            forceSelectToNetworkId: networkId,
          });
        }

        if (cancelled || !confirmed) {
          return;
        }

        if (targetWalletId) {
          await actions.current.updateSelectedAccountFocusedWallet({
            num: 0,
            focusedWallet: targetWalletId,
          });
        }

        if (cancelled) {
          return;
        }

        const selectedAccount = actions.current.getSelectedAccount({
          num: 0,
        });
        await actions.current.reloadActiveAccountInfo({
          num: 0,
          selectedAccount,
        });
      } catch (_error) {
        // ignore account selector sync errors and let the page render fallback states
      } finally {
        if (!cancelled) {
          setIsReady(true);
        }
      }
    };

    void syncAccountSelector();

    return () => {
      cancelled = true;
    };
  }, [accountId, actions, networkId, showAccountSelector, targetWalletId]);

  if (!isReady) {
    return renderLoading?.() ?? null;
  }

  return children;
}
