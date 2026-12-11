import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';

import { EarnHistoryPage } from '../../../Earn/pages/EarnHistory/EarnHistoryPage';

// A vault's transactions, on the History page both panels open
function HistoryList() {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.HistoryList
  >();
  const {
    accountId,
    networkId,
    symbol,
    provider,
    stakeTag,
    protocolVault,
    filterType,
    title,
    alerts,
  } = route.params;
  return (
    <EarnHistoryPage
      title={title}
      alerts={alerts}
      source={{
        kind: 'vault',
        accountId,
        networkId,
        symbol,
        provider,
        stakeTag,
        protocolVault,
        filterType,
      }}
    />
  );
}

export default HistoryList;
