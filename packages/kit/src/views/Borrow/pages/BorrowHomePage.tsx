import { useCallback, useMemo, useRef, useState } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIntl } from 'react-intl';

import { HeaderIconButton, Page } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  ETabEarnRoutes,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { useAppRoute } from '../../../hooks/useAppRoute';
import { ScopedEarnWindowReturn } from '../../Earn/components/ScopedEarnWindowReturn';
import { useEarnPhonePhase } from '../../Earn/earnPhoneRollout';
import { EarnProviderMirror } from '../../Earn/EarnProviderMirror';
import { useHeaderHeightCacheKey } from '../../Earn/hooks/useHeaderHeightCacheKey';
import { useNativeStackHeaderHeightEstimate } from '../../Earn/hooks/useNativeStackHeaderHeightEstimate';
import { useSettledHeaderHeight } from '../../Earn/hooks/useSettledHeaderHeight';
import {
  type IStakePendingTx,
  useStakingPendingTxsByInfo,
} from '../../Earn/hooks/useStakingPendingTxs';
import { isBorrowTag } from '../../Staking/utils/utils';
import { buildBorrowMarketKey } from '../borrowMarketKey';
import { BorrowTestIDs } from '../testIDs';

import { BorrowHome } from './BorrowHome';
import BorrowHomeRetired from './BorrowHomeRetired';

const BORROW_PENDING_REFRESH_DELAY = timerUtils.getTimeDurationMs({
  seconds: 3,
});
const EMPTY_BORROW_PENDING_TXS: IStakePendingTx[] = [];

function BorrowHomePageContent() {
  const intl = useIntl();
  const route = useAppRoute<ITabEarnParamList, ETabEarnRoutes.BorrowHome>();
  const { provider, networkId, marketAddress } = route.params ?? {};
  const preferredMarketKey = useMemo(
    () =>
      provider && networkId && marketAddress
        ? buildBorrowMarketKey({ provider, networkId, marketAddress })
        : undefined,
    [marketAddress, networkId, provider],
  );
  const headerHeight = useHeaderHeight();
  const headerHeightCacheKey = useHeaderHeightCacheKey();
  const estimatedHeaderHeight = useNativeStackHeaderHeightEstimate();
  const { paddingTop: bodyPaddingTop, isSettled: isHeaderHeightSettled } =
    useSettledHeaderHeight(headerHeight, {
      cacheKey: headerHeightCacheKey,
      estimatedHeaderHeight,
    });
  const [borrowNetworkIds, setBorrowNetworkIds] = useState<string[]>([]);
  const [showBorrowHistoryAction, setShowBorrowHistoryAction] = useState(false);
  const borrowRefreshHandlerRef = useRef<(() => Promise<void>) | null>(null);
  const borrowHistoryHandlerRef = useRef<(() => void) | null>(null);

  const handleRegisterBorrowRefresh = useCallback(
    (handler: (() => Promise<void>) | null) => {
      borrowRefreshHandlerRef.current = handler;
    },
    [],
  );

  const handleBorrowNetworksChange = useCallback((nextNetworkIds: string[]) => {
    setBorrowNetworkIds((prev) => {
      if (
        prev.length === nextNetworkIds.length &&
        prev.every((id, index) => id === nextNetworkIds[index])
      ) {
        return prev;
      }
      return nextNetworkIds;
    });
  }, []);

  const handleBorrowPendingRefresh = useCallback(() => {
    void borrowRefreshHandlerRef.current?.();
  }, []);

  const handleBorrowHistoryActionChange = useCallback(
    (handler: (() => void) | null, visible: boolean) => {
      borrowHistoryHandlerRef.current = handler;
      setShowBorrowHistoryAction((previous) =>
        previous === visible ? previous : visible,
      );
    },
    [],
  );

  const handleOpenBorrowHistory = useCallback(() => {
    borrowHistoryHandlerRef.current?.();
  }, []);

  const renderHeaderRight = useCallback(
    () => (
      <HeaderIconButton
        testID={BorrowTestIDs.overviewHistoryBtn}
        icon="ClockTimeHistoryOutline"
        size="small"
        title={intl.formatMessage({ id: ETranslations.global_history })}
        onPress={handleOpenBorrowHistory}
      />
    ),
    [handleOpenBorrowHistory, intl],
  );

  const borrowPendingTagMatcher = useCallback(
    (tag: string) => isBorrowTag(tag) || tag === EEarnLabels.Borrow,
    [],
  );

  const { filteredTxs: borrowPendingTxs = EMPTY_BORROW_PENDING_TXS } =
    useStakingPendingTxsByInfo({
      networkIds: borrowNetworkIds,
      tagMatcher: borrowPendingTagMatcher,
      onRefresh: handleBorrowPendingRefresh,
      onRefreshDelayMs: BORROW_PENDING_REFRESH_DELAY,
    });

  return (
    <Page>
      {route.params?.returnScope ? (
        <ScopedEarnWindowReturn scope={route.params.returnScope} />
      ) : null}
      <Page.Header
        // On web the market picker under the header is the page's name: one
        // market's supply and loans. "Loans" names the list of pairs only
        // (demo 10-29)
        title={
          platformEnv.isNative
            ? intl.formatMessage({ id: ETranslations.global_borrow })
            : ''
        }
        headerRight={showBorrowHistoryAction ? renderHeaderRight : undefined}
      />
      <Page.Body pt={bodyPaddingTop} opacity={isHeaderHeightSettled ? 1 : 0}>
        <BorrowHome
          isActive
          preferredMarketKey={preferredMarketKey}
          pendingTxs={borrowPendingTxs}
          onRegisterBorrowRefresh={handleRegisterBorrowRefresh}
          onBorrowNetworksChange={handleBorrowNetworksChange}
          onBorrowHistoryActionChange={handleBorrowHistoryActionChange}
        />
      </Page.Body>
    </Page>
  );
}

export default function BorrowHomePage() {
  // With the Loans phase on, the phone apps retire the page as the web did:
  // loans start in the Loans tab and panel, and the page's old links land
  // on that tab (PHONE-BUILD-PLAN Phase 5)
  const isRetired = useEarnPhonePhase('loans');
  if (isRetired) return <BorrowHomeRetired />;
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <BorrowHomePageContent />
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
