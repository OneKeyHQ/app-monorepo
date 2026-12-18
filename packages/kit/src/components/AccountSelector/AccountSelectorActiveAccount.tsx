import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type {
  IIconButtonProps,
  IPageNavigationProp,
} from '@onekeyhq/components';
import {
  Icon,
  IconButton,
  NATIVE_HIT_SLOP,
  SizableText,
  Tooltip,
  XStack,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAllNetworkCopyAddressHandler } from '@onekeyhq/kit/src/views/WalletAddress/hooks/useAllNetworkCopyAddressHandler';
import { ALL_NETWORK_ACCOUNT_MOCK_ADDRESS } from '@onekeyhq/shared/src/consts/addresses';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalReceiveParamList } from '@onekeyhq/shared/src/routes';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useBotWalletDeactivatedStatus } from '../../hooks/useBotWalletDeactivatedStatus';
import { useCopyAddressWithDeriveType } from '../../hooks/useCopyAccountAddress';
import { useShortcutsOnRouteFocused } from '../../hooks/useShortcutsOnRouteFocused';
import {
  useActiveAccount,
  useSelectedAccount,
} from '../../states/jotai/contexts/accountSelector';
import { showBotWalletDisabledToast } from '../../utils/botWalletDisabledToast';
import { shouldBlockBotWalletCopyAddress } from '../../utils/botWalletStatusUtils';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '../LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';

import {
  DESKTOP_HEADER_TRIGGER_PROPS,
  DesktopHeaderHitArea,
  handleDesktopHeaderKeyDown,
} from './AccountSelectorTrigger/AccountSelectorTriggerBase';
import { LazyAccountSelectorCreateAddressButton } from './LazyAccountSelectorCreateAddressButton';
import { AccountSelectorTestIDs } from './testIDs';

// Desktop header copy: the same 32 hover shape and 40 tall reach as the
// account and network triggers, reachable by keyboard and named for screen
// readers.
function DesktopHeaderCopyButton({
  onPress,
  disabled,
}: {
  onPress: () => void;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_copy_address });
  return (
    <Tooltip
      shortcutKey={EShortcutEvents.CopyAddressOrUrl}
      renderContent={label}
      placement="bottom"
      renderTrigger={
        <XStack
          testID={AccountSelectorTestIDs.copyAddressButton}
          {...DESKTOP_HEADER_TRIGGER_PROPS}
          p="$1.5"
          m="$-1.5"
          aria-label={label}
          hoverStyle={{ bg: disabled ? '$transparent' : '$bgHover' }}
          pressStyle={{ bg: disabled ? '$transparent' : '$bgActive' }}
          opacity={disabled ? 0.5 : 1}
          userSelect="none"
          onPress={onPress}
          onKeyDown={(event: { key: string; preventDefault: () => void }) =>
            handleDesktopHeaderKeyDown(event, onPress)
          }
        >
          <DesktopHeaderHitArea />
          <Icon size="$5" name="Copy3Outline" color="$iconSubdued" />
        </XStack>
      }
    />
  );
}

