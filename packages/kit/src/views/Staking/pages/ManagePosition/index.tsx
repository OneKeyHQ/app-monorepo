import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { Page, XStack, YStack, rootNavigationRef } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import {
  EarnFormPageTouchContext,
  useEarnFormPageTouch,
} from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ERootRoutes,
  ETabEarnRoutes,
  type IEarnWindowScope,
  type IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { type ISupportedSymbol } from '@onekeyhq/shared/types/earn';
import type {
  IEarnAssetClass,
  IEarnAssetPick,
} from '@onekeyhq/shared/types/earn/earnAssetSelect';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type {
  IEarnUtmParams,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { getDepositRoute } from '../../../Earn/components/desktopHome/desktopCatalog';
import { EarnAccountMarketsError } from '../../../Earn/components/desktopHome/EarnAccountMarketsError';
import { getEarnDoneReturn } from '../../../Earn/components/desktopHome/earnGuide.utils';
import {
  EARN_HEADER_PICK_STYLE,
  EarnHeaderOffersSide,
} from '../../../Earn/components/desktopHome/EarnHeaderPick';
import { useIsEarnPhoneSheet } from '../../../Earn/earnPhoneRollout';
import { EarnProviderMirror } from '../../../Earn/EarnProviderMirror';
import { EarnNavigation } from '../../../Earn/earnUtils';
import {
  leaveEarnWindowFor,
  useEarnWindowScope,
} from '../../../Earn/earnWindowReturn';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
  useIsEarnWindowColumns,
} from '../../../Earn/hooks/useEarnLayout';
import { useEarnSelectorRevision } from '../../../Earn/hooks/useEarnSelectorRevision';
import { EarnAssetPickTrigger } from '../../../Earn/pages/EarnAssetSelect/EarnAssetPickTrigger';
import { useDeferredAssetSelect } from '../../../Earn/pages/EarnAssetSelect/useDeferredAssetSelect';
import { holdingMenuTokens } from '../../../Earn/pages/EarnRouter/earnCatalogAssets';
import {
  catalogFrameKey,
  readFirstFrame,
} from '../../../Earn/pages/EarnRouter/earnFirstFrameCache';
import { EarnServerOrderDepositContext } from '../../../Earn/pages/EarnRouter/earnFormRunning';
import { EarnOfferPreviewProvider } from '../../../Earn/pages/EarnRouter/EarnOfferPreview';
import {
  EarnOfferRow,
  EarnOffersDeposit,
} from '../../../Earn/pages/EarnRouter/EarnOffersDeposit';
import {
  findOffer,
  pickBetterOffer,
} from '../../../Earn/pages/EarnRouter/earnRouter.utils';
import {
  EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH,
  getEarnManagePositionModalSize,
  isEarnDoneWindowFrame,
  isEarnFixedManageWindow,
} from '../../../Earn/pages/EarnRouter/earnRouterModalSize';
import {
  getOfferLogo,
  getOfferTarget,
  useEarnRouterOffers,
} from '../../../Earn/pages/EarnRouter/EarnRouterOffer';
import { EarnWithdrawDone } from '../../../Earn/pages/EarnRouter/EarnWithdrawDone';
import {
  matchesOfferAssetPick,
  useEarnNetworkAssets,
} from '../../../Earn/pages/EarnRouter/useEarnNetworkAssets';
import { earnPortfolioAccountScope } from '../../../Earn/utils/portfolioAccountScope';
import { EarnFormLeavingContext } from '../../components/EarnFooterFade';
import { EarnFormActionPlacementContext } from '../../components/EarnFormFooter';
import { EarnOutcomeCarryContext } from '../../components/UniversalStake/EarnFormSummary';
import { EarnWithdrawPhoneLayout } from '../../components/UniversalWithdraw/phone/EarnWithdrawPhoneLayout';
import { useIsEarnPhoneWithdraw } from '../../components/UniversalWithdraw/phone/useIsEarnPhoneWithdraw';
import { getWithdrawDoneHeaderControls } from '../../components/UniversalWithdraw/phone/withdrawDoneHeaderControls';
import { useCommittedEarnScopeGuard } from '../../hooks/useCommittedEarnScopeGuard';
import {
  easeModalHeightChanges,
  useFitModalHeight,
} from '../../hooks/useFitModalHeight';

import { HeaderRightView } from './components/HeaderRight';
import { ManageActionTitle } from './components/ManageActionTitle';
import {
  type IManagePositionPayWith,
  type IManagePositionProtocolSwitchConfig,
  ManagePositionContent,
} from './components/ManagePositionContent';
import {
  readEarnOffersRouteParam,
  readManageRouteParams,
} from './manageRouteParams';
import { useWithdrawContinuation } from './useWithdrawContinuation';

import type { IHeaderRightViewProps } from './components/HeaderRight';
import type { IWithdrawSuccessInfo } from './components/WithdrawSection';
import type { IEarnDesktopHoldOffer } from '../../../Earn/components/desktopHome/earnDesktopHome.utils';
import type { IEarnDepositDoneInfo } from '../../../Earn/pages/EarnRouter/EarnDepositDone';
import type { IEarnOutcome } from '../../components/UniversalStake/EarnFormSummary';

type ISelectedProtocol = {
  networkId: string;
  provider: string;
  vault?: string;
};

// Every deposit here can be paid with another token the wallet holds
const PAY_WITH: IManagePositionPayWith = {};
// Once a deposit is out the form fades this long, then the done view
const FORM_OUT_MS = 150;
// Growing into the full router, the columns fade in this long after the
// window starts taking its size (the navigator's 250 ms), as it lands
const ROUTER_GROW_MS = 200;
const NARROW_PICK_TITLE_STYLE = { flexShrink: 1, minWidth: 0 } as const;
const NARROW_PICK_RIGHT_STYLE = {
  flexGrow: 1,
  flexBasis: 'auto',
  flexShrink: 0,
  marginLeft: 12,
} as const;

function getProtocolKey(protocol: ISelectedProtocol) {
  return `${protocol.provider.toLowerCase()}-${protocol.networkId}-${protocol.vault ?? ''}`;
}

