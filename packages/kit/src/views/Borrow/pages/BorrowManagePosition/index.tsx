import type { ReactNode } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Page, Skeleton, YStack, useMedia } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { BorrowNavigation } from '@onekeyhq/kit/src/views/Borrow/borrowUtils';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { useEarnPhonePhase } from '../../../Earn/earnPhoneRollout';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import { useIsEarnDesktopDesign } from '../../../Earn/hooks/useEarnLayout';
import { EarnRepayDone } from '../../../Earn/pages/EarnRouter/EarnRepayDone';
import { isEarnDoneWindowFrame } from '../../../Earn/pages/EarnRouter/earnRouterModalSize';
import { EarnWithdrawDone } from '../../../Earn/pages/EarnRouter/EarnWithdrawDone';
import { EarnFormPageTouchContext } from '../../../Staking/components/EarnFormFooter';
import { useEarnAccount } from '../../../Staking/hooks/useEarnAccount';
import {
  HeaderRightView,
  LOADING_HEADER_CONTROLS,
} from '../../../Staking/pages/ManagePosition/components/HeaderRight';
import { ManageActionTitle } from '../../../Staking/pages/ManagePosition/components/ManageActionTitle';
import { ManagePositionContent } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import { BorrowReserveFormScopeContext } from '../../components/ManagePosition/reserveFormScope';

import type { IBorrowDoneInfo } from '../../../Earn/pages/EarnRouter/earnBorrowDone';
import type { IEarnFormPageTouchTarget } from '../../../Staking/components/EarnFormFooter';
import type { IHeaderRightViewProps } from '../../../Staking/pages/ManagePosition/components/HeaderRight';
import type { IManagePositionPayWith } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IBorrowReserveFormScope } from '../../components/ManagePosition/reserveFormScope';
import type { GestureResponderEvent } from 'react-native';

// The done view fills the window and stands centred in it (D206)
const DONE_FRAME_SCROLL_PROPS = {
  contentContainerStyle: { flexGrow: 1 },
} as const;
// The page's own default, kept beside the touch handler below
const FORM_SCROLL_PROPS = { showsVerticalScrollIndicator: false } as const;
// The reserve page's Supply (D341): Pay with, its pick kept by the form
const SUPPLY_PAY_WITH: IManagePositionPayWith = {};
// Opened for one reserve, the Supply form offers no other asset
const RESERVE_FORM_SCOPE: IBorrowReserveFormScope = {};

// The action a one-side window holds: its form's second side alone
// (withdrawOnly) or its first (depositOnly)
function getOneSideActionId({
  type,
  withdrawOnly,
}: {
  type?: EManagePositionType;
  withdrawOnly?: boolean;
}) {
  const isLoan =
    type === EManagePositionType.Borrow || type === EManagePositionType.Repay;
  if (withdrawOnly) {
    return isLoan ? ETranslations.defi_repay : ETranslations.global_withdraw;
  }
  return isLoan ? ETranslations.global_borrow : ETranslations.defi_supply;
}

