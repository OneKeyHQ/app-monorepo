import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Image,
  Popover,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { isEarnDesktopDesignPlatform } from '../hooks/useEarnLayout';

import { buildKeyboardPressProps } from './desktopHome/earnDesktopPressable';
import { getQuickNetworkIds } from './networkFilter.utils';

// Market's network list stops growing here; the popover scrolls the rest
const LIST_MAX_HEIGHT = 420;
const MENU_WIDTH = 240;

function PillSegment({
  testID,
  label,
  isSelected,
  selectedBg,
  selectedHoverBg,
  onPress,
  children,
  ...rest
}: {
  testID: string;
  label: string;
  isSelected: boolean;
  selectedBg: '$bgActive' | '$neutral6';
  /** A pick that a press takes back answers the pointer too */
  selectedHoverBg?: '$neutral7';
  onPress: () => void;
  children: ReactNode;
} & Pick<IStackProps, 'p' | 'px' | 'py'>) {
  let hoverStyle: IStackProps['hoverStyle'] = { bg: '$bgStrongHover' };
  if (isSelected) {
    hoverStyle = selectedHoverBg ? { bg: selectedHoverBg } : undefined;
  }
  return (
    <Stack
      testID={testID}
      role="button"
      aria-label={label}
      aria-pressed={isSelected}
      borderRadius="$full"
      bg={isSelected ? selectedBg : '$transparent'}
      hoverStyle={hoverStyle}
      pressStyle={isSelected ? undefined : { bg: '$bgStrongActive' }}
      cursor="pointer"
      userSelect="none"
      onPress={onPress}
      {...buildKeyboardPressProps(onPress)}
      {...rest}
    >
      {children}
    </Stack>
  );
}

// A picked row's tick, or a blank as wide, so every row keeps a uniform trailing slot
function NetworkOptionCheck({ isSelected }: { isSelected: boolean }) {
  const isDesktopDesign = isEarnDesktopDesignPlatform();
  return isSelected ? (
    <ListItem.CheckMark
      {...(isDesktopDesign ? { w: '$6', ml: '$-1' } : undefined)}
    />
  ) : (
    <Stack
      w={isDesktopDesign ? '$6' : '$5'}
      ml={isDesktopDesign ? '$-1' : undefined}
    />
  );
}

/**
 * The desktop network filter, drawn as Market's network selector: "All", the
 * networks with the most items as icons, and the full list behind a chevron.
 * Like Market it picks all networks or one (D136, D384): an icon or a row
 * picks its network in place of the one picked, the picked one pressed again
 * goes back to All, and the control closes the list on every pick
 */
