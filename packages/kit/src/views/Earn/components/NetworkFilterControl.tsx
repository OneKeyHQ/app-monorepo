import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Icon,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IXStackProps } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { EarnTestIDs } from '@onekeyhq/kit/src/views/Earn/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IServerNetwork } from '@onekeyhq/shared/types';

import { buildKeyboardPressProps } from './desktopHome/earnDesktopPressable';

import type { NetworkFilterPill } from './NetworkFilterPill';

// On web, a trigger without a style of its own keeps room around its label
// for the focus ring, the size of the DeFi home's pill (its 20 pt line in
// 6 pt of padding); the margins take the padding back, so the label holds
// still and nothing around it moves
const TRIGGER_RING_ROOM = {
  px: '$3',
  mx: '$-3',
  py: '$1.5',
  my: '$-1.5',
  borderRadius: '$full',
} as const;

interface INetworkFilterControlProps {
  availableNetworkIds: string[];
  /** The network picked, or none for all of them: one at most */
  selectedNetworkIds: string[];
  networkAssetCounts: Record<string, number>;
  /** Called with the network picked, or none for all of them */
  onSelectionChange: (networkIds: string[]) => void;
  testID?: string;
  variant?: 'default' | 'compact';
  /** Only routes using the pill import its renderer into their bundle. */
  PillComponent?: typeof NetworkFilterPill;
  /** The trigger's own style, such as a fill while networks are picked */
  triggerProps?: IXStackProps;
  /** What the pill's list counts, above the numeric column. */
  countLabel?: string;
  /** Only for counts that can be added across networks, such as positions. */
  allNetworksCount?: number;
  keepSheetLayout?: boolean;
}

type INetworkFilterContent = Pick<
  INetworkFilterControlProps,
  | 'selectedNetworkIds'
  | 'networkAssetCounts'
  | 'keepSheetLayout'
  | 'allNetworksCount'
> & {
  networks: IServerNetwork[] | undefined;
  selectNetwork: (networkId: string) => void;
  handleReset: () => void;
};

function NetworkCount({ count }: { count?: number }) {
  return count && count > 0 ? (
    <Badge
      badgeType="default"
      badgeSize="sm"
      minWidth={20}
      borderRadius="$full"
      justifyContent="center"
      px="$1"
    >
      {String(count)}
    </Badge>
  ) : null;
}

// The picked row's tick, or a blank as wide, so the names line up
function NetworkRowCheck({ isSelected }: { isSelected: boolean }) {
  return isSelected ? (
    <ListItem.CheckMark flexShrink={0} />
  ) : (
    <Stack w="$6" flexShrink={0} />
  );
}

const NetworkFilterContentContext = createContext<INetworkFilterContent | null>(
  null,
);

