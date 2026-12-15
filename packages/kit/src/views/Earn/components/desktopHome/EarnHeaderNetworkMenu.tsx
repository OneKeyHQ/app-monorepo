import { useCallback, useEffect, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { buildKeyboardPressProps } from './earnDesktopPressable';
import { EarnHeaderPickCell } from './EarnHeaderPick';

export type IEarnHeaderNetworkMenuItem = {
  id: string;
  name: string;
  logoURI: string;
};

const MENU_WIDTH = 264;

// One network in the menu, a row of the selectors' network column: its
// logo, its name, and the check on the one in use
function NetworkMenuRow({
  testID,
  name,
  logoURI,
  isAllNetworks,
  isSelected,
  onPress,
  desktopEarn,
}: {
  testID: string;
  name: string;
  logoURI?: string;
  isAllNetworks?: boolean;
  isSelected: boolean;
  onPress: () => void;
  desktopEarn?: boolean;
}) {
  return (
    <XStack
      testID={testID}
      role="button"
      aria-pressed={isSelected}
      ai="center"
      // The network menu's own measures (D201): the logo 10 px from the
      // name, the rows 6 px inside the menu
      gap="$2.5"
      h={44}
      pl="$2"
      pr="$2"
      borderRadius="$2"
      borderCurve="continuous"
      userSelect="none"
      cursor="pointer"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={onPress}
      {...buildKeyboardPressProps(onPress)}
    >
      <NetworkAvatarBase
        logoURI={logoURI ?? ''}
        isAllNetworks={isAllNetworks}
        size="$6"
      />
      <SizableText size="$bodyMdMedium" flex={1} minWidth={0} numberOfLines={1}>
        {name}
      </SizableText>
      <XStack ai="center" flexShrink={0}>
        {/* The check's place is kept, so every name has the same room */}
        {isSelected ? (
          <Icon
            testID={`${testID}-check`}
            name="CheckLargeOutline"
            size={desktopEarn ? '$5' : '$4'}
            color="$iconActive"
            flexShrink={0}
          />
        ) : (
          <Stack
            testID={`${testID}-check-placeholder`}
            w={desktopEarn ? '$5' : '$4'}
            h={desktopEarn ? '$5' : '$4'}
            flexShrink={0}
          />
        )}
      </XStack>
    </XStack>
  );
}

/**
 * The Earn and Loans windows' network field, and the menu under it: every
 * network, then each network the pick is on. A press there changes where,
 * and nothing else: what is picked stays, and no token list opens (11-11)
 */
export function EarnHeaderNetworkMenu({
  testID,
  selectedId,
  selected,
  networks,
  onSelect,
  showLabel = true,
  desktopEarn = false,
  disabled = false,
  locked = false,
}: {
  testID: string;
  /** Nothing to pick: dimmed */
  disabled?: boolean;
  /** While a form runs: it keeps its look and opens nothing (LOANS-17) */
  locked?: boolean;
  // None, every network
  selectedId?: string;
  // The network in use where the list doesn't name it (yet)
  selected?: { name?: string; logoURI?: string };
  networks: IEarnHeaderNetworkMenuItem[];
  onSelect: (networkId?: string) => void;
  showLabel?: boolean;
  desktopEarn?: boolean;
}) {
  const intl = useIntl();
  const [isOpen, setIsOpen] = useState(false);
  const isInert = disabled || locked;
  useEffect(() => {
    if (isInert) setIsOpen(false);
  }, [isInert]);
  const open = useCallback(() => {
    if (!isInert) setIsOpen(true);
  }, [isInert]);
  const pick = useCallback(
    (networkId?: string) => {
      setIsOpen(false);
      if (!isInert && networkId !== selectedId) {
        onSelect(networkId);
      }
    },
    [isInert, onSelect, selectedId],
  );
  const label = intl.formatMessage({ id: ETranslations.global_network });
  const allNetworksName = intl.formatMessage({
    id: ETranslations.global_all_networks,
  });
  const current = networks.find((item) => item.id === selectedId);
  return (
    <Popover
      title={label}
      open={!isInert && isOpen}
      onOpenChange={isInert ? undefined : setIsOpen}
      placement="bottom-start"
      floatingPanelProps={{ width: MENU_WIDTH }}
      renderTrigger={
        <EarnHeaderPickCell
          testID={testID}
          disabled={disabled}
          locked={locked}
          label={label}
          showLabel={showLabel}
          logo={
            <NetworkAvatarBase
              logoURI={current?.logoURI ?? selected?.logoURI ?? ''}
              isAllNetworks={!selectedId}
              size="$5"
            />
          }
          value={
            selectedId
              ? (current?.name ?? selected?.name ?? '')
              : allNetworksName
          }
          onPress={open}
        />
      }
      renderContent={
        // 6 px around the rows, as D201 draws the menu
        <YStack testID={`${testID}-menu`} p="$1.5">
          <NetworkMenuRow
            testID={`${testID}-menu-all`}
            name={allNetworksName}
            isAllNetworks
            isSelected={!selectedId}
            onPress={() => pick(undefined)}
            desktopEarn={desktopEarn}
          />
          {networks.map((item) => (
            <NetworkMenuRow
              key={item.id}
              testID={`${testID}-menu-${item.id}`}
              name={item.name}
              logoURI={item.logoURI}
              isSelected={item.id === selectedId}
              onPress={() => pick(item.id)}
              desktopEarn={desktopEarn}
            />
          ))}
        </YStack>
      }
    />
  );
}
