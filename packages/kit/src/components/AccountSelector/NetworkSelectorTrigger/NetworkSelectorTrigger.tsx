import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IXStackProps } from '@onekeyhq/components';
import {
  Icon,
  NATIVE_HIT_SLOP,
  Select,
  SizableText,
  XStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { useDebugComponentRemountLog } from '@onekeyhq/shared/src/utils/debug/debugUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  useAccountSelectorStorageReadyAtom,
  useSelectedAccount,
} from '../../../states/jotai/contexts/accountSelector';
import { useAccountSelectorLazyAction } from '../../../states/jotai/contexts/accountSelector/actionsLazy';
import useConfigurableChainSelector from '../../../views/ChainSelector/hooks/useChainSelector';
import { ChainSelectorInput } from '../../ChainSelectorInput';
import { NetworkAvatar } from '../../NetworkAvatar';
import {
  DESKTOP_HEADER_TRIGGER_PROPS,
  DesktopHeaderHitArea,
  HOME_HEADER_PILL_TRIGGER_PROPS,
  handleDesktopHeaderKeyDown,
} from '../AccountSelectorTrigger/AccountSelectorTriggerBase';
import { useNetworkSelectorTrigger } from '../hooks/useNetworkSelectorTrigger';
import { useUnifiedNetworkSelectorTrigger } from '../hooks/useUnifiedNetworkSelectorTrigger';
import { AccountSelectorTestIDs } from '../testIDs';

import type { IChainSelectorInputProps } from '../../ChainSelectorInput';
import type { IHomeHeaderPill } from '../AccountSelectorTrigger/AccountSelectorTriggerBase';

function useNetworkSelectorItems() {
  const { serviceNetwork } = backgroundApiProxy;

  const allNetworksRes = usePromiseResult(
    () => serviceNetwork.getAllNetworks(),
    [serviceNetwork],
  );
  const items = useMemo(
    () =>
      allNetworksRes.result?.networks.map((item) => ({
        value: item.id,
        label: item.name,
      })) || [],
    [allNetworksRes.result?.networks],
  );

  return items;
}

export function NetworkSelectorTriggerLegacyCmp({ num }: { num: number }) {
  const items = useNetworkSelectorItems();

  const { selectedAccount } = useSelectedAccount({ num });
  const runAccountSelectorAction = useAccountSelectorLazyAction();
  const [isReady] = useAccountSelectorStorageReadyAtom();

  useDebugComponentRemountLog({ name: 'NetworkSelectorTriggerLegacy' });

  if (!isReady) {
    return null;
  }

  return (
    <>
      <SizableText size="$headingXl">
        网络选择器 {selectedAccount.networkId}
      </SizableText>
      <Select
        testID={AccountSelectorTestIDs.actionsSelect}
        items={items}
        value={selectedAccount.networkId}
        onChange={(id) => {
          void runAccountSelectorAction('updateSelectedAccountNetwork', {
            num,
            networkId: id,
            reason: 'userSelectNetwork',
          });
        }}
        title="网络"
      />
    </>
  );
}

export const NetworkSelectorTriggerLegacy = memo(
  NetworkSelectorTriggerLegacyCmp,
);