function NetworkFilterContent() {
  const intl = useIntl();
  const content = useContext(NetworkFilterContentContext);
  if (!content) return null;

  const {
    selectedNetworkIds,
    networkAssetCounts,
    allNetworksCount,
    keepSheetLayout,
    networks,
    selectNetwork,
    handleReset,
  } = content;
  const hasActiveFilter = selectedNetworkIds.length > 0;
  const isAllNetworksSelected = !hasActiveFilter;
  const networksLabel = intl.formatMessage({
    id: ETranslations.global_networks,
  });

  return (
    <YStack px="$5" py="$4">
      <XStack jc="space-between" ai="center">
        <SizableText size="$bodyMd" color="$textSubdued">
          {networksLabel}
        </SizableText>
        {hasActiveFilter || keepSheetLayout ? (
          <Stack
            opacity={hasActiveFilter ? 1 : 0}
            accessibilityElementsHidden={!hasActiveFilter}
            importantForAccessibility={
              hasActiveFilter ? 'auto' : 'no-hide-descendants'
            }
          >
            <Button
              disabled={!hasActiveFilter}
              testID={EarnTestIDs.networkFilterResetButton}
              variant="tertiary"
              size="small"
              onPress={handleReset}
            >
              {intl.formatMessage({ id: ETranslations.global_reset })}
            </Button>
          </Stack>
        ) : null}
      </XStack>
      {/* One network or all of them (D136, D384): a row picks its network
          in place of the one picked and closes the list */}
      <YStack
        mt="$2"
        {...(platformEnv.isRuntimeBrowser
          ? { role: 'radiogroup' as const, 'aria-label': networksLabel }
          : undefined)}
      >
        <XStack
          testID={EarnTestIDs.networkFilterAllCheckbox}
          py="$2"
          gap="$2"
          ai="center"
          onPress={handleReset}
          cursor="pointer"
          {...(platformEnv.isRuntimeBrowser
            ? {
                role: 'radio' as const,
                'aria-checked': isAllNetworksSelected,
                ...buildKeyboardPressProps(handleReset),
              }
            : undefined)}
        >
          {/* Same all-networks glyph as the trigger above (OK-59960) */}
          <Icon name="AllNetworksSolid" size="$5" color="$iconActive" />
          <SizableText size="$bodyLgMedium" flex={1}>
            {intl.formatMessage({
              id: ETranslations.global_all_networks,
            })}
          </SizableText>
          <NetworkCount count={allNetworksCount} />
          <NetworkRowCheck isSelected={isAllNetworksSelected} />
        </XStack>
        {networks?.map((network) => {
          const isSelected = selectedNetworkIds.includes(network.id);
          const count = networkAssetCounts[network.id] ?? 0;
          const pick = () => selectNetwork(network.id);
          return (
            <XStack
              key={network.id}
              testID={EarnTestIDs.networkFilterCheckbox(network.id)}
              py="$2"
              gap="$2"
              ai="center"
              onPress={pick}
              cursor="pointer"
              {...(platformEnv.isRuntimeBrowser
                ? {
                    role: 'radio' as const,
                    'aria-checked': isSelected,
                    ...buildKeyboardPressProps(pick),
                  }
                : undefined)}
            >
              <NetworkAvatar networkId={network.id} size="$5" />
              <SizableText size="$bodyLgMedium" flex={1}>
                {network.name}
              </SizableText>
              <NetworkCount count={count} />
              <NetworkRowCheck isSelected={isSelected} />
            </XStack>
          );
        })}
      </YStack>
    </YStack>
  );
}

// Selection changes update the content through context without invalidating the
// native fit sheet's measurement for every row render.
const NETWORK_FILTER_CONTENT = <NetworkFilterContent />;