const BorrowManagePosition = () => {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.BorrowManagePosition
  >();

  const {
    accountId: routeAccountId,
    indexedAccountId: routeIndexedAccountId,
    networkId,
    symbol,
    provider,
    logoURI,
    providerDisplayName,
    providerLogoURI,
    reserveAddress,
    marketAddress,
    type,
    withdrawOnly,
    depositOnly,
  } = route.params;
  const intl = useIntl();
  const appNavigation = useAppNavigation();
  const { gtMd } = useMedia();
  const { earnAccount, isLoading: isAccountLoading } = useEarnAccount({
    networkId,
    accountId: routeAccountId,
    indexedAccountId: routeIndexedAccountId,
  });
  const accountId = earnAccount?.account?.id || routeAccountId || '';
  const indexedAccountId =
    earnAccount?.account?.indexedAccountId ?? routeIndexedAccountId;
  const hasReserveAddress = reserveAddress !== undefined;
  const defaultTab = useMemo(() => {
    if (type === 'withdraw' || type === 'repay') {
      return 'withdraw';
    }
    return 'deposit';
  }, [type]);
  const shouldWaitForAccount = Boolean(
    !earnAccount &&
    (routeAccountId || routeIndexedAccountId) &&
    isAccountLoading !== false,
  );
  // A Repay or Withdraw collateral that went out: its receipt shows in the
  // form's place until Done goes back to where the modal was opened (12-06
  // GLOBAL-15). No Health Factor or debt left on it: they would read the
  // values from before the transaction lands
  const [borrowDone, setBorrowDone] = useState<IBorrowDoneInfo>();
  const isDoneRef = useRef(false);
  const handleBorrowDone = useCallback((info: IBorrowDoneInfo) => {
    isDoneRef.current = true;
    setBorrowDone(info);
  }, []);
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  // The phone design's loan sheets (P271-P276): native and web under 768 px,
  // once Phase 2 ships
  const isSheetsPhaseOn = useEarnPhonePhase('sheets');
  const isPhoneSheet = !isEarnDesktopDesign && isSheetsPhaseOn;
  const usesBorrowReceipt = isEarnDesktopDesign || isPhoneSheet;
  const isDoneFrame = isEarnDoneWindowFrame({
    isDone: Boolean(borrowDone),
    isEarnDesktopDesign,
  });
  // A touch anywhere on the page, the empty room under the form included,
  // goes to the form whose in-app keypad is up, to put it away (OK-69465)
  const [pageTouchTarget] = useState<IEarnFormPageTouchTarget>(() => ({
    current: undefined,
  }));
  const handlePageTouchStart = useCallback(
    (event: GestureResponderEvent) => pageTouchTarget.current?.(event),
    [pageTouchTarget],
  );
  const scrollProps = useMemo(
    () => ({
      ...(isDoneFrame ? DONE_FRAME_SCROLL_PROPS : FORM_SCROLL_PROPS),
      onTouchStart: handlePageTouchStart,
    }),
    [handlePageTouchStart, isDoneFrame],
  );
  const { result: network } = usePromiseResult(
    () => backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId }),
    [networkId],
  );
  const handleDone = useCallback(() => {
    appNavigation.pop();
  }, [appNavigation]);
  const handleViewReserveDetails = useCallback(() => {
    if (!hasReserveAddress || !marketAddress) {
      return;
    }
    BorrowNavigation.pushToBorrowReserveDetails(appNavigation, {
      networkId,
      provider,
      marketAddress,
      reserveAddress,
      symbol,
      logoURI,
      isModal: true,
      accountId: accountId || undefined,
      indexedAccountId,
    });
  }, [
    appNavigation,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    hasReserveAddress,
    symbol,
    logoURI,
    accountId,
    indexedAccountId,
  ]);

  // One action per window (12-04): the reserve page's Supply, Withdraw and
  // Repay, and a loan card's Withdraw and Repay. As Earn's one-side windows,
  // the form hands History up to the header as a clock (D470, D473, P271,
  // P273), and there is no Reserve Info, the page it was opened from
  const isOneSideWindow = Boolean(withdrawOnly || depositOnly);
  const [headerControls, setHeaderControls] =
    useState<IHeaderRightViewProps | null>(null);
  // The form unmounts for its receipt and takes its controls with it; the
  // phone's done view keeps the clock (P268, P269)
  const handleHeaderRightChange = useCallback(
    (view: IHeaderRightViewProps | null) => {
      setHeaderControls((last) =>
        view === null && isDoneRef.current ? last : view,
      );
    },
    [],
  );
  const headerRight = useCallback(() => {
    if (isOneSideWindow) {
      // While the account loads, the clock holds its place (D207, P276)
      const controls =
        headerControls ??
        (shouldWaitForAccount ? LOADING_HEADER_CONTROLS : null);
      return controls ? (
        <HeaderRightView {...controls} historyIconOnly />
      ) : null;
    }
    if (gtMd || !hasReserveAddress || !marketAddress) {
      return null;
    }

    return (
      <Button
        testID="borrow-header-right-btn"
        variant="tertiary"
        // size="small"
        onPress={handleViewReserveDetails}
      >
        {intl.formatMessage({ id: ETranslations.defi_reserve_info })}
      </Button>
    );
  }, [
    isOneSideWindow,
    headerControls,
    shouldWaitForAccount,
    gtMd,
    hasReserveAddress,
    marketAddress,
    handleViewReserveDetails,
    intl,
  ]);

  // In the window the title names the action over the token (D341, D470,
  // D473); the phone's names the token alone (P271, P273)
  const actionText = intl.formatMessage({
    id: getOneSideActionId({ type, withdrawOnly }),
  });
  const hasActionTitle = isOneSideWindow && isEarnDesktopDesign;
  const renderActionTitle = useCallback(
    () => (
      <ManageActionTitle
        action={actionText}
        symbol={symbol}
        tokenImageUri={logoURI}
      />
    ),
    [actionText, logoURI, symbol],
  );

  // The receipt names the market the loan is in, with its logo
  const marketName =
    providerDisplayName || getEarnProviderDisplayName(provider);
  let body: ReactNode;
  if (borrowDone) {
    body = (
      <YStack
        flex={isDoneFrame ? 1 : undefined}
        jc={isDoneFrame ? 'center' : undefined}
      >
        {borrowDone.action === 'withdraw' ? (
          <EarnWithdrawDone
            symbol={borrowDone.symbol || symbol}
            amount={borrowDone.amount}
            fromName={marketName}
            fromLogoURI={providerLogoURI}
            networkId={networkId}
            networkName={network?.name}
            networkLogoURI={network?.logoURI}
            logoURI={borrowDone.logoURI ?? logoURI}
            onDone={handleDone}
          />
        ) : (
          <EarnRepayDone
            symbol={borrowDone.symbol || symbol}
            amount={borrowDone.amount}
            target={marketName}
            targetLogoURI={providerLogoURI}
            onDone={handleDone}
          />
        )}
      </YStack>
    );
  } else if (shouldWaitForAccount && isPhoneSheet && isOneSideWindow) {
    // P276: the amount, the market and the figures hold their places
    body = (
      <YStack
        px="$5"
        py="$4"
        gap="$4"
        testID="borrow-manage-position-sheet-skeleton"
      >
        <Skeleton h={112} w="100%" borderRadius="$3" />
        <Skeleton h={52} w="100%" borderRadius="$3" />
        <Skeleton h={96} w="100%" borderRadius="$3" />
      </YStack>
    );
  } else if (shouldWaitForAccount) {
    body = (
      <YStack px="$5" py="$4" gap="$4">
        <Skeleton h="$10" w="100%" borderRadius="$3" />
        <Skeleton h="$24" w="100%" borderRadius="$3" />
        <Skeleton h="$12" w="100%" borderRadius="$3" />
      </YStack>
    );
  } else {
    const content = (
      <ManagePositionContent
        showApyDetail
        isInModalContext
        networkId={networkId}
        symbol={symbol}
        provider={provider}
        accountId={accountId}
        indexedAccountId={indexedAccountId}
        fallbackTokenImageUri={logoURI}
        providerDisplayName={providerDisplayName}
        providerLogoUri={providerLogoURI}
        type={type}
        reserveAddress={reserveAddress}
        marketAddress={marketAddress}
        defaultTab={defaultTab}
        withdrawOnly={withdrawOnly}
        depositOnly={depositOnly}
        // A window for one action keeps to its reserve, in the Earn forms'
        // look
        isEarnLending={isOneSideWindow}
        payWith={depositOnly ? SUPPLY_PAY_WITH : undefined}
        onHeaderRightChange={
          isOneSideWindow ? handleHeaderRightChange : undefined
        }
        onBorrowDone={usesBorrowReceipt ? handleBorrowDone : undefined}
      />
    );
    body = depositOnly ? (
      <BorrowReserveFormScopeContext.Provider value={RESERVE_FORM_SCOPE}>
        {content}
      </BorrowReserveFormScopeContext.Provider>
    ) : (
      content
    );
  }

  return (
    <Page scrollEnabled scrollProps={scrollProps}>
      <Page.Header
        // D206: in the window (768 px and wider) the done view has no title
        // bar; on native and in narrower windows it keeps it
        headerShown={isDoneFrame ? false : undefined}
        title={
          hasActionTitle
            ? actionText
            : symbol ||
              intl.formatMessage({ id: ETranslations.defi_manage_position })
        }
        headerTitle={hasActionTitle ? renderActionTitle : undefined}
        // The phone's one-side done view keeps History on the right (P268, P269)
        headerRight={
          borrowDone && !(isPhoneSheet && isOneSideWindow)
            ? undefined
            : headerRight
        }
      />
      <Page.Body>
        <EarnFormPageTouchContext.Provider value={pageTouchTarget}>
          {body}
        </EarnFormPageTouchContext.Provider>
      </Page.Body>
    </Page>
  );
};

function BorrowManagePositionWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <BorrowManagePosition />
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default BorrowManagePositionWithProvider;
