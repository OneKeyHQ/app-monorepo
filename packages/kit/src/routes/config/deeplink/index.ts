/* cspell:ignore Infini */
import * as Linking from 'expo-linking';
import { isString } from 'lodash';

import type { IDesktopOpenUrlEventData } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { perpsCommonConfigPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import type { IEOneKeyDeepLinkParams } from '@onekeyhq/shared/src/consts/deeplinkConsts';
import {
  EOneKeyDeepLinkPath,
  ONEKEY_APP_DEEP_LINK,
  ONEKEY_APP_DEEP_LINK_NAME,
  ONEKEY_PERPS_APP_LINK_HOST,
  ONEKEY_PERPS_TEST_APP_LINK_HOST,
  ONEKEY_STOCKS_APP_LINK_HOST,
  ONEKEY_STOCKS_TEST_APP_LINK_HOST,
  ONEKEY_SWAP_APP_LINK_HOST,
  ONEKEY_UNIVERSAL_LINK_HOST,
  ONEKEY_UNIVERSAL_TEST_LINK_HOST,
  WALLET_CONNECT_DEEP_LINK,
  WALLET_CONNECT_DEEP_LINK_NAME,
  WalletConnectUniversalLinkPath,
  hasUnsafeUrlChars,
} from '@onekeyhq/shared/src/consts/deeplinkConsts';
import {
  InvalidAccount,
  InvalidAddress,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAppUpdateRoutes,
  EModalRoutes,
  ERootRoutes,
  ETabMarketRoutes,
  ETabReferFriendsRoutes,
  ETabRoutes,
  ETabSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { parseMarketWidgetLinkUrl } from '@onekeyhq/shared/src/utils/marketWidgetUtils';
import { dismissNativeInAppBrowser } from '@onekeyhq/shared/src/utils/openUrlUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import { buildSwapTabNavigationParams } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IEarnUtmParams } from '@onekeyhq/shared/types/staking';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { reportInstallAttribution } from '../../../components/LastActivityTracker/installAttribution';
import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { EarnNavigation } from '../../../views/Earn/earnUtils';
import { urlAccountNavigation } from '../../../views/Home/pages/urlAccount/urlAccountUtils';
import { marketNavigation } from '../../../views/Market/marketUtils';
import { markMarketHomeDeeplinkEntry } from '../../../views/Market/utils/marketHomeEntryNavigation';
import { captureAndReportLoggerUtmParamsFromUrl } from '../loggerUtmParams';

import { isBinanceConnectDeepLink } from './binanceConnectDeepLink';
import { waitForDeepLinkNavigation } from './deepLinkNavigation';
import { registerHandler } from './handler';
import {
  handleReferralLandingUrl,
  isValidReferralCode,
  navigateToReferralLanding,
  parseReferralLandingUrl,
} from './referralLandingLink';

type IProcessDeepLinkParams = {
  url: string;
  parsedUrl: Linking.ParsedURL;
  deferNavigation?: boolean;
};

function getStringQueryParam(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.find((item): item is string => typeof item === 'string');
  }
  return undefined;
}

let pendingRedeemBitcoinVoucherInitialCode: string | undefined;
let redeemBitcoinVoucherOpenTask: Promise<void> | undefined;
let swapActivityOpenSequence = 0;

async function openSwapActivityOrder(orderKey: unknown) {
  if (typeof orderKey !== 'string' || !orderKey || orderKey.length > 256)
    return;
  swapActivityOpenSequence += 1;
  const sequence = swapActivityOpenSequence;
  await whenAppUnlocked();
  const order =
    await backgroundApiProxy.serviceLiveActivity.resolveOrderForDeepLink({
      orderKey,
    });
  if (sequence !== swapActivityOpenSequence) return;
  if (!order) {
    errorToastUtils.showToastOfError(
      new OneKeyLocalError({ key: ETranslations.global_no_results }),
    );
    return;
  }
  if (order.source === 'mock') {
    const { showSwapLiveActivityMockDetail } =
      await import('../../../views/Setting/pages/Tab/DevSettingsSection/SwapLiveActivityPanel');
    showSwapLiveActivityMockDetail(order.snapshot);
    return;
  }
  appGlobals.$rootAppNavigation?.pushModal(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapHistoryDetail,
    params: {
      liveActivityOrderKey: orderKey,
      txHistoryOrderId: order.history.swapInfo.orderId,
      txHistoryList: [order.history],
    },
  });
}

