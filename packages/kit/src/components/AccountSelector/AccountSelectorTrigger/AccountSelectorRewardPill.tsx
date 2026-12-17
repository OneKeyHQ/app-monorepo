import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Button, SizableText, Stack, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { useShortcutsOnRouteFocused } from '../../../hooks/useShortcutsOnRouteFocused';
import { AccountAvatar } from '../../AccountAvatar';
import { useAccountSelectorTrigger } from '../hooks/useAccountSelectorTrigger';
import { AccountSelectorTestIDs } from '../testIDs';

const hitSlop = { top: 8, bottom: 8, left: 0, right: 0 };
const hoverStyle = { bg: '$bgStrongHover' } as const;
const pressStyle = { bg: '$bgStrongActive' } as const;
const focusVisibleStyle = {
  outlineWidth: 2,
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
} as const;

// The account pill of the Reward Center header: the avatar and name of the
// active account. Pressing it opens the full account selector, unless
// `onPress` takes the press over.
export function AccountSelectorRewardPill({
  num,
  linkNetworkId,
  onPress,
}: {
  num: number;
  linkNetworkId?: string;
  onPress?: () => void;
}) {
  const intl = useIntl();
  const {
    activeAccount: { account, dbAccount, indexedAccount, accountName, wallet },
    showAccountSelector,
  } = useAccountSelectorTrigger({
    num,
    linkNetworkId,
    linkNetwork: Boolean(linkNetworkId),
  });

  const handlePress = useCallback(() => {
    if (onPress) {
      onPress();
    } else {
      showAccountSelector();
    }
  }, [onPress, showAccountSelector]);

  useShortcutsOnRouteFocused(EShortcutEvents.AccountSelector, handlePress);

  // Same entry as the other account selector triggers show in dapp mode
  // while no wallet is connected.
  if (platformEnv.isWebDappMode && !wallet && !accountName) {
    return (
      <Button
        testID={AccountSelectorTestIDs.trigger}
        size="small"
        variant="primary"
        h="$8"
        shadowOpacity={0}
        elevation={0}
        hoverStyle={{
          opacity: 0.9,
        }}
        pressStyle={{
          opacity: 0.8,
        }}
        onPress={handlePress}
      >
        {intl.formatMessage({ id: ETranslations.global_connect })}
      </Button>
    );
  }

  return (
    <XStack
      testID={AccountSelectorTestIDs.trigger}
      role="button"
      alignItems="center"
      gap="$2"
      width="auto"
      maxWidth="100%"
      minHeight="$7"
      flexShrink={1}
      py="$1"
      px="$3"
      bg="$bgStrong"
      borderRadius="$full"
      hitSlop={hitSlop}
      cursor="pointer"
      hoverStyle={hoverStyle}
      pressStyle={pressStyle}
      focusable
      focusVisibleStyle={focusVisibleStyle}
      onPress={handlePress}
      userSelect="none"
    >
      <AccountAvatar
        size="$4"
        borderRadius="$1"
        indexedAccount={indexedAccount}
        account={account}
        dbAccount={dbAccount}
      />
      <Stack flexDirection="row" flexShrink={1}>
        <SizableText
          size="$bodySmMedium"
          color="$text"
          $gtXl={{
            maxWidth: '56',
          }}
          numberOfLines={1}
          flexShrink={1}
          maxWidth="$40"
          testID={AccountSelectorTestIDs.triggerAccountName}
        >
          {accountName || intl.formatMessage({ id: ETranslations.no_account })}
        </SizableText>
      </Stack>
    </XStack>
  );
}
