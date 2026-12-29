import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ButtonFrame,
  Icon,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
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

  const walletGroups = wallets.map(
    (wallet) =>
      [
        wallet,
        ...(wallet.hiddenWallets ?? []),
        ...(wallet.botWallets ?? []),
      ] as const,
  );

  const focusedWallet = walletGroups
    .flat()
    .find((wallet) => wallet.id === selectedAccount.focusedWallet);
  const header = (
    <Stack px="$5" pt="$3">
      <ButtonFrame
        testID={
          walletListOpen
            ? 'reward-account-wallet-back'
            : 'reward-account-wallet-trigger'
        }
        aria-label={
          walletListOpen
            ? intl.formatMessage({ id: ETranslations.global_back })
            : undefined
        }
        onPress={() => onWalletListOpenChange(!walletListOpen)}
        alignSelf="flex-start"
        maxWidth="100%"
        justifyContent="flex-start"
        bg="$transparent"
        borderWidth={0}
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
        {walletListOpen ? (
          <Icon name="ArrowLeftOutline" size="$5" color="$iconSubdued" />
        ) : (
          <WalletAvatar wallet={focusedWallet} size="$5" />
        )}
        <SizableText
          size="$bodyMdMedium"
          numberOfLines={1}
          maxWidth="$40"
          flexShrink={1}
        >
          {walletListOpen || !focusedWallet?.name
            ? intl.formatMessage({ id: ETranslations.global_wallet })
            : focusedWallet.name}
        </SizableText>
        {walletListOpen ? null : (
          <Icon name="ChevronDownSmallOutline" size="$4" color="$iconSubdued" />
        )}
      </ButtonFrame>
    </Stack>
  );

  if (!walletListOpen) {
    return header;
  }

  return (
    <YStack maxHeight={360} flexShrink={1} minHeight={0}>
      {header}
      <ScrollView
        flexGrow={0}
        flexShrink={1}
        contentContainerStyle={{ pb: '$2' }}
      >
        {walletGroups.map((group) => {
          const rows = group.map((wallet, index) => (
            <ListItem
              key={wallet.id}
              testID={`reward-account-wallet-${wallet.id}`}
              childrenBefore={
                index > 0 ? (
                  <Stack
                    width="$6"
                    position="relative"
                    insetInlineStart="$3"
                    alignItems="center"
                    aria-hidden
                  >
                    <Icon
                      name="CornerDownRightOutline"
                      size="$4"
                      color="$iconSubdued"
                    />
                  </Stack>
                ) : undefined
              }
              title={wallet.name}
              titleProps={{
                size: '$bodyMdMedium',
                numberOfLines: 1,
                maxWidth: '$40',
              }}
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
          ));
          const [parent] = group;
          return group.length === 1 ? (
            rows[0]
          ) : (
            <YStack key={parent.id} role="group" aria-label={parent.name}>
              {rows}
            </YStack>
          );
        })}
      </ScrollView>
    </YStack>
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
    <YStack
      height={walletListOpen ? undefined : 360}
      maxHeight="100%"
      minHeight={0}
    >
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
