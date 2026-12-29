import { useIntl } from 'react-intl';

import { Button, Empty } from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import type { IVaultSettings } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { ITokenFiat } from '@onekeyhq/shared/types/token';

import { useAccountData } from '../../hooks/useAccountData';
import { useBlockExplorerNavigation } from '../../hooks/useBlockExplorerNavigation';
import { openExplorerAddressUrl } from '../../utils/explorerUtils';
import AddressTypeSelector from '../AddressTypeSelector/AddressTypeSelector';

// Whether there is a block explorer to send the account's history to. All
// Networks has one per network, and asks which.
export function hasHistoryExplorer(
  network: IServerNetwork | undefined,
  vaultSettings: IVaultSettings | undefined,
) {
  return !!network?.isAllNetworks || !vaultSettings?.hideBlockExplorer;
}

type IHistoryExplorerButtonProps = {
  walletId?: string;
  accountId?: string;
  networkId?: string;
  indexedAccountId?: string;
  isSingleAccount?: boolean;
  tokenMap?: Record<string, ITokenFiat>;
  // As the caller already reads them.
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
  vaultSettings: IVaultSettings | undefined;
  buttonProps?: IButtonProps;
};

// The way to the account's whole history on its block explorer. Where the
// history merges address types (BTC, LTC) it first asks which address.
export function HistoryExplorerButton({
  walletId,
  accountId,
  networkId,
  indexedAccountId,
  isSingleAccount,
  tokenMap,
  account,
  network,
  vaultSettings,
  buttonProps,
}: IHistoryExplorerButtonProps) {
  const intl = useIntl();
  const { requiresNetworkSelection, openExplorer } = useBlockExplorerNavigation(
    network,
    walletId,
  );
  const label = intl.formatMessage({ id: ETranslations.global_block_explorer });

  if (
    !isSingleAccount &&
    !accountUtils.isOthersWallet({ walletId: walletId ?? '' }) &&
    vaultSettings?.mergeDeriveAssetsEnabled
  ) {
    return (
      <AddressTypeSelector
        whenCollapsed="skip"
        walletId={walletId ?? ''}
        networkId={networkId ?? ''}
        indexedAccountId={indexedAccountId ?? account?.indexedAccountId ?? ''}
        renderSelectorTrigger={
          <Button
            size="medium"
            variant="secondary"
            onPress={() => {}}
            testID="empty-render-view-in-explorer-button-btn"
            {...buttonProps}
          >
            {label}
          </Button>
        }
        onSelect={async ({ account: a }) => {
          await openExplorerAddressUrl({
            networkId: network?.id,
            address: a?.address,
          });
        }}
        tokenMap={tokenMap}
        doubleConfirm
      />
    );
  }

  return (
    <Button
      testID="empty-btn"
      size="medium"
      variant="secondary"
      iconAfter={requiresNetworkSelection ? undefined : 'OpenOutline'}
      {...buttonProps}
      onPress={() =>
        openExplorer({
          accountId,
          indexedAccountId,
          networkId: account?.createAtNetwork ?? network?.id,
          address: account?.address,
        })
      }
    >
      {label}
    </Button>
  );
}

interface IEmptyHistoryProps {
  walletId?: string;
  accountId?: string;
  networkId?: string;
  indexedAccountId?: string;
  showViewInExplorer?: boolean;
  isSingleAccount?: boolean;
  tokenMap?: Record<string, ITokenFiat>;
}

const EXPLORER_BUTTON_PROPS: IButtonProps = { mt: '$6' };

function EmptyHistory({
  walletId,
  accountId,
  networkId,
  indexedAccountId,
  isSingleAccount,
  tokenMap,
  showViewInExplorer,
}: IEmptyHistoryProps) {
  const intl = useIntl();
  const { account, network, vaultSettings } = useAccountData({
    accountId,
    networkId,
  });

  return (
    <Empty
      h={platformEnv.isNativeAndroid ? 300 : undefined}
      testID="Wallet-No-History-Empty"
      illustration="BookPencil"
      title={intl.formatMessage({
        id: ETranslations.wallet_transaction_history_empty_message,
      })}
      description={intl.formatMessage({
        id: ETranslations.wallet_transactions_empty_desc,
      })}
      button={
        showViewInExplorer && hasHistoryExplorer(network, vaultSettings) ? (
          <HistoryExplorerButton
            walletId={walletId}
            accountId={accountId}
            networkId={networkId}
            indexedAccountId={indexedAccountId}
            isSingleAccount={isSingleAccount}
            tokenMap={tokenMap}
            account={account}
            network={network}
            vaultSettings={vaultSettings}
            buttonProps={EXPLORER_BUTTON_PROPS}
          />
        ) : null
      }
    />
  );
}

export { EmptyHistory };
