// Opened from a site's address when it is connected on more than one chain.
import { StyleSheet } from 'react-native';

import { Divider, SizableText, YGroup, YStack } from '@onekeyhq/components';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { NetworkSelectorTriggerDappConnection } from '../../../components/AccountSelector';
import { AccountSelectorTriggerDappConnectionCmp } from '../../../components/AccountSelector/AccountSelectorTrigger/AccountSelectorTriggerDApp';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { ConnectedAccountSelectorMirror } from '../components/HeaderRightToolBar';

type IListProps = {
  origin: string;
  accounts: IConnectionAccountInfoWithNum[];
  close: () => void;
  // Another account is to be picked for this one of them.
  onPick: (account: IConnectionAccountInfoWithNum) => void;
};

function Row({
  num,
  close,
  onPick,
}: {
  num: number;
  close: () => void;
  onPick: () => void;
}) {
  const {
    activeAccount: { ready, account, wallet, indexedAccount },
  } = useActiveAccount({ num });
  return (
    <YGroup
      bg="$bg"
      borderRadius="$3"
      borderColor="$borderSubdued"
      borderWidth={StyleSheet.hairlineWidth}
      separator={<Divider />}
    >
      <YGroup.Item>
        <NetworkSelectorTriggerDappConnection
          num={num}
          beforeShowTrigger={async () => close()}
        />
      </YGroup.Item>
      <YGroup.Item>
        <AccountSelectorTriggerDappConnectionCmp
          account={account}
          wallet={wallet}
          indexedAccount={indexedAccount}
          isLoading={!ready}
          triggerDisabled={!ready}
          handlePress={() => {
            close();
            onPick();
          }}
        />
      </YGroup.Item>
    </YGroup>
  );
}

// The accounts a site is connected with on several chains, each to be changed. What is picked is written back by the bar
// (SiteAccounts.tsx), as this is gone by then.
export function SiteAccountList({
  origin,
  accounts,
  close,
  onPick,
}: IListProps) {
  return (
    <YStack gap="$3">
      {accounts.map((account) => (
        <ConnectedAccountSelectorMirror
          key={account.num}
          origin={origin}
          account={account}
        >
          <Row num={account.num} close={close} onPick={() => onPick(account)} />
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