const AllNetworkAccountSelector = ({
  num,
  showCopyButton,
  desktopHeader,
}: {
  num: number;
  showCopyButton: boolean;
  desktopHeader?: boolean;
}) => {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num });

  const { isAllNetworkEnabled, handleAllNetworkCopyAddress } =
    useAllNetworkCopyAddressHandler({
      activeAccount,
    });
  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId: activeAccount?.wallet?.id,
    });
  const isCopyDisabled = shouldBlockBotWalletCopyAddress({
    isBotWallet,
    isBotWalletDeactivated,
  });
  const handleCopyAddress = useCallback(async () => {
    if (isCopyDisabled) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('copyAddress', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('copyAddress');
      }
      return;
    }

    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: activeAccount?.wallet?.id,
        accountId: activeAccount?.dbAccount?.id ?? activeAccount?.account?.id,
      })
    ) {
      return;
    }

    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: activeAccount?.wallet?.id ?? '',
      })
    ) {
      return;
    }
    await handleAllNetworkCopyAddress(true);
  }, [
    activeAccount?.account?.id,
    activeAccount?.dbAccount?.id,
    activeAccount?.wallet?.id,
    handleAllNetworkCopyAddress,
    isCopyDisabled,
    isKeylessSunsetWallet,
  ]);

  if (!isAllNetworkEnabled) {
    return null;
  }

  if (showCopyButton && desktopHeader) {
    return (
      <DesktopHeaderCopyButton
        onPress={() => {
          void handleCopyAddress();
        }}
        disabled={isCopyDisabled}
      />
    );
  }

  const copyLabel = intl.formatMessage({
    id: ETranslations.global_copy_address,
  });
  return showCopyButton ? (
    <Tooltip
      shortcutKey={EShortcutEvents.CopyAddressOrUrl}
      renderContent={copyLabel}
      placement="bottom"
      renderTrigger={
        <XStack
          testID={AccountSelectorTestIDs.copyAddressButton}
          role="button"
          aria-label={copyLabel}
          // `focusable` gives no tab stop on web, so the button takes one and
          // presses on Enter or Space.
          {...(!platformEnv.isNative && {
            tabIndex: 0,
            onKeyDown: (event: { key: string; preventDefault: () => void }) =>
              handleDesktopHeaderKeyDown(event, () => {
                void handleCopyAddress();
              }),
          })}
          gap="$2"
          p="$1"
          m="$-1"
          borderRadius="$2"
          hoverStyle={{
            bg: isCopyDisabled ? '$transparent' : '$bgHover',
          }}
          pressStyle={{
            bg: isCopyDisabled ? '$transparent' : '$bgActive',
          }}
          opacity={isCopyDisabled ? 0.5 : 1}
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: 0,
          }}
          hitSlop={{
            right: 8,
            bottom: 8,
            top: 8,
          }}
          userSelect="none"
          onPress={handleCopyAddress}
        >
          <Icon size="$5" name="Copy3Outline" color="$iconSubdued" />
        </XStack>
      }
    />
  ) : null;

  // const visible = isFirstVisit && isFocus;
  // console.log('AllNetworkAccountSelector____visible', visible);
  // return (
  //   <SpotlightView
  //     visible={visible}
  //     content={
  //       <SizableText size="$bodyMd">
  //         {intl.formatMessage({
  //           id: ETranslations.spotlight_enable_network_message,
  //         })}
  //       </SizableText>
  //     }
  //     onConfirm={tourVisited}
  //   >
  //     <IconButton
  //       title={intl.formatMessage({ id: ETranslations.global_copy_address })}
  //       variant="tertiary"
  //       icon="Copy3Outline"
  //       size="small"
  //       onPress={handleWalletAddress}
  //     />
  //   </SpotlightView>
  // );
};

function CopyButton({
  onPress,
  visible,
  disabled,
}: {
  onPress: IIconButtonProps['onPress'];
  visible: boolean;
  disabled?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_copy_address });
  return visible ? (
    <IconButton
      testID={AccountSelectorTestIDs.copyAddressButton}
      title={label}
      // The tooltip only shows on hover; screen readers need the name.
      aria-label={label}
      icon="Copy3Outline"
      size="small"
      variant="tertiary"
      disabled={disabled}
      allowPressWhenDisabled={disabled}
      // Without it IconButton swallows every key on web, Tab included, and
      // keyboard focus stops here.
      hotKey
      onPress={onPress}
    />
  ) : null;
}

