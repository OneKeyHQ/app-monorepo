// PROTO(wide-sidebar) — opened from a site's bar when it is connected on more than one chain.
import { SizableText, YStack } from '@onekeyhq/components';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { DAppAccountListItem } from '../../views/DAppConnection/components/DAppAccountList';
import { ConnectedAccountSelectorMirror } from '../../views/Discovery/components/HeaderRightToolBar';
import { useShouldUpdateConnectedAccount } from '../../views/Discovery/hooks/useDAppNotifyChanges';

import { picking } from './picking';

// The accounts a site is connected with on several chains, each to be changed.
export function SitePanel({
  origin,
  host,
  accounts,
  refresh,
  close,
}: {
  origin: string;
  host: string;
  accounts: IConnectionAccountInfoWithNum[];
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { handleAccountInfoChanged } = useShouldUpdateConnectedAccount();
  return (
    <YStack p="$5" gap="$3">
      <SizableText size="$headingMd" numberOfLines={1}>
        {host}
      </SizableText>
      {accounts.map((account) => (
        <ConnectedAccountSelectorMirror
          key={account.num}
          origin={origin}
          account={account}
        >
          <DAppAccountListItem
            num={account.num}
            beforeShowTrigger={async () => {
              close();
              picking.start({ site: { origin, num: account.num } });
            }}
            handleAccountChanged={(accountChangedParams) =>
              handleAccountInfoChanged({
                origin,
                accountSelectorNum: account.num,
                prevAccountInfo: account,
                accountChangedParams,
                storageType: account.storageType,
                afterUpdate: () => void refresh(),
              })
            }
          />
        </ConnectedAccountSelectorMirror>
      ))}
    </YStack>
  );
}
