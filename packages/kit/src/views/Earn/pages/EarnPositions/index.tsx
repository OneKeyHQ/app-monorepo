import { useMemo } from 'react';

import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  ETabEarnRoutes,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { ScopedEarnWindowReturn } from '../../components/ScopedEarnWindowReturn';
import { EarnProviderMirror } from '../../EarnProviderMirror';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { MyPortfolioPage } from './mobile/MyPortfolioPage';

export default function EarnPositions() {
  // The desktop design lays My portfolio out as tables, as the wallet DeFi
  // Portfolio does; native apps keep the phone layout at any width (an iOS
  // app on a Mac included)
  const tableLayout = useIsEarnDesktopDesign();
  // A share of the DeFi home's split asks for its protocols' cards
  const route = useAppRoute<ITabEarnParamList, ETabEarnRoutes.EarnPositions>();
  const focusProtocols = route.params?.focusProtocols;
  const focusTab = route.params?.focusTab;
  const focusMarket = route.params?.focusMarket;
  const focusAt = route.params?.focusAt;
  const focusRequest = useMemo(
    () =>
      focusProtocols?.length && focusAt
        ? { protocols: focusProtocols, at: focusAt }
        : undefined,
    [focusAt, focusProtocols],
  );
  // A Your loans card asks for its market's card
  const marketRequest = useMemo(
    () =>
      focusMarket && focusAt
        ? { marketKey: focusMarket, at: focusAt }
        : undefined,
    [focusAt, focusMarket],
  );
  const tabRequest = useMemo(
    () => (focusTab && focusAt ? { tab: focusTab, at: focusAt } : undefined),
    [focusAt, focusTab],
  );
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        {route.params?.returnScope ? (
          <ScopedEarnWindowReturn scope={route.params.returnScope} />
        ) : null}
        <MyPortfolioPage
          tableLayout={tableLayout}
          focusRequest={focusRequest}
          marketRequest={marketRequest}
          tabRequest={tabRequest}
        />
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