async function openRedeemBitcoinVoucherDialog(initialCode?: string) {
  pendingRedeemBitcoinVoucherInitialCode = initialCode;

  redeemBitcoinVoucherOpenTask ??= (async () => {
    try {
      await whenAppUnlocked();
      const { showRedemptionCenterDialog } =
        await import('../../../views/Redemption/components');
      if (platformEnv.isDesktop && resetUtils.getIsResetting()) return;
      showRedemptionCenterDialog({
        initialCode: pendingRedeemBitcoinVoucherInitialCode,
        source: 'deeplink',
      });
    } finally {
      pendingRedeemBitcoinVoucherInitialCode = undefined;
      redeemBitcoinVoucherOpenTask = undefined;
    }
  })();

  await redeemBitcoinVoucherOpenTask;
}

async function openPrimeInfiniSubscriptionFromDeepLink({
  navigation,
}: {
  navigation: NonNullable<typeof appGlobals.$rootAppNavigation>;
}) {
  await whenAppUnlocked();
  const isLoggedIn = await backgroundApiProxy.servicePrime.isLoggedIn();
  // Logged-out users land on the dashboard, which continues to Infini after login.
  navigation.pushModal(
    EModalRoutes.PrimeModal,
    isLoggedIn
      ? { screen: EPrimePages.PrimeInfiniSubscription }
      : { screen: EPrimePages.PrimeDashboard, params: { fromDeepLink: true } },
  );
}

function getOneKeyDeepLinkPath({ hostname, path, scheme }: Linking.ParsedURL) {
  if (scheme !== ONEKEY_APP_DEEP_LINK && scheme !== ONEKEY_APP_DEEP_LINK_NAME) {
    return undefined;
  }
  return hostname ?? path?.slice(1);
}

async function handleReferralLandingAppDeepLink({
  parsedUrl,
  deferNavigation,
}: IProcessDeepLinkParams) {
  if (
    getOneKeyDeepLinkPath(parsedUrl) !== EOneKeyDeepLinkPath.invited_by_friend
  ) {
    return false;
  }

  const { queryParams } = parsedUrl;
  const query =
    queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.invited_by_friend];
  const code = getStringQueryParam(query?.code);
  const page = getStringQueryParam(query?.page);
  if (!isValidReferralCode(code)) {
    return true;
  }

  await navigateToReferralLanding({
    code,
    page: page ?? '',
    fromDeepLink: true,
    waitForNavigation: platformEnv.isDesktop,
    deferNavigation,
  });
  return true;
}

type IOneKeyAppLinkTarget =
  | { type: 'stocks' }
  | { type: 'perps' }
  | { type: 'swapHome' }
  | { type: 'market' }
  | {
      type: 'marketDetail';
      tokenAddress: string;
      network: string;
      isNative?: boolean;
    }
  | {
      // Earn protocol detail universal link, mirroring the web route
      // /earn/:network/:symbol/:provider?vault= (EarnProtocolDetailsShare)
      type: 'earnProtocolDetail';
      network: string;
      symbol: string;
      provider: string;
      vault?: string;
      utm?: IEarnUtmParams;
    };

const ONEKEY_WEB_APP_UNIVERSAL_LINK_HOSTS = new Set<string>([
  ONEKEY_UNIVERSAL_LINK_HOST,
  ONEKEY_UNIVERSAL_TEST_LINK_HOST,
]);
const ONEKEY_STOCKS_APP_LINK_HOSTS = new Set<string>([
  ONEKEY_STOCKS_APP_LINK_HOST,
  ONEKEY_STOCKS_TEST_APP_LINK_HOST,
]);
const ONEKEY_PERPS_APP_LINK_HOSTS = new Set<string>([
  ONEKEY_PERPS_APP_LINK_HOST,
  ONEKEY_PERPS_TEST_APP_LINK_HOST,
]);
const ONEKEY_SWAP_APP_LINK_HOSTS = new Set<string>([ONEKEY_SWAP_APP_LINK_HOST]);
const ONEKEY_APP_CLIP_HANDOFF_PATH = 'app-clip';

// expo-linking returns "swap" while the jest URL polyfill returns "/swap".
function normalizeAppLinkPath(path?: string | null) {
  return path?.replace(/^\/+|\/+$/gu, '').toLowerCase() ?? '';
}

function parseAppClipMarketTarget(
  queryParams?: Linking.ParsedURL['queryParams'],
): IOneKeyAppLinkTarget {
  const tokenAddress = getStringQueryParam(queryParams?.address) ?? '';
  const network = getStringQueryParam(queryParams?.network);
  const rawIsNative = getStringQueryParam(queryParams?.is_native);
  const isNative = rawIsNative === 'true';
  const isValidCosmosDenom =
    network?.startsWith('cosmos--') === true &&
    /^[A-Za-z][A-Za-z0-9/:._-]{2,127}$/u.test(tokenAddress);
  const isValidAddress =
    (isNative && tokenAddress === '') ||
    /^[A-Za-z0-9._:%~-]{1,256}$/u.test(tokenAddress) ||
    isValidCosmosDenom;
  if (
    !isValidAddress ||
    !network ||
    !/^[A-Za-z0-9._:-]{1,64}$/u.test(network) ||
    (rawIsNative !== undefined &&
      rawIsNative !== 'true' &&
      rawIsNative !== 'false')
  ) {
    return { type: 'market' };
  }
  return {
    type: 'marketDetail',
    tokenAddress,
    network,
    isNative: rawIsNative === undefined ? undefined : isNative,
  };
}

