import { memo, useCallback, useContext, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Page, SearchBar, Stack, XStack } from '@onekeyhq/components';
import { TabBar } from '@onekeyhq/components/src/composite/TabBar';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerPage,
  IAppPagerTabBarProps,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import useConfigurableChainSelector from '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SettingTestIDs } from '../../testIDs';
import { SETTINGS_PAGE_CONTENT_PADDING_X } from '../Tab/settingsSurface';

import { ConnectedSites } from './ConnectedSites';
import { SignatureContext } from './Context';
import { SignText } from './SignText';
import { Transactions } from './Transactions';

const SearchHeader = () => {
  const intl = useIntl();
  const { searchContent, setSearchContent } = useContext(SignatureContext);
  return (
    <Stack px={SETTINGS_PAGE_CONTENT_PADDING_X} w="100%" bg="$bgApp" pt="$2.5">
      <SearchBar
        value={searchContent}
        onChangeText={setSearchContent}
        placeholder={intl.formatMessage({
          id: ETranslations.global_search_address,
        })}
      />
    </Stack>
  );
};

const ChainSelectorCmp = ({
  networkId,
  onPress,
}: {
  networkId: string;
  onPress: () => void;
}) => (
  <XStack
    role="button"
    flexShrink={1}
    alignItems="center"
    p="$1"
    borderRadius="$2"
    hoverStyle={{
      bg: '$bgHover',
    }}
    pressStyle={{
      bg: '$bgActive',
    }}
    focusable
    focusVisibleStyle={{
      outlineWidth: 2,
      outlineColor: '$focusRing',
      outlineStyle: 'solid',
    }}
    userSelect="none"
    onPress={onPress}
  >
    <NetworkAvatar size={24} networkId={networkId} />
  </XStack>
);

const ChainSelector = memo(ChainSelectorCmp);

const renderSearchHeader = () => <SearchHeader />;
const renderTabBar = (props: IAppPagerTabBarProps) => <TabBar {...props} />;

const PageView = () => {
  const intl = useIntl();
  const [networkId, setNetworkId] = useState<string>(
    getNetworkIdsMap().onekeyall,
  );
  const [searchContent, setSearchContent] = useState<string>('');

  const values = useMemo(
    () => ({ networkId, searchContent, setNetworkId, setSearchContent }),
    [networkId, searchContent, setNetworkId, setSearchContent],
  );

  const onShowChainSelector = useConfigurableChainSelector();
  const onPress = useCallback(() => {
    onShowChainSelector({
      defaultNetworkId: networkId,
      excludeAllNetworkItem: false,
      onSelect(network) {
        setNetworkId?.(network.id);
      },
    });
  }, [onShowChainSelector, networkId, setNetworkId]);
  const headerRight = useCallback(
    () => <ChainSelector networkId={networkId} onPress={onPress} />,
    [onPress, networkId],
  );

  const isRouteFocused = useRouteIsFocused();
  // Each page is a NativeList, which owns its native scroll inside the pager.
  const pages = useMemo<IAppPagerPage[]>(
    () => [
      {
        key: 'transactions',
        name: intl.formatMessage({ id: ETranslations.settings_transactions }),
        children: <Transactions />,
        nativeOwnsScroll: true,
      },
      {
        key: 'signText',
        name: intl.formatMessage({ id: ETranslations.settings_sign_text }),
        children: <SignText />,
        nativeOwnsScroll: true,
      },
      {
        key: 'connectedSites',
        name: intl.formatMessage({
          id: ETranslations.explore_dapp_connections,
        }),
        children: <ConnectedSites />,
        nativeOwnsScroll: true,
      },
    ],
    [intl],
  );

  return (
    <Page testID={SettingTestIDs.signatureRecordPage}>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.settings_signature_record,
        })}
        headerRight={headerRight}
      />
      <SignatureContext.Provider value={values}>
        <Page.Body>
          <AppPager
            testID="signature-record-pager"
            pages={pages}
            isRouteFocused={isRouteFocused}
            // Like the original tabs: every tab keeps its own search-bar state.
            webPerPageHeaderOffset
            renderHeader={renderSearchHeader}
            renderTabBar={renderTabBar}
          />
        </Page.Body>
      </SignatureContext.Provider>
    </Page>
  );
};

export default PageView;