export function AccountSelectorActiveAccountHome({
  num,
  showAccountAddress = true,
  showCopyButton = false,
  showCreateAddressButton = true,
  showNoAddressTip = true,
  desktopHeader = false,
}: {
  num: number;
  showAccountAddress?: boolean;
  showCopyButton?: boolean;
  showCreateAddressButton?: boolean;
  showNoAddressTip?: boolean;
  desktopHeader?: boolean;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num });
  const copyAddressWithDeriveType = useCopyAddressWithDeriveType();
  const {
    account,
    wallet,
    network,
    indexedAccount,
    vaultSettings,
    deriveInfoItems,
  } = activeAccount;

  const { selectedAccount } = useSelectedAccount({ num });
  const { isAllNetworkEnabled, handleAllNetworkCopyAddress } =
    useAllNetworkCopyAddressHandler({
      activeAccount,
    });
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalReceiveParamList>>();

  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId: wallet?.id,
    });
  const isCopyDisabled = shouldBlockBotWalletCopyAddress({
    isBotWallet,
    isBotWalletDeactivated,
  });
  const handleAllNetworkCopyAddressOnPress = useCallback(async () => {
    if (isCopyDisabled) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('copyAddress', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('copyAddress');
      }
      return;
    }
    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: wallet?.id,
        accountId: activeAccount?.dbAccount?.id ?? account?.id,
      })
    ) {
      return;
    }
    await handleAllNetworkCopyAddress();
  }, [
    account?.id,
    activeAccount?.dbAccount?.id,
    handleAllNetworkCopyAddress,
    isCopyDisabled,
    isKeylessSunsetWallet,
    wallet?.id,
  ]);

  const logActiveAccount = useCallback(() => {
    defaultLogger.accountSelector.perf.trace('activeAccountInteraction', {
      hasAccount: Boolean(activeAccount?.account),
      hasAddressDetail: Boolean(activeAccount?.account?.addressDetail),
      hasIndexedAccount: Boolean(activeAccount?.indexedAccount),
      hasWallet: Boolean(activeAccount?.wallet),
      num,
    });
  }, [activeAccount, num]);

  const handleAddressOnPress = useCallback(async () => {
    if (!account?.address || !network || !wallet) {
      return;
    }

    if (
      shouldBlockBotWalletCopyAddress({
        isBotWallet,
        isBotWalletDeactivated,
      })
    ) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('copyAddress', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('copyAddress');
      }
      return;
    }

    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: wallet.id,
        accountId: activeAccount?.dbAccount?.id ?? account.id,
      })
    ) {
      return;
    }

    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: wallet.id,
      })
    ) {
      return;
    }

    if (
      wallet?.id &&
      (accountUtils.isHwWallet({
        walletId: wallet?.id,
      }) ||
        accountUtils.isQrWallet({
          walletId: wallet?.id,
        }))
    ) {
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          networkId: network.id,
          accountId: account.id,
          walletId: wallet.id,
          source: 'accountSelector',
        },
      });
    } else if (
      vaultSettings?.mergeDeriveAssetsEnabled &&
      accountUtils.isHdWallet({ walletId: wallet?.id ?? '' })
    ) {
      const defaultDeriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: network?.id ?? '',
        });

      const { accounts } =
        await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts({
          indexedAccountIds: [indexedAccount?.id ?? ''],
          networkId: network?.id ?? '',
          deriveType: defaultDeriveType,
        });

      copyAddressWithDeriveType({
        address: accounts?.[0]?.address || '',
        deriveInfo: deriveInfoItems.find(
          (item) => item.value === defaultDeriveType,
        )?.item,
        networkName: network?.name,
      });
    } else {
      let networkName = network?.name;
      if (
        network?.isAllNetworks &&
        accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
        account?.createAtNetwork
      ) {
        const createAtNetwork =
          await backgroundApiProxy.serviceNetwork.getNetworkSafe({
            networkId: account.createAtNetwork,
          });
        networkName = createAtNetwork?.shortname ?? networkName;
      }

      copyAddressWithDeriveType({
        address: account.address,
        networkName,
      });
    }
    logActiveAccount();
  }, [
    account?.address,
    account?.createAtNetwork,
    account?.id,
    activeAccount?.dbAccount?.id,
    copyAddressWithDeriveType,
    deriveInfoItems,
    indexedAccount?.id,
    logActiveAccount,
    navigation,
    network,
    vaultSettings?.mergeDeriveAssetsEnabled,
    wallet,
    isBotWallet,
    isBotWalletDeactivated,
    isKeylessSunsetWallet,
  ]);

  useShortcutsOnRouteFocused(
    EShortcutEvents.CopyAddressOrUrl,
    account?.address === ALL_NETWORK_ACCOUNT_MOCK_ADDRESS
      ? handleAllNetworkCopyAddressOnPress
      : handleAddressOnPress,
  );

  if (isAllNetworkEnabled) {
    return (
      <AllNetworkAccountSelector
        num={num}
        showCopyButton={showCopyButton}
        desktopHeader={desktopHeader}
      />
    );
  }

  if (accountUtils.isAllNetworkMockAddress({ address: account?.address })) {
    return null;
  }

  // show address if account has an address
  if (account?.address) {
    if (showAccountAddress) {
      return (
        <Tooltip
          shortcutKey={EShortcutEvents.CopyAddressOrUrl}
          renderContent={intl.formatMessage({
            id: ETranslations.global_copy_address,
          })}
          placement="top"
          renderTrigger={
            <XStack
              alignItems="center"
              onPress={handleAddressOnPress}
              opacity={isCopyDisabled ? 0.5 : 1}
              py="$1"
              px="$2"
              my="$-1"
              mx="$-2"
              borderRadius="$2"
              hoverStyle={{
                bg: isCopyDisabled ? '$transparent' : '$bgHover',
              }}
              pressStyle={{
                bg: isCopyDisabled ? '$transparent' : '$bgActive',
              }}
              focusable
              focusVisibleStyle={{
                outlineWidth: 2,
                outlineColor: '$focusRing',
                outlineStyle: 'solid',
              }}
              hitSlop={NATIVE_HIT_SLOP}
              userSelect="none"
              testID={AccountSelectorTestIDs.address}
            >
              {platformEnv.isE2E ? (
                <SizableText
                  testID={AccountSelectorTestIDs.addressText}
                  size="$bodyMd"
                  width={200}
                >
                  {account?.address}
                </SizableText>
              ) : (
                <SizableText
                  testID={AccountSelectorTestIDs.addressText}
                  size="$bodyMd"
                >
                  {accountUtils.shortenAddress({ address: account?.address })}
                </SizableText>
              )}
            </XStack>
          }
        />
      );
    }

    if (showCopyButton && desktopHeader) {
      return (
        <DesktopHeaderCopyButton
          onPress={() => {
            void handleAddressOnPress();
          }}
          disabled={isCopyDisabled}
        />
      );
    }

    return (
      <CopyButton
        onPress={handleAddressOnPress}
        visible={showCopyButton}
        disabled={isCopyDisabled}
      />
    );
  }

  // show nothing if account exists, but has not an address
  if (account || !activeAccount?.ready) {
    return null;
  }

  if (activeAccount.canCreateAddress && showCreateAddressButton) {
    // show create button if account not exists
    return (
      <LazyAccountSelectorCreateAddressButton
        // autoCreateAddress // use EmptyAccount autoCreateAddress instead
        num={num}
        account={selectedAccount}
        onPressLog={logActiveAccount}
      />
    );
  }

  if (
    !account &&
    selectedAccount.othersWalletAccountId &&
    !selectedAccount.indexedAccountId
  ) {
    return (
      <XStack onPress={() => logActiveAccount()}>
        <SizableText size="$bodyMd" color="$textCaution">
          {intl.formatMessage({ id: ETranslations.global_network_not_matched })}
        </SizableText>
      </XStack>
    );
  }

  return showNoAddressTip ? (
    <XStack onPress={() => logActiveAccount()}>
      <SizableText size="$bodyMd" color="$textCaution">
        {intl.formatMessage({ id: ETranslations.wallet_no_address })}
      </SizableText>
    </XStack>
  ) : null;
}