function parseOneKeyAppLinkTarget({
  hostname,
  path,
  queryParams,
  scheme,
}: Linking.ParsedURL): IOneKeyAppLinkTarget | undefined {
  if (scheme !== 'https' || !hostname) {
    return undefined;
  }
  const host = hostname.toLowerCase();
  if (ONEKEY_STOCKS_APP_LINK_HOSTS.has(host)) {
    return { type: 'stocks' };
  }
  if (ONEKEY_PERPS_APP_LINK_HOSTS.has(host)) {
    return { type: 'perps' };
  }
  if (ONEKEY_SWAP_APP_LINK_HOSTS.has(host)) {
    return { type: 'swapHome' };
  }
  if (!ONEKEY_WEB_APP_UNIVERSAL_LINK_HOSTS.has(host)) {
    return undefined;
  }
  const normalizedPath = normalizeAppLinkPath(path);
  if (
    normalizedPath === 'swap' &&
    getStringQueryParam(queryParams?.tab)?.toLowerCase() ===
      ESwapTabSwitchType.STOCK
  ) {
    return { type: 'stocks' };
  }
  if (normalizedPath === 'perps') {
    return { type: 'perps' };
  }
  if (normalizedPath === 'market') {
    return { type: 'market' };
  }
  if (normalizedPath === 'clip/market') {
    return parseAppClipMarketTarget(queryParams);
  }
  // Earn detail page universal link: /earn/:network/:symbol/:provider?vault=.
  // Cannot use normalizeAppLinkPath (it lowercases): server-side matching of
  // symbol/provider/vault is case-sensitive, so preserve the original casing.
  const rawSegments = (path ?? '')
    .replace(/^\/+|\/+$/gu, '')
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  if (rawSegments.length === 4 && rawSegments[0].toLowerCase() === 'earn') {
    const [, network, symbol, provider] = rawSegments;
    if (network && symbol && provider) {
      return {
        type: 'earnProtocolDetail',
        network,
        symbol,
        provider,
        vault: getStringQueryParam(queryParams?.vault),
        utm: earnUtils.normalizeEarnUtmParams(queryParams),
      };
    }
  }
  return undefined;
}

async function getPerpsAppLinkTabRoute() {
  const { perpConfigCommon, perpConfigLoaded } =
    await perpsCommonConfigPersistAtom.get();
  // Mirrors usePerpTabConfig: the persisted disablePerp default only takes
  // effect after the remote config has actually loaded.
  if ((perpConfigLoaded ?? false) && perpConfigCommon?.disablePerp) {
    return undefined;
  }
  return perpConfigCommon?.usePerpWeb
    ? ETabRoutes.WebviewPerpTrade
    : ETabRoutes.Perp;
}

async function processOneKeyAppUniversalLink(
  params: IProcessDeepLinkParams,
  times = 0,
  waitForDelivery = false,
): Promise<boolean> {
  const target = parseOneKeyAppLinkTarget(params.parsedUrl);
  if (!target) {
    return false;
  }
  const normalizedPath = normalizeAppLinkPath(params.parsedUrl.path);
  if (
    times === 0 &&
    platformEnv.isNativeIOS &&
    normalizedPath === 'clip/market'
  ) {
    void reportInstallAttribution().catch(() => undefined);
  }
  if (times > 10) {
    return true;
  }
  const navigation = waitForDelivery
    ? await waitForDeepLinkNavigation(Boolean(params.deferNavigation))
    : appGlobals.$rootAppNavigation;
  if (!navigation) {
    setTimeout(() => {
      void processOneKeyAppUniversalLink(params, times + 1);
    }, 1500);
    return true;
  }
  if (target.type === 'stocks' || target.type === 'swapHome') {
    navigation.navigate(ERootRoutes.Main, {
      screen: ETabRoutes.Swap,
      params: {
        screen: ETabSwapRoutes.TabSwap,
        params: buildSwapTabNavigationParams(
          target.type === 'stocks'
            ? ESwapTabSwitchType.STOCK
            : ESwapTabSwitchType.SWAP,
        ),
      },
    });
    return true;
  }
  if (target.type === 'market') {
    markMarketHomeDeeplinkEntry();
    navigation.navigate(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.TabMarket,
      },
    });
    return true;
  }
  if (target.type === 'marketDetail') {
    navigation.navigate(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          tokenAddress: target.tokenAddress,
          network: target.network,
          isNative: target.isNative,
        },
      },
    });
    return true;
  }
  if (target.type === 'earnProtocolDetail') {
    // Reuse the safe Earn navigation: it handles the native Discovery
    // sub-tab switch, earn-mode switch, and stack push; if the protocol does
    // not exist, the detail page has its own error-state fallback
    await EarnNavigation.pushToEarnProtocolDetailsShare(navigation, {
      network: target.network,
      symbol: target.symbol,
      provider: target.provider,
      vault: target.vault,
      ...target.utm,
    });
    return true;
  }
  const perpsTabRoute = await getPerpsAppLinkTabRoute();
  if (perpsTabRoute) {
    // switchTabAsync serializes overlay dismiss and tab switch; the sync
    // switchTab is deprecated for the iOS RNSScreenStack orphan freeze.
    await navigation.switchTabAsync(perpsTabRoute);
  }
  return true;
}