function NetworkFilterPill({
  testID = 'earn-network-pill',
  networks,
  selectedNetworkIds,
  isOpen,
  onOpenChange,
  onSelect,
  onReset,
}: {
  testID?: string;
  /** Every network on offer, the most items first */
  networks: IServerNetwork[];
  /** The network picked, or none for all of them */
  selectedNetworkIds: string[];
  networkAssetCounts?: Record<string, number>;
  /** Kept for caller compatibility; counts are intentionally omitted in the menu */
  countLabel?: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Picks the network, or goes back to All when it is the one picked */
  onSelect: (networkId: string) => void;
  onReset: () => void;
}) {
  const intl = useIntl();
  const isDesktopDesign = isEarnDesktopDesignPlatform();
  const isAllSelected = selectedNetworkIds.length === 0;
  const allNetworksLabel = intl.formatMessage({
    id: ETranslations.global_all_networks,
  });
  const selectNetworkLabel = intl.formatMessage({
    id: ETranslations.global_select_network,
  });

  const quickNetworks = useMemo(() => {
    const byId = new Map(networks.map((network) => [network.id, network]));
    return getQuickNetworkIds({
      orderedIds: networks.map((network) => network.id),
      selectedIds: selectedNetworkIds,
    })
      .map((networkId) => byId.get(networkId))
      .filter((network): network is IServerNetwork => Boolean(network));
  }, [networks, selectedNetworkIds]);

  const list = (
    <YStack
      py="$1.5"
      {...(isDesktopDesign
        ? { role: 'radiogroup' as const, 'aria-label': selectNetworkLabel }
        : undefined)}
    >
      <ListItem
        testID={`${testID}-option-all`}
        h={40}
        mx="$1.5"
        px="$2.5"
        gap="$2.5"
        borderRadius="$2"
        renderAvatar={
          <NetworkAvatarBase
            // Drawn as the all-networks glyph; no logo to load
            logoURI=""
            isAllNetworks
            allNetworksIconProps={{ color: '$iconActive' }}
            size="$6"
          />
        }
        title={allNetworksLabel}
        titleProps={{ size: '$bodyMdMedium' }}
        onPress={onReset}
        {...(isDesktopDesign
          ? {
              role: 'radio' as const,
              'aria-checked': isAllSelected,
              ...buildKeyboardPressProps(onReset),
            }
          : undefined)}
      >
        <NetworkOptionCheck isSelected={isAllSelected} />
      </ListItem>
      {networks.map((network) => {
        const isSelected = selectedNetworkIds.includes(network.id);
        const selectNetwork = () => onSelect(network.id);
        return (
          <ListItem
            key={network.id}
            testID={`${testID}-option-${network.id}`}
            h={40}
            mx="$1.5"
            px="$2.5"
            gap="$2.5"
            borderRadius="$2"
            renderAvatar={
              <NetworkAvatarBase
                logoURI={network.logoURI}
                networkName={network.name}
                size="$6"
              />
            }
            title={network.name}
            titleProps={{ size: '$bodyMdMedium' }}
            onPress={selectNetwork}
            {...(isDesktopDesign
              ? {
                  role: 'radio' as const,
                  'aria-checked': isSelected,
                  ...buildKeyboardPressProps(selectNetwork),
                }
              : undefined)}
          >
            <NetworkOptionCheck isSelected={isSelected} />
          </ListItem>
        );
      })}
    </YStack>
  );

  return (
    <XStack
      testID={testID}
      bg="$bgStrong"
      borderRadius="$full"
      // The segmented track's 2 pt inset (the canvases' .seg)
      p="$0.5"
      gap="$1"
      ai="center"
      flexShrink={0}
    >
      <PillSegment
        testID={`${testID}-all`}
        label={allNetworksLabel}
        isSelected={isAllSelected}
        selectedBg="$bgActive"
        onPress={onReset}
        px="$2"
        py="$1"
      >
        <SizableText
          size="$bodySm"
          color={isAllSelected ? '$text' : '$textSubdued'}
        >
          {intl.formatMessage({ id: ETranslations.global_all })}
        </SizableText>
      </PillSegment>
      {quickNetworks.map((network) => (
        <Tooltip
          key={network.id}
          placement="top"
          renderContent={network.name}
          renderTrigger={
            <PillSegment
              testID={`${testID}-${network.id}`}
              label={network.name}
              isSelected={selectedNetworkIds.includes(network.id)}
              selectedBg="$neutral6"
              selectedHoverBg="$neutral7"
              onPress={() => onSelect(network.id)}
              p="$1"
            >
              <Image
                width={17}
                height={17}
                borderRadius="$full"
                source={{ uri: network.logoURI }}
              />
            </PillSegment>
          }
        />
      ))}
      <Popover
        title={selectNetworkLabel}
        showHeader={false}
        open={isOpen}
        onOpenChange={onOpenChange}
        placement="bottom-end"
        floatingPanelProps={{ width: MENU_WIDTH, maxHeight: LIST_MAX_HEIGHT }}
        renderTrigger={
          <Stack
            testID={`${testID}-more`}
            role="button"
            aria-label={selectNetworkLabel}
            aria-expanded={isOpen}
            p="$1"
            borderRadius="$full"
            hoverStyle={{ bg: '$bgStrongHover' }}
            pressStyle={{ bg: '$bgStrongActive' }}
            cursor="pointer"
            userSelect="none"
            // The popover's trigger opens the list after this press unless it
            // returns false, so a press on the open list closes it and stops
            onPress={() => {
              if (isOpen) {
                onOpenChange(false);
                return false;
              }
              return true;
            }}
            {...buildKeyboardPressProps(() => onOpenChange(!isOpen))}
          >
            <Icon
              name={
                isOpen ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'
              }
              size="$4"
              color="$iconSubdued"
            />
          </Stack>
        }
        renderContent={list}
      />
    </XStack>
  );
}

export { NetworkFilterPill };
