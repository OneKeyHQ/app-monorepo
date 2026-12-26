// Opened from a site's address when it is connected on more than one chain.
import { SizableText, YStack } from '@onekeyhq/components';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { DAppAccountListItem } from '../../DAppConnection/components/DAppAccountList';
import { ConnectedAccountSelectorMirror } from '../components/HeaderRightToolBar';

type IListProps = {
  origin: string;
  accounts: IConnectionAccountInfoWithNum[];
  close: () => void;
};

// The accounts a site is connected with on several chains, each to be changed. What is picked is written back by the bar
// (SiteAccounts.tsx), as this is gone by then.
export function SiteAccountList({ origin, accounts, close }: IListProps) {
  return (
    <YStack gap="$3">
      {accounts.map((account) => (
        <ConnectedAccountSelectorMirror
          key={account.num}
          origin={origin}
          account={account}
        >
          <DAppAccountListItem
            num={account.num}
            beforeShowTrigger={async () => close()}
          />
        </ConnectedAccountSelectorMirror>
      ))}
    </YStack>
  );
}

export function SitePanel({ host, ...props }: IListProps & { host: string }) {
  return (
    <YStack p="$5" gap="$3">
      <SizableText size="$headingMd" numberOfLines={1}>
        {host}
      </SizableText>
      <SiteAccountList {...props} />
    </YStack>
  );
}
