import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';

import { EarnHistoryPage } from '../../Earn/pages/EarnHistory/EarnHistoryPage';

// A lending market's transactions, on the History page both panels open
function BorrowHistoryList() {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.BorrowHistoryList
  >();
  const { accountId, networkId, provider, marketAddress, title, type } =
    route.params;
  return (
    <EarnHistoryPage
      title={title}
      source={{
        kind: 'lending',
        accountId,
        networkId,
        provider,
        marketAddress,
        type,
      }}
    />
  );
}

export default BorrowHistoryList;