async function processAppClipHandoff(
  params: IProcessDeepLinkParams,
): Promise<boolean> {
  if (
    getOneKeyDeepLinkPath(params.parsedUrl) !== ONEKEY_APP_CLIP_HANDOFF_PATH
  ) {
    return false;
  }
  const canonicalUrl = getStringQueryParam(params.parsedUrl.queryParams?.url);
  if (
    !canonicalUrl ||
    canonicalUrl.length > 4096 ||
    hasUnsafeUrlChars(canonicalUrl)
  ) {
    return true;
  }
  let parsedUrl: Linking.ParsedURL;
  try {
    parsedUrl = Linking.parse(canonicalUrl);
  } catch {
    return true;
  }
  if (normalizeAppLinkPath(parsedUrl.path) === 'clip/market') {
    const processing = processOneKeyAppUniversalLink(
      { url: canonicalUrl, parsedUrl, deferNavigation: params.deferNavigation },
      0,
      platformEnv.isDesktop,
    );
    await (platformEnv.isDesktop ? processing : processing.catch(() => false));
  }
  return true;
}

async function processDeepLinkUrlAccount(
  params: IProcessDeepLinkParams,
  times = 0,
) {
  if (times > 10) {
    return false;
  }
  try {
    const { parsedUrl } = params;
    const { queryParams, scheme } = parsedUrl;
    if (
      scheme === ONEKEY_APP_DEEP_LINK ||
      scheme === ONEKEY_APP_DEEP_LINK_NAME
    ) {
      const path = getOneKeyDeepLinkPath(parsedUrl);
      if (
        platformEnv.isDesktop &&
        (path === WALLET_CONNECT_DEEP_LINK_NAME ||
          !isSupportedOneKeyDeepLink(parsedUrl))
      ) {
        return false;
      }
      const navigation = platformEnv.isDesktop
        ? await waitForDeepLinkNavigation(Boolean(params.deferNavigation))
        : appGlobals.$rootAppNavigation;
      if (!navigation) {
        setTimeout(() => {
          void processDeepLinkUrlAccount(params, times + 1);
        }, 1500);
        return false;
      }
      switch (path) {
        case EOneKeyDeepLinkPath.swap_activity: {
          if (platformEnv.isDev && queryParams?.mockPanel === '1') {
            await whenAppUnlocked();
            const { showSwapLiveActivityPanel } =
              await import('../../../views/Setting/pages/Tab/DevSettingsSection/SwapLiveActivityPanel');
            showSwapLiveActivityPanel();
            break;
          }
          await openSwapActivityOrder(queryParams?.orderKey);
          break;
        }
        case EOneKeyDeepLinkPath.url_account: {
          const query =
            queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.url_account];
          const networkId = getStringQueryParam(query?.networkCode)?.trim();
          const address = getStringQueryParam(query?.address)?.trim();
          if (navigation && networkId && address) {
            try {
              await urlAccountNavigation.pushUrlAccountPageFromDeeplink(
                navigation,
                {
                  networkId,
                  address,
                },
              );
            } catch (error) {
              if (
                !platformEnv.isDesktop ||
                !(
                  error instanceof InvalidAddress ||
                  error instanceof InvalidAccount
                )
              ) {
                throw error;
              }
              defaultLogger.app.error.log(
                'Account deep link processing failed',
              );
            }
          }
          break;
        }
        case EOneKeyDeepLinkPath.market_detail:
          {
            const query =
              queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.market_detail];
            const coinGeckoId = getStringQueryParam(query?.coinGeckoId)?.trim();
            if (navigation && coinGeckoId) {
              await marketNavigation.pushDetailPageFromDeeplink(navigation, {
                coinGeckoId,
              });
            }
          }
          break;
        case EOneKeyDeepLinkPath.invite_share:
          {
            const query =
              queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.invite_share];
            const utmSource =
              getStringQueryParam(query?.utm_source)?.trim() ?? '';
            const code = getStringQueryParam(query?.code)?.trim() ?? '';
            if (navigation) {
              // Navigate to Tab page instead of modal
              navigation.switchTab(ETabRoutes.ReferFriends);
              await timerUtils.wait(50);
              navigation.reset({
                index: 0,
                routes: [
                  {
                    name: ETabReferFriendsRoutes.TabReferAFriend,
                    params: {
                      utmSource,
                      code,
                    },
                  },
                ],
              });
            }
            defaultLogger.referral.page.enterReferralGuideFromDeepLink(
              code,
              utmSource,
            );
          }
          break;
        case EOneKeyDeepLinkPath.redeem_bitcoin_voucher:
          {
            const query =
              queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.redeem_bitcoin_voucher];
            const initialCode =
              getStringQueryParam(query?.code)?.trim() || undefined;
            await openRedeemBitcoinVoucherDialog(initialCode);
          }
          break;
        case EOneKeyDeepLinkPath.prime_subscription:
          await openPrimeInfiniSubscriptionFromDeepLink({ navigation });
          break;
        case EOneKeyDeepLinkPath.prime_dashboard:
          // Logged-out users sign in on the dashboard itself, with no handoff
          // to the Infini checkout. pushModal, not pushFullModal: on iOS a
          // full-screen modal opens under any modal that is already open.
          await whenAppUnlocked();
          navigation.pushModal(EModalRoutes.PrimeModal, {
            screen: EPrimePages.PrimeDashboard,
          });
          break;
        case EOneKeyDeepLinkPath.prime_purchase_complete: {
          // Return from the hosted card checkout. Only a hint to re-check
          // RevenueCat; the purchase is never confirmed from the link.
          const { notifyPrimeWebCheckoutReturned } =
            await import('../../../views/Prime/hooks/primeHostedCardCheckout');
          await notifyPrimeWebCheckoutReturned();
          break;
        }
        case EOneKeyDeepLinkPath.cross_device_transfer:
          console.log('TODO implement cross_device_transfer deeplink');
          break;
        case EOneKeyDeepLinkPath.preview_featured_changelog: {
          // Ops-only entry: opens the Featured Changelog preview page so
          // dashboard-configured changelog content can be verified in a
          // production build. Access is gated by the obscurity of this
          // deeplink — the page has no in-app navigation entry point.
          const query =
            queryParams as IEOneKeyDeepLinkParams[EOneKeyDeepLinkPath.preview_featured_changelog];
          const version =
            getStringQueryParam(query?.version)?.trim() || undefined;
          navigation.pushModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.FeaturedChangelogPreview,
            params: { version },
          });
          break;
        }
        default:
          return false;
      }
      return true;
    }
  } catch (error) {
    if (platformEnv.isDesktop) throw error;
  }
  return false;
}