function NetworkFilterControl({
  availableNetworkIds,
  selectedNetworkIds: selectionIn,
  networkAssetCounts,
  onSelectionChange,
  testID,
  variant = 'default',
  PillComponent,
  keepSheetLayout,
  triggerProps,
  countLabel,
  allNetworksCount,
}: INetworkFilterControlProps) {
  const intl = useIntl();
  const [isOpen, setIsOpen] = useState(false);
  // One network or all of them: a selection of several kept from the
  // multi-select filter is read, and handed back, as its first network
  const selectedNetworkIds = useMemo(
    () => (selectionIn.length > 1 ? selectionIn.slice(0, 1) : selectionIn),
    [selectionIn],
  );
  const firstSelectedNetworkId = selectionIn[0];
  const isSelectionNormalized = selectionIn.length <= 1;
  useEffect(() => {
    if (!isSelectionNormalized && firstSelectedNetworkId) {
      onSelectionChange([firstSelectedNetworkId]);
    }
  }, [isSelectionNormalized, firstSelectedNetworkId, onSelectionChange]);

  // A selected network the list no longer offers (the page's data changed
  // under it) is still resolved, so the trigger names it instead of falling
  // back to "All networks" beside its icon, and the list lets it be cleared
  // (OK-64596).
  const extraNetworkIdsKey = selectedNetworkIds
    .filter((id) => !availableNetworkIds.includes(id))
    .join(',');
  const { result: networks } = usePromiseResult(async () => {
    const networkIdsToResolve = extraNetworkIdsKey
      ? [...availableNetworkIds, ...extraNetworkIdsKey.split(',')]
      : availableNetworkIds;
    if (networkIdsToResolve.length === 0) return [];
    const resp = await backgroundApiProxy.serviceNetwork.getNetworksByIds({
      networkIds: networkIdsToResolve,
    });
    return resp.networks;
  }, [availableNetworkIds, extraNetworkIdsKey]);

  const sortedNetworks = useMemo(
    () =>
      networks?.toSorted(
        (a, b) =>
          (networkAssetCounts[b.id] ?? 0) - (networkAssetCounts[a.id] ?? 0),
      ),
    [networks, networkAssetCounts],
  );

  // A pick replaces the network picked; the picked one again goes back to
  // All. Either way the list closes
  const selectNetwork = useCallback(
    (networkId: string) => {
      onSelectionChange(
        selectedNetworkIds.includes(networkId) ? [] : [networkId],
      );
      setIsOpen(false);
    },
    [selectedNetworkIds, onSelectionChange],
  );

  const handleReset = useCallback(() => {
    onSelectionChange([]);
    setIsOpen(false);
  }, [onSelectionChange]);

  const hasActiveFilter = selectedNetworkIds.length > 0;
  const isCompact = variant === 'compact';
  const singleSelectedNetworkId = selectedNetworkIds[0];
  let compactLeadingIcon;
  if (isCompact) {
    if (singleSelectedNetworkId) {
      compactLeadingIcon = (
        <NetworkAvatar networkId={singleSelectedNetworkId} size="$4" />
      );
    } else {
      // OK-59960: the app-wide all-networks glyph is AllNetworksSolid (same as
      // NetworkAvatarBase / NetworksFilterItem). The generic globe icon is the
      // fallback drawn when a network logo fails to load, so using it here read
      // as a different, inconsistent icon.
      compactLeadingIcon = (
        <Icon name="AllNetworksSolid" size="$4" color="$iconActive" />
      );
    }
  }
  let buttonTextSize: '$bodySmMedium' | '$bodyMdMedium' | '$bodyMd' = '$bodyMd';
  let buttonTextColor: '$textSubdued' | '$text' = '$textSubdued';
  if (isCompact) {
    buttonTextSize = '$bodySmMedium';
  } else if (hasActiveFilter) {
    buttonTextSize = '$bodyMdMedium';
    buttonTextColor = '$text';
  }

  const buttonLabel = useMemo(() => {
    const network = singleSelectedNetworkId
      ? networks?.find((n) => n.id === singleSelectedNetworkId)
      : undefined;
    return (
      network?.name ??
      intl.formatMessage({ id: ETranslations.global_all_networks })
    );
  }, [singleSelectedNetworkId, networks, intl]);

  const content = useMemo(
    () => ({
      selectedNetworkIds,
      networkAssetCounts,
      allNetworksCount,
      keepSheetLayout,
      networks: sortedNetworks,
      selectNetwork,
      handleReset,
    }),
    [
      selectedNetworkIds,
      networkAssetCounts,
      allNetworksCount,
      keepSheetLayout,
      sortedNetworks,
      selectNetwork,
      handleReset,
    ],
  );

  if (PillComponent) {
    return (
      <PillComponent
        testID={testID}
        networks={sortedNetworks ?? []}
        selectedNetworkIds={selectedNetworkIds}
        networkAssetCounts={networkAssetCounts}
        countLabel={countLabel}
        allNetworksCount={allNetworksCount}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onSelect={selectNetwork}
        onReset={handleReset}
      />
    );
  }

  return (
    <NetworkFilterContentContext.Provider value={content}>
      <Popover
        title={intl.formatMessage({ id: ETranslations.global_networks })}
        showHeader={false}
        open={isOpen}
        onOpenChange={setIsOpen}
        renderTrigger={
          <XStack
            testID={testID}
            role="button"
            aria-expanded={isOpen}
            ai="center"
            gap={isCompact ? '$1' : '$2'}
            hitSlop={isCompact ? 8 : undefined}
            borderRadius="$2"
            cursor="pointer"
            userSelect="none"
            {...buildKeyboardPressProps(() => setIsOpen(true), 2)}
            {...(triggerProps ??
              (platformEnv.isRuntimeBrowser ? TRIGGER_RING_ROOM : undefined))}
          >
            {compactLeadingIcon}
            <SizableText
              size={buttonTextSize}
              color={buttonTextColor}
              numberOfLines={1}
            >
              {buttonLabel}
            </SizableText>
            <Icon
              name={
                isOpen ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'
              }
              size={isCompact ? '$4' : '$4.5'}
              color="$iconSubdued"
            />
          </XStack>
        }
        floatingPanelProps={{
          maxWidth: 240,
        }}
        renderContent={NETWORK_FILTER_CONTENT}
        placement="bottom-start"
      />
    </NetworkFilterContentContext.Provider>
  );
}

export { NetworkFilterControl };