function createSelectedProtocolFromItem(
  item: IStakeProtocolListItem,
): ISelectedProtocol {
  return {
    networkId: item.network.networkId,
    provider: item.provider.name,
    vault: earnUtils.shouldSendEarnProtocolVault({
      providerName: item.provider.name,
    })
      ? item.provider.vault
      : undefined,
  };
}

function getProtocolItemKey(item: IStakeProtocolListItem) {
  return getProtocolKey(createSelectedProtocolFromItem(item));
}

const ManagePositionPage = () => {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.ManagePosition
  >();
  // The Earn window's params as the app hands them: a web link's repeated
  // key comes as an array, never taken for them
  const routeOffers = readEarnOffersRouteParam(route.params.earnOffers);
  const isFullRouter = Boolean(routeOffers?.wide);
  const isFixedDesktopWindow = isEarnFixedManageWindow(route.params);
  // The Earn window keeps the fixed size its route sets, what it holds
  // scrolling inside; otherwise the modal is as tall as its form
  const { modalContentMaxHeight } = getEarnManagePositionModalSize(
    route.params,
  );
  const fitModalRef = useFitModalHeight(
    modalContentMaxHeight === undefined,
    undefined,
    modalContentMaxHeight,
  );
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { isCurrent: isSideReceiptCurrent } = useEarnSelectorRevision();
  // The Earn guide opened this window: its step cards show in it (GUIDE-01)
  const isGuideWindow = Boolean(routeOffers?.guide);
  // A deposit went out from it: no deposit card until the position lands
  const [isGuideDepositSent, setIsGuideDepositSent] = useState(false);

  const resolvedParams = useMemo<{
    accountId: string;
    indexedAccountId: string | undefined;
    symbol: ISupportedSymbol;
    tokenImageUri: string | undefined;
    enableProtocolSwitch: boolean;
    initialProtocol: ISelectedProtocol;
    initialTab: 'deposit' | 'withdraw';
    // The one side shown, when the entry named it
    side: 'deposit' | 'withdraw' | undefined;
    onStakeWithdrawSuccess: (() => void) | undefined;
    utm: IEarnUtmParams | undefined;
  }>(() => {
    const {
      networkId,
      symbol,
      provider,
      vault,
      tokenImageUri,
      enableProtocolSwitch,
      tab,
      onStakeWithdrawSuccess,
      utm,
    } = route.params;

    return {
      accountId: selectedAccount.othersWalletAccountId || '',
      indexedAccountId:
        selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id,
      symbol: symbol as ISupportedSymbol,
      tokenImageUri,
      enableProtocolSwitch: !!enableProtocolSwitch,
      initialProtocol: {
        networkId,
        provider,
        vault,
      },
      ...readManageRouteParams({ tab, onStakeWithdrawSuccess, utm }),
    };
  }, [activeAccount, route.params, selectedAccount]);

  const initialProtocolKey = useMemo(
    () => getProtocolKey(resolvedParams.initialProtocol),
    [resolvedParams.initialProtocol],
  );
  const initialProtocolKeyRef = useRef(initialProtocolKey);
  const [selectedProtocol, setSelectedProtocol] = useState<ISelectedProtocol>(
    resolvedParams.initialProtocol,
  );
  const [selectedTab, setSelectedTab] = useState<'deposit' | 'withdraw'>(
    resolvedParams.initialTab,
  );
  const [directPayKey, setDirectPayKey] = useState<string | undefined>(
    route.params.payKey,
  );
  useEffect(() => {
    setDirectPayKey(route.params.payKey);
  }, [route.params.payKey]);
  const directPayWith = useMemo<IManagePositionPayWith>(
    () =>
      route.params.payKey || directPayKey
        ? {
            selectedKey: directPayKey,
            onSelectedKeyChange: setDirectPayKey,
          }
        : PAY_WITH,
    [directPayKey, route.params.payKey],
  );

  useEffect(() => {
    if (initialProtocolKeyRef.current !== initialProtocolKey) {
      initialProtocolKeyRef.current = initialProtocolKey;
      setSelectedProtocol(resolvedParams.initialProtocol);
    }
  }, [initialProtocolKey, resolvedParams.initialProtocol]);

  useEffect(() => {
    setSelectedTab(resolvedParams.initialTab);
  }, [initialProtocolKey, resolvedParams.initialTab]);

  const {
    accountId,
    indexedAccountId,
    symbol,
    tokenImageUri,
    enableProtocolSwitch,
    side,
    onStakeWithdrawSuccess,
    utm,
  } = resolvedParams;
  const sideReceiptScope = useCommittedEarnScopeGuard(
    JSON.stringify([getProtocolKey(selectedProtocol), symbol, side]),
  );
  const isCurrentSideReceipt = useCallback(
    () => sideReceiptScope.isCurrent() && isSideReceiptCurrent(),
    [isSideReceiptCurrent, sideReceiptScope],
  );
  const windowScope = useEarnWindowScope({
    accountId: accountId || undefined,
    indexedAccountId,
    networkId: selectedProtocol.networkId,
  });

  const navigation = useAppNavigation();
  const intl = useIntl();
  // Opened for the token's offers on a network (a home row), or switched to
  // them by a withdrawal's better rate
  const [offersEntry, setOffersEntry] = useState<
    | {
        offerKey?: string;
        depositRoute?: string;
        amount?: string;
        offerOnly?: boolean;
        wide?: boolean;
        tokenImageUri?: string;
        payKey?: string;
        draftOwner?: { accountId: string; ownerToken: string };
        fromVaultPage?: boolean;
      }
    | undefined
  >(
    // A web link hands its params through as written: only an object is an
    // entry
    typeof routeOffers === 'object' ? routeOffers : undefined,
  );
  // The router: the title picks what to earn on, a token or a kind of token
  // compared across its tokens on this network. A details page's own
  // deposit (that offer alone) keeps its token
  const isRouter = Boolean(offersEntry && !offersEntry.offerOnly);
  const routeAssetClass = routeOffers?.assetClass;
  // On every network where the entry asks for it (a home row, by token since
  // 11-05), else on the route's network
  const [assetPick, setAssetPick] = useState<IEarnAssetPick>(() => {
    if (routeOffers?.assetPick) return routeOffers.assetPick;
    const pickNetworkId = routeOffers?.allNetworks
      ? undefined
      : route.params.networkId;
    return routeAssetClass
      ? { kind: 'class', assetClass: routeAssetClass, networkId: pickNetworkId }
      : { kind: 'token', symbol, networkId: pickNetworkId };
  });
  const handleAssetPick = useCallback((pick: IEarnAssetPick) => {
    // The form under the title is built again around the new offers
    easeModalHeightChanges();
    setAssetPick(pick);
  }, []);
  // A form showing one side hands its History and quote controls up here,
  // for the modal's header
  const [headerControls, setHeaderControls] =
    useState<IHeaderRightViewProps | null>(null);
  // What the side's form last lifted: the phone's done view keeps its
  // History once the form is gone (P268, P269)
  const [sideHeaderControls, setSideHeaderControls] =
    useState<IHeaderRightViewProps | null>(null);
  const handleSideHeaderRightChange = useCallback(
    (view: IHeaderRightViewProps | null) => {
      setHeaderControls(view);
      // A loading form's stand-in and the form leaving keep the last ones
      if (view && !view.historyInactive) {
        setSideHeaderControls(view);
      }
    },
    [],
  );
  // The token's offers on this network, for a modal opened on one side of a
  // position: its own offer names the protocol under the amount box, and a
  // withdrawal checks them for a better rate. Read while the form is open,
  // so the better rate is there the moment the withdrawal goes out
  const { offers: networkOffers, isLoaded: isNetworkOffersLoaded } =
    useEarnRouterOffers({
      symbol,
      networkId: selectedProtocol.networkId,
      enabled: Boolean(side) && !offersEntry,
    });
  const positionOffer = useMemo(
    () =>
      isNetworkOffersLoaded
        ? findOffer({
            offers: networkOffers,
            provider: selectedProtocol.provider,
            vault: selectedProtocol.vault,
          })
        : undefined,
    [
      isNetworkOffersLoaded,
      networkOffers,
      selectedProtocol.provider,
      selectedProtocol.vault,
    ],
  );
  // A withdrawal leaves the token in the wallet: if the same token earns
  // more elsewhere on this network, that offer shows once it is out
  const { from, better } = useMemo(
    () =>
      side === 'withdraw' && isNetworkOffersLoaded
        ? pickBetterOffer({
            offers: networkOffers,
            provider: selectedProtocol.provider,
            vault: selectedProtocol.vault,
          })
        : {},
    [
      isNetworkOffersLoaded,
      networkOffers,
      selectedProtocol.provider,
      selectedProtocol.vault,
      side,
    ],
  );
  const { result: network } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetworkSafe({
        networkId: selectedProtocol.networkId,
      }),
    [selectedProtocol.networkId],
  );
  // What Earn pays on, token by token on every network: the title's
  // selector lists it, and the offers come from it
  const networkAssets = useEarnNetworkAssets({ enabled: isRouter });
  const pickNetwork = assetPick.networkId
    ? networkAssets.networkById.get(assetPick.networkId)
    : undefined;
  // A transaction that went out: the form (its footer and the header's
  // History with it) fades, then the done view takes its place
  const reduceMotion = useReducedMotion();
  const [isFormLeaving, setIsFormLeaving] = useState(false);
  // A deposit or a swap under way holds the title's pick still (D205)
  const [isFormRunning, setIsFormRunning] = useState(false);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(doneTimerRef.current), []);
  const leaveFormThen = useCallback(
    (showDone: () => void) => {
      if (reduceMotion) {
        showDone();
        return;
      }
      setIsFormLeaving(true);
      clearTimeout(doneTimerRef.current);
      doneTimerRef.current = setTimeout(() => {
        showDone();
        setIsFormLeaving(false);
      }, FORM_OUT_MS);
    },
    [reduceMotion],
  );
  // One offer's window growing into the full router: the form fades, the
  // window takes the router's size (the navigator eases its width, the
  // height eases as fitting stops) and the columns fade in as it lands
  const growIntoRouter = useCallback(
    (grow: () => void) => {
      if (reduceMotion) {
        grow();
        return;
      }
      setIsFormLeaving(true);
      clearTimeout(doneTimerRef.current);
      doneTimerRef.current = setTimeout(() => {
        grow();
        doneTimerRef.current = setTimeout(
          () => setIsFormLeaving(false),
          ROUTER_GROW_MS,
        );
      }, FORM_OUT_MS);
    },
    [reduceMotion],
  );
  // A kind of token, or a token's several offers, are the full router's:
  // one offer's window grows into it, and the full router stays as it is
  const isWideScreen = useIsEarnWindowColumns();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  // The phone design's panel: the pick in the title, its network on the
  // Offers page (P410, P412)
  const isPhoneSheet = useIsEarnPhoneSheet();
  // The phone design's withdraw sheet (P251-P270), once Phase 2 ships
  const isPhoneWithdrawSheet = useIsEarnPhoneWithdraw() && side === 'withdraw';
  const handlePickAsset = useCallback(
    (pick: IEarnAssetPick) => {
      const earnOffers = routeOffers;
      const listsOffers =
        pick.kind === 'class' ||
        (
          networkAssets.offersBySymbol.get(pick.symbol.toLowerCase()) ?? []
        ).filter((offer) => matchesOfferAssetPick(offer, pick)).length > 1;
      if (earnOffers?.wide || !listsOffers) {
        handleAssetPick(pick);
        return;
      }
      growIntoRouter(() => {
        handleAssetPick(pick);
        navigation.setParams({ earnOffers: { ...earnOffers, wide: true } });
      });
    },
    [
      growIntoRouter,
      handleAssetPick,
      navigation,
      networkAssets.offersBySymbol,
      routeOffers,
    ],
  );
  // Where the window can't hold the offers beside the form, the full router
  // keeps the usual width, its offers under the form
  const isColumns = isFullRouter && isWideScreen;
  useEffect(() => {
    const earnOffers = routeOffers;
    if (earnOffers?.wide && Boolean(earnOffers.narrow) === isWideScreen) {
      navigation.setParams({
        earnOffers: { ...earnOffers, narrow: !isWideScreen },
      });
    }
  }, [isWideScreen, navigation, routeOffers]);
  const handleOpenAssetSelect = useCallback(() => {
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnRouterAssetSelect,
      params: {
        purpose: 'earn',
        // Named as the field that opens it is ("Earn" over the pick), the
        // way the Loans window's lists carry their fields' words (11-11)
        title: intl.formatMessage({ id: ETranslations.earn_title }),
        tokens: networkAssets.tokens,
        resolveContract: networkAssets.resolveContract,
        getContractBalance: networkAssets.getContractBalance,
        incompleteCatalogNetworks: networkAssets.incompleteCatalogNetworks,
        networks: networkAssets.networks,
        selected: assetPick,
        onSelect: (pick: IEarnAssetPick) => {
          if (isSideReceiptCurrent()) handlePickAsset(pick);
        },
      },
    });
  }, [
    assetPick,
    handlePickAsset,
    isSideReceiptCurrent,
    intl,
    navigation,
    networkAssets.networks,
    networkAssets.resolveContract,
    networkAssets.getContractBalance,
    networkAssets.incompleteCatalogNetworks,
    networkAssets.tokens,
  ]);
  // Details closes the window for an offer's page. Back from that page opens
  // it again as it was left: what the title picked, the offer, the amount
  // and Pay with's token (demo 10-30)
  const isPickCatalogReady = useCallback(
    () =>
      Boolean(networkAssets.catalogSettled ?? networkAssets.isLoaded) &&
      (!networkAssets.hasCatalogError || networkAssets.tokens.length > 0),
    [networkAssets],
  );
  const { pending: pendingAssetPick, request: requestAssetPick } =
    useDeferredAssetSelect({
      scope: JSON.stringify([accountId, indexedAccountId, windowScope]),
      ready: isPickCatalogReady,
      open: handleOpenAssetSelect,
    });
  const openReadyAssetSelect = useCallback(
    () => requestAssetPick('earn'),
    [requestAssetPick],
  );
  const handleLeaveForDetails = useCallback(
    (
      page:
        | ETabEarnRoutes.BorrowReserveDetails
        | ETabEarnRoutes.EarnProtocolDetails,
      left: {
        offerKey: string;
        depositRoute?: string;
        networkId: string;
        amount?: string;
        payKey?: string;
        accountId?: string;
      },
    ) => {
      // Navigating back from staking protocol details returns to the underlying
      // Earn list instead of re-opening the closed subscribe modal (OK-69014).
      if (page === ETabEarnRoutes.EarnProtocolDetails) return;
      const pickedSymbol =
        assetPick.kind === 'token' ? assetPick.symbol : undefined;
      const pickedLogo = pickedSymbol
        ? networkAssets.tokens.find(
            (token) =>
              token.symbol.toLowerCase() === pickedSymbol.toLowerCase(),
          )?.logoURI
        : undefined;
      let scope: IEarnWindowScope | undefined;
      if (left.accountId) {
        scope =
          windowScope &&
          'accountId' in windowScope &&
          windowScope.accountId === left.accountId
            ? { ...windowScope, networkId: left.networkId }
            : { accountId: left.accountId, networkId: left.networkId };
      } else if (windowScope && 'anonymous' in windowScope) {
        scope = { anonymous: true, networkId: left.networkId };
      }
      if (!scope) return;
      leaveEarnWindowFor(
        page,
        {
          screen: EModalStakingRoutes.ManagePosition,
          params: {
            // The offer's network; the pick's networks come back with it
            networkId: left.networkId,
            symbol: pickedSymbol ?? symbol,
            provider: '',
            tab: 'deposit',
            tokenImageUri:
              pickedLogo || offersEntry?.tokenImageUri || tokenImageUri,
            earnOffers: {
              ...routeOffers,
              offerKey: left.offerKey,
              depositRoute: left.depositRoute,
              amount: left.amount,
              payKey: left.payKey,
              draftOwner:
                'accountId' in scope && scope.ownerToken
                  ? { accountId: scope.accountId, ownerToken: scope.ownerToken }
                  : undefined,
              assetClass:
                assetPick.kind === 'class' ? assetPick.assetClass : undefined,
              allNetworks: !assetPick.networkId,
              assetPick,
            },
          },
        },
        scope,
      );
    },
    [
      assetPick,
      networkAssets.tokens,
      offersEntry?.tokenImageUri,
      routeOffers,
      symbol,
      tokenImageUri,
      windowScope,
    ],
  );
  // One side of a position names its protocol as the token's offers modal
  // does: the deposit side with the rate in it, so the card above the button
  // needn't; the withdraw side by its name alone, as the rate and TVL pick
  // where to deposit, not what to take out (OK-69219)
  const positionRow = positionOffer ? (
    <EarnOfferRow
      offer={positionOffer}
      networkLogoURI={network?.logoURI}
      showRate={side !== 'withdraw'}
    />
  ) : undefined;
  // The better rate opens here, in this modal, with what was withdrawn: the
  // token has two offers here at least, so the window grows into the full
  // router, that offer picked
  const { withdrawn, handleWithdrawn, handleDepositBetter, depositDisabled } =
    useWithdrawContinuation({
      better,
      depositSymbol: symbol,
      // The receipt names the position's own offer where no better rate was
      // picked against it (Lido, Pendle, a validator)
      from: from ?? positionOffer,
      leaveFormThen,
      growIntoRouter,
      onUnavailable: () => navigation.popStack(),
      onAbortGrow: () => setIsFormLeaving(false),
      onContinue: (receipt) => {
        if (receipt.offer.catalogAsset) {
          setAssetPick({
            kind: 'token',
            symbol,
            assetId: receipt.offer.catalogAsset.assetId,
            networkId: selectedProtocol.networkId,
          });
        }
        setOffersEntry({
          offerKey: receipt.offer.key,
          depositRoute: isEarnDesktopDesignPlatform()
            ? getDepositRoute(receipt.offer, symbol)
            : undefined,
          amount: receipt.amount,
          tokenImageUri: receipt.tokenImageUri,
        });
        navigation.setParams({
          earnOffers: { ...routeOffers, wide: true },
        });
      },
    });

  // D206 in the window (768 px and wider): no title bar, the done view
  // centred. On native and in narrower windows the title bar stays and the
  // done view starts at the top (12-06 Q2 rule 1)
  const isDoneFrame = isEarnDoneWindowFrame({
    isDone: Boolean(withdrawn),
    isEarnDesktopDesign,
  });
  const { pageTouchTarget, pageTouchProps } = useEarnFormPageTouch();
  // The page keeps its scroll at every width, switched off beside the columns
  // (each scrolls by itself, filling the window): one structure, so a window
  // resized past 1024 px keeps the card, Pay with and the amount
  const pageScrollProps = useMemo(() => {
    if (isColumns) {
      return {
        ...pageTouchProps,
        scrollEnabled: false,
        contentContainerStyle: { flex: 1 },
      };
    }
    if (isDoneFrame) {
      return { ...pageTouchProps, contentContainerStyle: { flexGrow: 1 } };
    }
    return pageTouchProps;
  }, [isDoneFrame, isColumns, pageTouchProps]);
  // The positions page, the way the details page's Positions link opens it:
  // the deposit is among them there. Native closes any remaining modal stack
  // first, as the positions page opens in the tab under it.
  const openDepositPortfolio = useCallback(
    (provider: string | undefined, shouldCloseWindow: boolean) => {
      const focusProtocols = provider ? [provider.toLowerCase()] : undefined;
      if (platformEnv.isNative) {
        const topRootRoute = rootNavigationRef.current
          ?.getRootState?.()
          ?.routes.at(-1);
        if (shouldCloseWindow || topRootRoute?.name === ERootRoutes.Modal) {
          navigation.popStack();
        }
        EarnNavigation.pushToEarnPositions(navigation, { focusProtocols });
        return;
      }
      if (shouldCloseWindow) {
        navigation.pop();
      }
      void EarnNavigation.popToEarnHome(navigation, {
        tab: 'portfolio',
        focusProtocols,
      });
    },
    [navigation],
  );
  // Once a deposit is out, close the large form modal (except in the guide
  // window, where the guide stays underneath waiting for the position) and
  // present the compact shared transaction result dialog.
  const showDepositDone = useCallback(
    (info: IEarnDepositDoneInfo, isReceiptCurrent: () => boolean) => {
      if (!isReceiptCurrent()) return;
      const doneProvider = offersEntry
        ? info.provider
        : selectedProtocol.provider;
      const returnTarget = getEarnDoneReturn({
        isGuideWindow,
        isDepositDone: true,
        wasWide: Boolean(routeOffers?.wide),
      });
      const keepsManageWindowOpen = returnTarget !== 'close';
      if (info.serverOrderNavigatedToPortfolio) {
        return;
      }
      if (!keepsManageWindowOpen) {
        navigation.pop();
      }
      if (info.skipDepositDoneDialog) {
        return;
      }
      const portfolioLabel = intl.formatMessage({
        id: ETranslations.earn_my_portfolio__title,
      });
      void import('../../../Earn/pages/EarnRouter/EarnDepositDone').then(
        ({ showEarnDepositDoneDialog }) =>
          showEarnDepositDoneDialog({
            info: {
              ...info,
              accountId: info.accountId || accountId,
              networkId: info.networkId || selectedProtocol.networkId,
            },
            portfolioLabel,
            onPortfolio: () =>
              openDepositPortfolio(doneProvider, keepsManageWindowOpen),
          }),
      );
    },
    [
      accountId,
      intl,
      isGuideWindow,
      navigation,
      offersEntry,
      openDepositPortfolio,
      routeOffers?.wide,
      selectedProtocol.networkId,
      selectedProtocol.provider,
    ],
  );
  const handleOffersDeposited = useCallback(
    (
      _amount: string,
      info: IEarnDepositDoneInfo,
      isReceiptCurrent: () => boolean,
    ) => {
      // The page that opened the window refreshes, as after a position's own
      // deposit (VAULT-07 step 2)
      onStakeWithdrawSuccess?.();
      if (isGuideWindow && isReceiptCurrent()) setIsGuideDepositSent(true);
      showDepositDone(info, isReceiptCurrent);
    },
    [isGuideWindow, onStakeWithdrawSuccess, showDepositDone],
  );
  // The figure the form showed for the amount, read as the deposit lands
  const sideOutcomeCarry = useMemo<{ current?: IEarnOutcome }>(() => ({}), []);
  // A box with no amount left (emptied, also by a pick in Pay with, or "0."
  // after a Backspace) has no figures to carry to the next form, as in the
  // deposit modal
  const handleSideAmountChange = useCallback(
    (value: string) => {
      if (!new BigNumber(value).gt(0)) {
        sideOutcomeCarry.current = undefined;
      }
    },
    [sideOutcomeCarry],
  );
  const handleSideDeposited = useCallback(
    (amount?: string, info?: IWithdrawSuccessInfo) => {
      if (!isCurrentSideReceipt()) return;
      if (!amount) {
        navigation.popStack();
        return;
      }
      showDepositDone(
        {
          amount,
          symbol: info?.symbol || symbol,
          target: positionOffer
            ? getOfferTarget(positionOffer)
            : getEarnProviderDisplayName(selectedProtocol.provider),
          targetLogoURI: positionOffer
            ? getOfferLogo(positionOffer)
            : undefined,
          outcome: isEarnDesktopDesignPlatform()
            ? info?.receiptOutcome
            : sideOutcomeCarry.current,
          ...(info?.accountId ? { accountId: info.accountId } : undefined),
          ...(info?.txid ? { txid: info.txid } : undefined),
          ...(info?.expectedAccountAddress
            ? { expectedAccountAddress: info.expectedAccountAddress }
            : undefined),
          ...(info?.skipDepositDoneDialog
            ? { skipDepositDoneDialog: true }
            : undefined),
          ...(info?.serverOrderNavigatedToPortfolio
            ? { serverOrderNavigatedToPortfolio: true }
            : undefined),
        },
        isCurrentSideReceipt,
      );
    },
    [
      navigation,
      isCurrentSideReceipt,
      positionOffer,
      selectedProtocol.provider,
      showDepositDone,
      sideOutcomeCarry,
      symbol,
    ],
  );
  // Done goes back to where the modal was opened, on every platform (12-06
  // Q2 rule 2)
  const handleDone = useCallback(() => {
    navigation.pop();
  }, [navigation]);
  // The offer the window was opened for is a vault its offers don't list
  // (withdraw-only, or no longer listed): that vault's own form, never
  // another vault's (VAULT-07 step 4)
  const handleOfferMissing = useCallback(
    (vault: { networkId: string; provider: string; vault?: string }) => {
      setSelectedProtocol({
        networkId: vault.networkId,
        provider: vault.provider,
        vault: vault.vault,
      });
      setOffersEntry(undefined);
    },
    [],
  );
  // The desktop design's Compare all: the home's list of the kind (D130)
  const handleCompareClass = useCallback(
    (assetClass: IEarnAssetClass) => {
      navigation.popStack();
      void EarnNavigation.popToEarnHome(navigation, {
        openCategory: assetClass,
      });
    },
    [navigation],
  );

  const loadSwitchProtocols =
    enableProtocolSwitch && !(isEarnDesktopDesign && offersEntry);
  const { result: protocols, isLoading: isProtocolListLoading } =
    usePromiseResult(
      async () => {
        // Protocol switching is symbol-based and can still work for HD/HW
        // accounts where only indexedAccountId is available.
        if (!loadSwitchProtocols) {
          return [];
        }

        return backgroundApiProxy.serviceStaking.getProtocolList({
          symbol,
          accountId,
          indexedAccountId,
        });
      },
      [accountId, loadSwitchProtocols, indexedAccountId, symbol],
      {
        initResult: [],
        watchLoading: true,
      },
    );

  const currentProtocol = useMemo(
    () =>
      protocols.find(
        (item) => getProtocolItemKey(item) === getProtocolKey(selectedProtocol),
      ),
    [protocols, selectedProtocol],
  );

  const handleProtocolSelect = useCallback(
    (protocol: IStakeProtocolListItem) => {
      const nextProtocol = createSelectedProtocolFromItem(protocol);

      setSelectedProtocol((currentSelection) => {
        if (getProtocolKey(currentSelection) === getProtocolKey(nextProtocol)) {
          return currentSelection;
        }

        return nextProtocol;
      });
    },
    [],
  );

  const stakeProtocolSwitchConfig = useMemo<
    IManagePositionProtocolSwitchConfig | undefined
  >(() => {
    if (!enableProtocolSwitch) {
      return undefined;
    }

    return {
      currentProtocol,
      indexedAccountId,
      isLoading: isProtocolListLoading,
      protocols,
      selectedProtocol,
      onProtocolSelect: handleProtocolSelect,
    };
  }, [
    currentProtocol,
    enableProtocolSwitch,
    handleProtocolSelect,
    indexedAccountId,
    isProtocolListLoading,
    protocols,
    selectedProtocol,
  ]);

  const frameOwner = earnPortfolioAccountScope({
    account: activeAccount.account,
    indexedAccountId: activeAccount.indexedAccount?.id,
  });
  const menuTokens = useMemo(() => {
    const { tokens, catalogAccountNetworks } = networkAssets;
    const offerKey = offersEntry?.offerKey;
    if (!isEarnDesktopDesign || !catalogAccountNetworks || !offerKey)
      return tokens;
    return holdingMenuTokens(
      tokens,
      readFirstFrame<IEarnDesktopHoldOffer[]>(
        catalogFrameKey(frameOwner, symbol, offerKey),
      ),
      catalogAccountNetworks,
    );
  }, [
    frameOwner,
    isEarnDesktopDesign,
    networkAssets,
    offersEntry?.offerKey,
    symbol,
  ]);
  const renderPick = useCallback(
    (
      variant: 'pill' | 'header' | 'headerNetwork',
      lead?: string,
      isLeading?: boolean,
    ) =>
      isRouter && offersEntry ? (
        <EarnAssetPickTrigger
          variant={variant}
          lead={lead}
          isLeading={isLeading}
          pick={assetPick}
          tokens={
            variant === 'headerNetwork' ? menuTokens : networkAssets.tokens
          }
          networks={networkAssets.networks}
          purpose="earn"
          fallbackLogoURI={offersEntry.tokenImageUri ?? tokenImageUri}
          networkLogoURI={pickNetwork?.logoURI}
          networkName={pickNetwork?.name}
          onPress={openReadyAssetSelect}
          loading={Boolean(pendingAssetPick && !networkAssets.hasCatalogError)}
          disabled={isFormRunning}
          onPickNetwork={(networkId) =>
            handlePickAsset(
              assetPick.kind === 'token' &&
                assetPick.contractAddress &&
                networkId !== assetPick.networkId
                ? {
                    kind: 'token',
                    symbol: assetPick.symbol,
                    assetId: assetPick.assetId,
                    networkId,
                  }
                : { ...assetPick, networkId },
            )
          }
        />
      ) : undefined,
    [
      assetPick,
      isFormRunning,
      openReadyAssetSelect,
      pendingAssetPick,
      networkAssets.hasCatalogError,
      handlePickAsset,
      isRouter,
      networkAssets.networks,
      menuTokens,
      networkAssets.tokens,
      offersEntry,
      pickNetwork?.logoURI,
      pickNetwork?.name,
      tokenImageUri,
    ],
  );
  const pickPill = renderPick('pill');
  // The phone design's network field stands on its Offers page (P413)
  const phoneNetworkField = useMemo(
    () => (isPhoneSheet ? renderPick('headerNetwork') : undefined),
    [isPhoneSheet, renderPick],
  );
  // isColumns stays listed: Tamagui updates gtMd and gtLg one at a time, so
  // a resize across both renders once with columns outside the desktop design
  const isPickInHeader =
    Boolean(pickPill) && (isColumns || isEarnDesktopDesign || isPhoneSheet);
  const isNarrowDesktopPick = isPickInHeader && !isColumns && !isPhoneSheet;
  // The wide window is named for what it does at the top left, and its two
  // picks stand over the offers they choose between (12-10)
  const isNamedWindow = isPickInHeader && isColumns && !isPhoneSheet;

  let body: ReactNode;
  if (offersEntry) {
    body = (
      <EarnOffersDeposit
        symbol={symbol}
        networkId={selectedProtocol.networkId}
        logoURI={offersEntry.tokenImageUri ?? tokenImageUri}
        offerKey={offersEntry.offerKey}
        depositRoute={offersEntry.depositRoute}
        vaultPageOfferKey={
          offersEntry.fromVaultPage ? offersEntry.offerKey : undefined
        }
        offerOnly={offersEntry.offerOnly}
        routesBeside={isFullRouter}
        amount={offersEntry.amount}
        startPayKey={offersEntry.payKey}
        draftOwner={offersEntry.draftOwner}
        onLeaveForDetails={isRouter ? handleLeaveForDetails : undefined}
        onHeaderRightChange={setHeaderControls}
        onRunningChange={setIsFormRunning}
        onCompareClass={handleCompareClass}
        onDeposited={handleOffersDeposited}
        isGuide={isGuideWindow}
        isGuideDepositSent={isGuideDepositSent}
        assetPick={isRouter ? assetPick : undefined}
        networkAssets={isRouter ? networkAssets : undefined}
        onAssetPickChange={isRouter ? handlePickAsset : undefined}
        onOpenAssetSelect={isRouter ? openReadyAssetSelect : undefined}
        pickPill={isPickInHeader ? undefined : pickPill}
        phoneNetworkField={phoneNetworkField}
        onOfferMissing={handleOfferMissing}
        utm={utm}
      />
    );
    body = <EarnOfferPreviewProvider>{body}</EarnOfferPreviewProvider>;
  } else if (withdrawn) {
    body = (
      <EarnWithdrawDone
        symbol={withdrawn.symbol ?? symbol}
        amount={withdrawn.amount}
        offer={withdrawn.offer}
        fromOffer={withdrawn.fromOffer}
        fromName={getEarnProviderDisplayName(selectedProtocol.provider)}
        fromLogoURI={withdrawn.providerLogoURI}
        isQueued={withdrawn.isQueued}
        claimableAt={withdrawn.claimableAt}
        networkId={selectedProtocol.networkId}
        networkName={network?.name}
        logoURI={withdrawn.tokenImageUri ?? tokenImageUri}
        networkLogoURI={network?.logoURI}
        onDone={handleDone}
        onDeposit={handleDepositBetter}
        depositDisabled={depositDisabled}
      />
    );
  } else {
    body = (
      // No key remount on protocol switch: useManagePage keeps stale data
      // while refetching, so the switcher / trade-or-buy / input stay put
      // and only the changed values update — no full skeleton flash on
      // switch.
      <EarnOutcomeCarryContext.Provider value={sideOutcomeCarry}>
        <ManagePositionContent
          showApyDetail={!positionRow}
          isInModalContext
          networkId={selectedProtocol.networkId}
          symbol={symbol}
          provider={selectedProtocol.provider}
          vault={selectedProtocol.vault}
          accountId={accountId}
          indexedAccountId={indexedAccountId}
          fallbackTokenImageUri={tokenImageUri}
          defaultTab={selectedTab}
          onTabChange={setSelectedTab}
          depositOnly={side === 'deposit'}
          withdrawOnly={side === 'withdraw'}
          payWith={side === 'withdraw' ? undefined : directPayWith}
          stakeProtocolSwitchConfig={stakeProtocolSwitchConfig}
          onStakeWithdrawSuccess={onStakeWithdrawSuccess}
          utm={utm}
          onWithdrawn={handleWithdrawn}
          onDeposited={side === 'deposit' ? handleSideDeposited : undefined}
          onAmountChange={handleSideAmountChange}
          onHeaderRightChange={handleSideHeaderRightChange}
          offerSwitch={positionRow}
        />
      </EarnOutcomeCarryContext.Provider>
    );
  }

  // The router is Earn's window, its pick heading the form
  const isDesktopWithdraw =
    isFixedDesktopWindow && side === 'withdraw' && !withdrawn;
  let title: string = symbol;
  if (isRouter && !withdrawn) {
    title = intl.formatMessage({
      id: isNamedWindow ? ETranslations.earn_deposit : ETranslations.earn_title,
    });
  } else if (isDesktopWithdraw) {
    title = intl.formatMessage({ id: ETranslations.global_withdraw });
  }

  const renderHeaderTitle = useCallback(
    () =>
      isNarrowDesktopPick ? (
        <XStack ai="center" gap="$3" minWidth={0} flexShrink={1}>
          <YStack minWidth={0} flexShrink={1}>
            {renderPick('header', title)}
          </YStack>
          <YStack minWidth={0} flexShrink={1}>
            {renderPick('headerNetwork')}
          </YStack>
        </XStack>
      ) : (
        renderPick('header', title)
      ),
    [isNarrowDesktopPick, renderPick, title],
  );
  const renderWithdrawTitle = useCallback(
    () => (
      <ManageActionTitle
        action={title}
        symbol={symbol}
        tokenImageUri={tokenImageUri}
      />
    ),
    [symbol, title, tokenImageUri],
  );
  const isIconOnlyHeader =
    isColumns ||
    isNarrowDesktopPick ||
    isDesktopWithdraw ||
    (isPhoneSheet && isPickInHeader);
  // The phone's withdraw sheet holds the form, then its done view; the better
  // rate's deposit form keeps its own panel layout
  const isPhoneWithdrawBody = isPhoneWithdrawSheet && !offersEntry;
  // Its done view keeps the form's History (P268, P269)
  const isPhoneWithdrawDone = isPhoneWithdrawBody && Boolean(withdrawn);
  const doneHeaderControls = useMemo(
    () =>
      isPhoneWithdrawDone
        ? getWithdrawDoneHeaderControls(sideHeaderControls)
        : null,
    [isPhoneWithdrawDone, sideHeaderControls],
  );
  // A loading form's clock holds the Earn window's place (D207); the phone
  // header waits for the form
  let shownHeaderControls = headerControls;
  if (doneHeaderControls) {
    shownHeaderControls = doneHeaderControls;
  } else if (headerControls?.historyInactive && !isIconOnlyHeader) {
    shownHeaderControls = null;
  }
  // The lazy tooltip replaces its trigger on first focus; mount the narrow
  // header's tooltip eagerly so keyboard activation retains focus.
  const renderHeaderRight = useCallback(() => {
    const controls = shownHeaderControls ? (
      <YStack
        opacity={isFormLeaving ? 0 : 1}
        transition="quick"
        animateOnly={ANIMATE_ONLY_OPACITY}
      >
        <HeaderRightView
          {...shownHeaderControls}
          historyIconOnly={isIconOnlyHeader}
          isDesktopOfferPicker={isNamedWindow || isNarrowDesktopPick}
          eagerHistoryTooltip={isNarrowDesktopPick}
        />
      </YStack>
    ) : null;
    return isPickInHeader && isColumns ? (
      <EarnHeaderOffersSide
        width={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH - 20}
        asset={isNamedWindow ? renderPick('header', undefined, false) : null}
        network={renderPick('headerNetwork')}
      >
        {controls}
      </EarnHeaderOffersSide>
    ) : (
      controls
    );
  }, [
    shownHeaderControls,
    isColumns,
    isFormLeaving,
    isIconOnlyHeader,
    isNamedWindow,
    isNarrowDesktopPick,
    isPickInHeader,
    renderPick,
  ]);

  const serverOrderDepositHost = useMemo(
    () => ({
      portfolioLabel: intl.formatMessage({
        id: ETranslations.earn_my_portfolio__title,
      }),
      getReceipt: () => ({
        target: positionOffer
          ? getOfferTarget(positionOffer)
          : getEarnProviderDisplayName(selectedProtocol.provider),
        targetLogoURI: positionOffer ? getOfferLogo(positionOffer) : undefined,
        provider: selectedProtocol.provider,
      }),
      onPortfolio: (doneProvider?: string) =>
        openDepositPortfolio(doneProvider ?? selectedProtocol.provider, true),
    }),
    [intl, openDepositPortfolio, positionOffer, selectedProtocol.provider],
  );

  const desktopHeaderTitle = isPickInHeader
    ? renderHeaderTitle
    : renderWithdrawTitle;
  return (
    // The form's footer is drawn by the page, outside the body below: it
    // reads this to fade with the form
    <EarnFormLeavingContext.Provider value={isFormLeaving}>
      {/* Beside the form, each column scrolls by itself and nothing else
          does */}
      <Page scrollEnabled scrollProps={pageScrollProps}>
        <Page.Header
          headerShown={isDoneFrame ? false : undefined}
          title={title}
          headerTitle={
            (isPickInHeader && !isNamedWindow) || isDesktopWithdraw
              ? desktopHeaderTitle
              : undefined
          }
          headerStyle={
            isPickInHeader && !isPhoneSheet ? EARN_HEADER_PICK_STYLE : undefined
          }
          headerTitleContainerStyle={
            isNarrowDesktopPick ? NARROW_PICK_TITLE_STYLE : undefined
          }
          headerRightContainerStyle={
            isNarrowDesktopPick ? NARROW_PICK_RIGHT_STYLE : undefined
          }
          headerRight={
            isPickInHeader || shownHeaderControls
              ? renderHeaderRight
              : undefined
          }
        />
        <Page.Body>
          {/* What the modal fits its height to, up to its usual size; the
              full router's columns fill its fixed one */}
          <YStack
            ref={fitModalRef}
            flex={isColumns || isDoneFrame ? 1 : undefined}
            jc={isDoneFrame ? 'center' : undefined}
            opacity={isFormLeaving ? 0 : 1}
            transition="quick"
            animateOnly={ANIMATE_ONLY_OPACITY}
          >
            {(pendingAssetPick ||
              (isRouter && networkAssets.incompleteCatalogNetworks)) &&
            networkAssets.hasCatalogError &&
            networkAssets.retryCatalog ? (
              <YStack px="$5" pt="$1">
                <EarnAccountMarketsError
                  title={
                    isRouter &&
                    networkAssets.incompleteCatalogNetworks &&
                    !pendingAssetPick
                      ? intl.formatMessage({
                          id: ETranslations.subsidy_records_partial__msg,
                        })
                      : undefined
                  }
                  onRetry={networkAssets.retryCatalog}
                  testID="earn-asset-catalog-retry"
                />
              </YStack>
            ) : null}
            <EarnFormActionPlacementContext.Provider
              value={isFixedDesktopWindow ? 'fixed' : 'footer'}
            >
              <EarnFormPageTouchContext.Provider value={pageTouchTarget}>
                <EarnServerOrderDepositContext.Provider
                  value={serverOrderDepositHost}
                >
                  {isPhoneWithdrawBody ? (
                    <EarnWithdrawPhoneLayout>{body}</EarnWithdrawPhoneLayout>
                  ) : (
                    body
                  )}
                </EarnServerOrderDepositContext.Provider>
              </EarnFormPageTouchContext.Provider>
            </EarnFormActionPlacementContext.Provider>
          </YStack>
        </Page.Body>
      </Page>
    </EarnFormLeavingContext.Provider>
  );
};

function ManagePositionPageWithProvider() {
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
          <ManagePositionPage />
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}

export default ManagePositionPageWithProvider;