const getUniversalLink = async () => {
  const settings = await backgroundApiProxy.serviceDevSetting.getDevSetting();
  return settings.settings?.enableTestEndpoint
    ? ONEKEY_UNIVERSAL_TEST_LINK_HOST
    : ONEKEY_UNIVERSAL_LINK_HOST;
};

function isTerminalWalletConnectPairingError(error: unknown, uri: string) {
  if (!(error instanceof Error)) return false;
  // These SDK validation errors require a new URI. Relay and initialization
  // errors can still be recovered with the original delivery.
  return (
    error.message === 'Missing or invalid. pair() uri#relay-protocol' ||
    error.message === 'Missing or invalid. pair() uri#symKey' ||
    error.message === `Missing or invalid. pair() uri: ${uri}` ||
    error.message.startsWith('Expired. pair() URI has expired.') ||
    /^Pairing already exists: [a-f\d]{64}\. Please try again with a new connection URI\.$/iu.test(
      error.message,
    )
  );
}

async function processDeepLinkWalletConnect({
  url,
  parsedUrl,
  isCurrentDelivery,
}: IProcessDeepLinkParams & { isCurrentDelivery?: () => boolean }) {
  try {
    if (isCurrentDelivery && !isCurrentDelivery()) return;
    const { hostname, path, queryParams, scheme } = parsedUrl;

    let wcUri = '';
    const uriParam = getStringQueryParam(queryParams?.uri)?.trim();
    const symKeyParam = getStringQueryParam(queryParams?.symKey)?.trim();
    // define deeplink schema at
    //  - packages/web/validation/deeplink.ios.json
    //  - packages/app/app.json

    const universalLinkHost = await getUniversalLink();
    // ** ios UniversalLink
    //        https://app.onekey.so/wc/connect/wc?uri=wc%3Aeb16df1f-1d3b-4018-9d18-28ef610cc1a4%401%3Fbridge%3Dhttps%253A%252F%252Fj.bridge.walletconnect.org%26key%3D0037246aefb211f98a8386d4bf7fd2a5344960bf98cb39c57fb312a098f2eb77
    // check UniversalLink allowed path here:
    //    https://app.onekey.so/.well-known/apple-app-site-association
    if (
      hostname === universalLinkHost &&
      path === WalletConnectUniversalLinkPath
    ) {
      if (uriParam) {
        wcUri = `${uriParam}${symKeyParam ? `&symKey=${symKeyParam}` : ''}`;
      }
    }

    // ** ios/android/desktop DeepLink
    //        onekey-wallet://wc

    // oxlint-disable-next-line @cspell/spellchecker
    // onekey-wallet://wc?uri=wc%3Afa75a793-a3fb-48e4-8629-8f1f034ec6eb%401%3Fbridge%3Dhttps%253A%252F%252Fy.bridge.walletconnect.org%26key%3D9e97f71a32b4e629cb60106295dca54d733d124da480b4031d0d848b678fd610/
    if (
      scheme === ONEKEY_APP_DEEP_LINK ||
      scheme === ONEKEY_APP_DEEP_LINK_NAME
    ) {
      if (
        (path === WALLET_CONNECT_DEEP_LINK_NAME && !hostname) ||
        (path === `/${WALLET_CONNECT_DEEP_LINK_NAME}` && !hostname) ||
        (hostname === WALLET_CONNECT_DEEP_LINK_NAME && !path)
      ) {
        if (uriParam) {
          wcUri = `${uriParam}${symKeyParam ? `&symKey=${symKeyParam}` : ''}`;
        }
      }
    }

    // ** WalletConnect uri DeepLink
    //        wc:

    // oxlint-disable-next-line @cspell/spellchecker
    // wc:c157eb01-8262-40e4-963e-7ebee47d0eac@1?bridge=https%3A%2F%2F7.bridge.walletconnect.org&key=881d859aa3ae028e284dd03e3be1d09c486329a400509a39c85246813808956b
    if (
      scheme === WALLET_CONNECT_DEEP_LINK ||
      scheme === WALLET_CONNECT_DEEP_LINK_NAME
    ) {
      // V1
      if (queryParams?.bridge && queryParams?.key) {
        defaultLogger.app.error.log('WalletConnect V1 is not supported');
        return;
      }
      // V2

      // oxlint-disable-next-line @cspell/spellchecker
      if (getStringQueryParam(queryParams?.['relay-protocol']) && symKeyParam) {
        wcUri = url;
      }
    }

    if (wcUri && (wcUri.length > 4096 || hasUnsafeUrlChars(wcUri))) {
      return;
    }

    // ** WalletConnect Pay links must be routed to the payment flow BEFORE
    // pairing; pair() would fail on them. Any scheme can carry a direct
    // payment link (plain https included), so the raw url is always offered
    // to the strict isPaymentLink verdict; non-pay links fall through.
    // Loaded on demand: the pay entry stays off the main startup graph.
    const payLinkCandidate = wcUri || url;
    if (payLinkCandidate) {
      const { handleWalletConnectPayLink } =
        await import('./walletConnectPayLink');
      const payResult = await handleWalletConnectPayLink({
        url,
        payLinkCandidate,
        isCurrentDelivery,
      });
      if (payResult) {
        return payResult;
      }
    }

    if (isCurrentDelivery && !isCurrentDelivery()) return;
    if (
      wcUri &&
      wcUri.toLowerCase().startsWith(`${WALLET_CONNECT_DEEP_LINK_NAME}:`)
    ) {
      // Loaded on demand, like the pay entry above. If the helper fails to
      // load, pairing still starts, only without its progress dialog.
      const helper =
        await import('../../../components/WalletConnect/connectWalletConnectToDapp').catch(
          () => undefined,
        );
      if (isCurrentDelivery && !isCurrentDelivery()) return;
      try {
        if (helper) {
          await helper.connectWalletConnectToDapp(wcUri);
        } else {
          await backgroundApiProxy.walletConnect.connectToDapp(wcUri);
        }
      } catch (error) {
        if (
          !platformEnv.isDesktop ||
          !isTerminalWalletConnectPairingError(error, wcUri)
        ) {
          throw error;
        }
        defaultLogger.app.error.log('WalletConnect deep link pairing failed');
        return;
      }
      return {
        type: 'walletConnect',
        url,
        urlExtracted: wcUri,
      };
    }
  } catch (error) {
    if (platformEnv.isDesktop) throw error;
    defaultLogger.app.error.log('WalletConnect deep link processing failed');
  }
}