function NetworkSelectorTriggerHomeCmp({
  num,
  recordNetworkHistoryEnabled,
  hideOnNoAccount = false,
  size = 'large',
  unifiedMode = false,
  desktopHeader = false,
  hideChevron = false,
  hidePressStyle = false,
  homeHeaderPill,
}: {
  num: number;
  recordNetworkHistoryEnabled?: boolean;
  hideOnNoAccount?: boolean;
  size?: 'small' | 'large';
  unifiedMode?: boolean;
  desktopHeader?: boolean;
  // For a host that already draws the trigger in its own pill.
  hideChevron?: boolean;
  // For a host whose glass already reacts to the press.
  hidePressStyle?: boolean;
  // Be the phone home header's pill itself, so the whole pill presses.
  homeHeaderPill?: IHomeHeaderPill;
}) {
  const {
    activeAccount: { network, accountName },
    showChainSelector,
  } = useNetworkSelectorTrigger({ num });

  const { showUnifiedNetworkSelector } = useUnifiedNetworkSelectorTrigger({
    num,
  });

  const intl = useIntl();

  useDebugComponentRemountLog({ name: 'NetworkSelectorTriggerHome' });

  const networkTriggerText = useMemo(() => {
    if (network?.isAllNetworks) {
      return intl.formatMessage({
        id: ETranslations.global_all_networks,
      });
    }

    return network?.name;
  }, [intl, network?.isAllNetworks, network?.name]);

  const isLarge = size === 'large';

  const handlePress = useCallback(() => {
    if (unifiedMode) {
      showUnifiedNetworkSelector({ recordNetworkHistoryEnabled });
    } else {
      showChainSelector({ recordNetworkHistoryEnabled });
    }
  }, [
    unifiedMode,
    showUnifiedNetworkSelector,
    showChainSelector,
    recordNetworkHistoryEnabled,
  ]);

  if (hideOnNoAccount && !accountName) {
    return null;
  }

  return (
    <XStack
      testID={AccountSelectorTestIDs.networkTrigger}
      role="button"
      flexShrink={1}
      alignItems="center"
      p="$1"
      m="$-1"
      // In the home header's round pill (no chevron) the web focus ring
      // follows the pill instead of drawing a square inside it.
      borderRadius={hideChevron && !platformEnv.isNative ? '$full' : '$2'}
      hoverStyle={hidePressStyle ? undefined : { bg: '$bgHover' }}
      pressStyle={hidePressStyle ? undefined : { bg: '$bgActive' }}
      focusable
      focusVisibleStyle={{
        outlineWidth: 2,
        outlineColor: '$focusRing',
        outlineStyle: 'solid',
      }}
      hitSlop={NATIVE_HIT_SLOP}
      userSelect="none"
      {...(homeHeaderPill && HOME_HEADER_PILL_TRIGGER_PROPS[homeHeaderPill])}
      onPress={handlePress}
      // The logo alone names nothing for a screen reader.
      aria-label={networkTriggerText}
      // `focusable` gives no tab stop on web, so outside the desktop header
      // (the extension's home header) it takes one and presses on Enter or
      // Space as well.
      {...(!desktopHeader &&
        !platformEnv.isNative && {
          tabIndex: 0,
          onKeyDown: (event: { key: string; preventDefault: () => void }) =>
            handleDesktopHeaderKeyDown(event, handlePress),
        })}
      {...(desktopHeader && {
        ...DESKTOP_HEADER_TRIGGER_PROPS,
        'aria-label': networkTriggerText,
        onKeyDown: (event: { key: string; preventDefault: () => void }) =>
          handleDesktopHeaderKeyDown(event, handlePress),
      })}
    >
      {desktopHeader ? <DesktopHeaderHitArea /> : null}
      <NetworkAvatar networkId={network?.id} size="$6" />
      {isLarge ? (
        <SizableText
          testID={AccountSelectorTestIDs.networkTriggerText}
          pl="$2"
          size="$bodyMd"
          maxWidth="$28"
          $gtXl={{
            maxWidth: '$32',
          }}
          flexShrink={1}
          numberOfLines={1}
        >
          {networkTriggerText}
        </SizableText>
      ) : null}
      {hideChevron ? null : (
        <Icon
          name="ChevronDownSmallOutline"
          color="$iconSubdued"
          size="$5"
          flexShrink={0}
        />
      )}
    </XStack>
  );
}

export const NetworkSelectorTriggerHome = memo(NetworkSelectorTriggerHomeCmp);

export function ControlledNetworkSelectorTrigger({
  forceDisabled,
  disabled,
  networkIds,
  ...rest
}: IChainSelectorInputProps & {
  forceDisabled?: boolean;
  disabled?: boolean; // TODO not working in form
  networkIds?: string[];
}) {
  const intl = useIntl();
  return (
    <ChainSelectorInput
      testID={AccountSelectorTestIDs.networkInput}
      title={intl.formatMessage({ id: ETranslations.global_networks })}
      borderRadius="$3"
      borderWidth={1}
      borderCurve="continuous"
      borderColor="$borderStrong"
      userSelect="none"
      px="$3"
      py="$2.5"
      $gtMd={{
        borderRadius: '$2',
        py: '$2',
      }}
      {...rest}
      disabled={forceDisabled || disabled}
      networkIds={networkIds}
    />
  );
}

export function ControlledNetworkSelectorIconTrigger({
  disabled,
  networkIds,
  value,
  excludeAllNetworkItem,
  title,
  onChange,
  ...rest
}: IChainSelectorInputProps & {
  forceDisabled?: boolean;
  disabled?: boolean; // TODO not working in form
  networkIds?: string[];
}) {
  const openChainSelector = useConfigurableChainSelector();

  const { result: selectorNetworks } = usePromiseResult(
    async () => {
      const { networks } =
        await backgroundApiProxy.serviceNetwork.getAllNetworks({
          excludeAllNetworkItem,
        });
      if (networkIds && networkIds.length > 0) {
        return networks.filter((o) => networkIds.includes(o.id));
      }
      return networks;
    },
    [excludeAllNetworkItem, networkIds],
    { initResult: [] },
  );

  const current = useMemo(() => {
    const item = selectorNetworks.find((o) => o.id === value);
    return item;
  }, [selectorNetworks, value]);

  const onPress = useCallback(() => {
    if (disabled) {
      return;
    }
    openChainSelector({
      title,
      networkIds: selectorNetworks.map((o) => o.id),
      defaultNetworkId: current?.id,
      onSelect: (network) => onChange?.(network.id),
    });
  }, [
    disabled,
    openChainSelector,
    title,
    selectorNetworks,
    current?.id,
    onChange,
  ]);
  return (
    <XStack
      testID={AccountSelectorTestIDs.networkTrigger}
      role="button"
      flexShrink={1}
      alignItems="center"
      p="$1"
      m="$-1"
      borderRadius="$2"
      hoverStyle={
        {
          bg: '$bgHover',
        } as any
      }
      pressStyle={
        {
          bg: '$bgActive',
        } as any
      }
      focusable
      focusVisibleStyle={
        {
          outlineWidth: 2,
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
        } as any
      }
      hitSlop={NATIVE_HIT_SLOP}
      userSelect="none"
      onPress={onPress}
      {...(rest as IXStackProps)}
    >
      <NetworkAvatar networkId={current?.id} size="$6" />
    </XStack>
  );
}
