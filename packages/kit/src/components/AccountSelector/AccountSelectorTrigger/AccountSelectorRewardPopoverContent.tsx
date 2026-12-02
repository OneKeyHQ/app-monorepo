import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { WalletAvatar } from '@onekeyhq/kit/src/components/WalletAvatar';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import { WalletDetails } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails';
import { useAccountSelectorWallets } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/WalletList/useAccountSelectorWallets';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

// The wallet row above the account list. Pressing it swaps the account list
// for the list of wallets to switch to; watching wallets are left out.
function RewardWalletSwitcher({
  num,
  walletListOpen,
  onWalletListOpenChange,
}: {
  num: number;
  walletListOpen: boolean;
  onWalletListOpenChange: (open: boolean) => void;
}) {
  const intl = useIntl();
  const actions = useAccountSelectorActions();
  const { selectedAccount } = useSelectedAccount({ num });
  const { walletsResult } = useAccountSelectorWallets();

  const wallets = useMemo(
    () =>
      (walletsResult?.wallets ?? []).filter(
        (wallet) => !accountUtils.isWatchingWallet({ walletId: wallet.id }),
      ),
    [walletsResult?.wallets],
  );

  useEffect(() => {
    if (
      walletsResult &&
      accountUtils.isWatchingWallet({ walletId: selectedAccount.focusedWallet })
    ) {
      void actions.current.updateSelectedAccountFocusedWallet({
        num,
        focusedWallet: wallets[0]?.id,
        reason: 'hideWatchingWallet',
      });
    }
  }, [actions, num, selectedAccount.focusedWallet, wallets, walletsResult]);

  if (walletsResult !== undefined && wallets.length === 0 && !walletListOpen) {
    return null;
  }

  const options = wallets.flatMap((wallet) => [
    wallet,
    ...(wallet.hiddenWallets ?? []),
    ...(wallet.botWallets ?? []),
  ]);

  if (walletListOpen) {
    return (
      <YStack flex={1} minHeight={0}>
        <Stack px="$5" pt="$3" pb="$2">
          <Button
            testID="reward-account-wallet-back"
            size="small"
            variant="tertiary"
            icon="ArrowLeftOutline"
            alignSelf="flex-start"
            onPress={() => onWalletListOpenChange(false)}
          >
            {intl.formatMessage({ id: ETranslations.global_wallet })}
          </Button>
        </Stack>
        <ScrollView flex={1}>
          {options.map((wallet) => (
            <ListItem
              key={wallet.id}
              testID={`reward-account-wallet-${wallet.id}`}
              title={wallet.name}
              titleProps={{ size: '$bodyMdMedium', numberOfLines: 1 }}
              renderAvatar={<WalletAvatar wallet={wallet} size="$6" />}
              onPress={async () => {
                await actions.current.updateSelectedAccountFocusedWallet({
                  num,
                  focusedWallet: wallet.id,
                  reason: 'userSelectWallet',
                });
                onWalletListOpenChange(false);
              }}
            >
              {wallet.id === selectedAccount.focusedWallet ? (
                <Icon name="CheckRadioSolid" size="$5" color="$iconActive" />
              ) : null}
            </ListItem>
          ))}
        </ScrollView>
      </YStack>
    );
  }

  const focusedWallet = options.find(
    (wallet) => wallet.id === selectedAccount.focusedWallet,
  );
  return (
    <Stack px="$5" pt="$3">
      <XStack
        testID="reward-account-wallet-trigger"
        role="button"
        onPress={() => onWalletListOpenChange(true)}
        alignSelf="flex-start"
        maxWidth="100%"
        alignItems="center"
        gap="$2"
        px="$1.5"
        py="$1.5"
        mx="$-1.5"
        borderRadius="$2"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ bg: '$bgActive' }}
        focusable
        focusVisibleStyle={{
          outlineWidth: 2,
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
        }}
      >
        <WalletAvatar wallet={focusedWallet} size="$5" />
        <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
          {focusedWallet?.name ??
            intl.formatMessage({ id: ETranslations.global_wallet })}
        </SizableText>
        <Icon name="ChevronDownSmallOutline" size="$4" color="$iconSubdued" />
      </XStack>
    </Stack>
  );
}

export default function AccountSelectorRewardPopoverContent({
  num,
  linkNetworkId,
  closePopover,
}: {
  num: number;
  linkNetworkId?: string;
  closePopover: () => void;
}) {
  const intl = useIntl();
  const actions = useAccountSelectorActions();
  const [walletListOpen, setWalletListOpen] = useState(false);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      const linkNetworkDeriveType = linkNetworkId
        ? await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: linkNetworkId,
          })
        : undefined;
      // Open on the wallet of the active account, as the full selector does.
      const activeWalletId = actions.current.getActiveAccount({ num }).wallet
        ?.id;
      if (activeWalletId) {
        await actions.current.updateSelectedAccountFocusedWallet({
          num,
          focusedWallet: activeWalletId,
          reason: 'openRewardAccountPopover',
        });
      }
      return { linkNetworkDeriveType };
    },
    [actions, linkNetworkId, num],
    {
      checkIsFocused: false,
      watchLoading: true,
      undefinedResultIfError: true,
    },
  );
  // The popover is not opened through the account selector route, so the
  // list gets here what that route would carry.
  const selectorParams = useMemo(
    () => ({
      linkNetwork: Boolean(linkNetworkId),
      linkNetworkId,
      linkNetworkDeriveType: result?.linkNetworkDeriveType,
      editable: false,
    }),
    [linkNetworkId, result?.linkNetworkDeriveType],
  );

  if (!result) {
    return (
      <YStack height={200} alignItems="center" justifyContent="center">
        {isLoading !== false ? (
          <Spinner />
        ) : (
          <Button
            testID="reward-account-popover-retry"
            onPress={() => void run()}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        )}
      </YStack>
    );
  }

  return (
    <YStack height={360} maxHeight="100%" minHeight={0}>
      <RewardWalletSwitcher
        num={num}
        walletListOpen={walletListOpen}
        onWalletListOpenChange={setWalletListOpen}
      />
      {walletListOpen ? null : (
        <WalletDetails
          num={num}
          variant="compact"
          selectorParams={selectorParams}
          onAccountSelected={closePopover}
        />
      )}
    </YStack>
  );
}