const processDeepLinkUrl = memoizee(
  // parameter should be flatten, as memoizee primitive=true
  async (
    url: string | undefined,
    deferNavigation: boolean,
    hasDeliveryGuard: boolean,
  ): Promise<Linking.ParsedURL | undefined> => {
    // handle deepLink URL
    if (
      !url ||
      typeof url !== 'string' ||
      url.length > 4096 ||
      hasUnsafeUrlChars(url)
    ) {
      return;
    }
    // A Binance deposit return is consumed at the OS entry only.
    if (isBinanceConnectDeepLink(url)) return;

    try {
      // An open SFSafariViewController would cover any navigation this deep
      // link triggers; close it first (iOS-only, no-op elsewhere).
      dismissNativeInAppBrowser();
      if (!url.toLowerCase().startsWith(`${WALLET_CONNECT_DEEP_LINK_NAME}:`)) {
        captureAndReportLoggerUtmParamsFromUrl(url);
      }
      if (
        await handleReferralLandingUrl({
          url,
          waitForNavigation: platformEnv.isDesktop,
          deferNavigation,
        })
      ) {
        return;
      }

      let parsedUrl: Linking.ParsedURL;
      try {
        parsedUrl = Linking.parse(url);
      } catch {
        return;
      }
      const params = { url, parsedUrl, deferNavigation };
      if (await handleReferralLandingAppDeepLink(params)) {
        return;
      }
      if (
        getOneKeyDeepLinkPath(parsedUrl) === ONEKEY_APP_CLIP_HANDOFF_PATH &&
        (await processAppClipHandoff(params))
      ) {
        return;
      }
      if (
        await processOneKeyAppUniversalLink(params, 0, platformEnv.isDesktop)
      ) {
        return;
      }
      const consumed = await processDeepLinkUrlAccount(params);
      if (platformEnv.isDesktop && consumed) return;
      // Share URL routing work, but do not cache a WalletConnect action tied
      // to the lifetime of a particular desktop delivery.
      if (hasDeliveryGuard) return parsedUrl;
      await processDeepLinkWalletConnect(params);
    } catch (error) {
      if (platformEnv.isDesktop) throw error;
      defaultLogger.app.error.log('Deep link processing failed');
    }
  },
  {
    primitive: true,
    max: 20,
    promise: platformEnv.isDesktop,
    maxAge: 600,
  },
);

// For feature code (e.g. the banner) to try before opening a webpage: if the
// URL is an official universal link (earn detail / market / perps, etc.),
// navigate natively and return true; otherwise return false and the caller
// opens the webpage as before.
export const tryHandleOneKeyUniversalLink = async (
  url: string,
): Promise<boolean> => {
  if (
    !url ||
    typeof url !== 'string' ||
    url.length > 4096 ||
    hasUnsafeUrlChars(url)
  ) {
    return false;
  }
  try {
    const parsedUrl = Linking.parse(url);
    return await processOneKeyAppUniversalLink({ url, parsedUrl });
  } catch {
    return false;
  }
};

let latestDeepLinkRequest = 0;

function isSupportedOneKeyDeepLink(parsedUrl: Linking.ParsedURL): boolean {
  const path = getOneKeyDeepLinkPath(parsedUrl);
  if (!path) {
    return false;
  }
  const { queryParams } = parsedUrl;
  switch (path) {
    case EOneKeyDeepLinkPath.invited_by_friend:
      return isValidReferralCode(getStringQueryParam(queryParams?.code));
    case ONEKEY_APP_CLIP_HANDOFF_PATH: {
      const canonicalUrl = getStringQueryParam(queryParams?.url);
      if (
        !canonicalUrl ||
        canonicalUrl.length > 4096 ||
        hasUnsafeUrlChars(canonicalUrl)
      ) {
        return false;
      }
      try {
        const canonicalParsed = Linking.parse(canonicalUrl);
        return (
          normalizeAppLinkPath(canonicalParsed.path) === 'clip/market' &&
          Boolean(parseOneKeyAppLinkTarget(canonicalParsed))
        );
      } catch {
        return false;
      }
    }
    case EOneKeyDeepLinkPath.swap_activity:
    case EOneKeyDeepLinkPath.invite_share:
    case EOneKeyDeepLinkPath.redeem_bitcoin_voucher:
    case EOneKeyDeepLinkPath.prime_subscription:
    case EOneKeyDeepLinkPath.prime_dashboard:
    case EOneKeyDeepLinkPath.prime_purchase_complete:
    case EOneKeyDeepLinkPath.preview_featured_changelog:
      return true;
    case EOneKeyDeepLinkPath.url_account:
      return Boolean(
        getStringQueryParam(queryParams?.networkCode)?.trim() &&
        getStringQueryParam(queryParams?.address)?.trim(),
      );
    case EOneKeyDeepLinkPath.market_detail:
      return Boolean(getStringQueryParam(queryParams?.coinGeckoId)?.trim());
    case WALLET_CONNECT_DEEP_LINK_NAME:
      return Boolean(getStringQueryParam(queryParams?.uri)?.trim());
    default:
      return false;
  }
}

/**
 * Synchronously classifies whether a cold-start URL matches a supported
 * deep-link destination handled by `handleDeepLinkUrl`, so unrecognized URLs
 * fall back to ordinary startup instead of claiming `launch-intent`.
 */
export function isSupportedColdStartDeepLinkUrl(url: string): boolean {
  if (
    !url ||
    typeof url !== 'string' ||
    url.length > 4096 ||
    hasUnsafeUrlChars(url)
  ) {
    return false;
  }
  const widgetLink = parseMarketWidgetLinkUrl(url);
  if (widgetLink.matches) {
    return Boolean(widgetLink.target);
  }
  if (parseReferralLandingUrl(url)) {
    return true;
  }
  let parsedUrl: Linking.ParsedURL;
  try {
    parsedUrl = Linking.parse(url);
  } catch {
    return false;
  }
  if (isSupportedOneKeyDeepLink(parsedUrl)) {
    return true;
  }
  if (parseOneKeyAppLinkTarget(parsedUrl)) {
    return true;
  }
  const { hostname, path, queryParams, scheme } = parsedUrl;
  const uriParam = getStringQueryParam(queryParams?.uri)?.trim();
  if (
    scheme === 'https' &&
    hostname &&
    ONEKEY_WEB_APP_UNIVERSAL_LINK_HOSTS.has(hostname.toLowerCase()) &&
    path === WalletConnectUniversalLinkPath &&
    uriParam
  ) {
    return true;
  }
  if (
    scheme === WALLET_CONNECT_DEEP_LINK ||
    scheme === WALLET_CONNECT_DEEP_LINK_NAME
  ) {
    return Boolean(
      (getStringQueryParam(queryParams?.['relay-protocol']) &&
        getStringQueryParam(queryParams?.symKey)?.trim()) ||
      getStringQueryParam(queryParams?.pay),
    );
  }
  return false;
}

async function processDeepLinkDelivery(
  data: IDesktopOpenUrlEventData,
  isCurrentDelivery?: () => boolean,
) {
  // Prefer the validated `data.url` from the main process; only fall back to
  // `data.argv` if `data.url` is absent, and deduplicate to avoid double execution.
  const candidates = data.url ? [data.url] : (data.argv ?? []);
  const urls = Array.from(
    new Set(
      candidates.filter(
        (item): item is string =>
          !!item &&
          isString(item) &&
          item.length <= 4096 &&
          !hasUnsafeUrlChars(item),
      ),
    ),
  );
  const processing = urls.map(async (url) => {
    // A Binance deposit return carries a one-time nonce: drop it before it is
    // logged or forwarded, whatever fed it in here.
    if (isBinanceConnectDeepLink(url)) {
      return;
    }
    latestDeepLinkRequest += 1;
    const request = latestDeepLinkRequest;
    if (platformEnv.isNative) {
      const widgetLink = parseMarketWidgetLinkUrl(url);
      if (widgetLink.matches) {
        const { target } = widgetLink;
        if (target) {
          await import('./marketWidgetLink')
            .then(({ handleMarketWidgetLink }) =>
              handleMarketWidgetLink({
                target,
                shouldContinue: () => request === latestDeepLinkRequest,
              }),
            )
            .catch(() => {
              defaultLogger.app.error.log(
                'Market widget deep link handler unavailable',
              );
            });
        }
        return;
      }
    }
    const parsedUrl = await processDeepLinkUrl(
      url,
      !!platformEnv.isDesktop &&
        'deliveryId' in data &&
        typeof data.deliveryId === 'number',
      Boolean(isCurrentDelivery),
    );
    if (parsedUrl && isCurrentDelivery) {
      await processDeepLinkWalletConnect({ url, parsedUrl, isCurrentDelivery });
    }
  });
  await Promise.all(processing);
}

export function handleDeepLinkUrl(data: IDesktopOpenUrlEventData): void {
  void processDeepLinkDelivery(data).catch(() => {
    defaultLogger.app.error.log('Deep link processing failed');
  });
}

if (process.env.NODE_ENV !== 'production') {
  // @ts-ignore
  globalThis.$$handleDeepLinkUrl = handleDeepLinkUrl;
}

let nativeDeepLinkingRegistered = false;

export function registerDeepLinking() {
  if (platformEnv.isNative) {
    if (nativeDeepLinkingRegistered) return;
    nativeDeepLinkingRegistered = true;
  }
  return registerHandler(
    platformEnv.isDesktop ? processDeepLinkDelivery : handleDeepLinkUrl,
  );
}
