import type { ITabSubNavigatorConfig } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ETabHomeRoutes,
  ETabMarketRoutes,
  PRIME_DASHBOARD_LANDING_PATH,
  PRIME_PURCHASE_COMPLETE_PATH,
  PRIME_REDEEM_LANDING_PATH,
  PRIME_SUBSCRIPTION_LANDING_PATH,
} from '@onekeyhq/shared/src/routes';

import { LazyLoadPage } from '../../../components/LazyLoadPage';
import { MarketDetailV2 } from '../../../routes/Tab/Marktet/router';
import HomePageContainer from '../pages/HomePageContainer';
import { urlAccountLandingRewrite } from '../pages/urlAccount/urlAccountUtils';

// Home tab is eagerly imported — it's always the first screen, lazy-loading
// only adds a Suspense frame that delays first meaningful paint.

const UrlAccountPageContainer = LazyLoadPage(async () => {
  const { UrlAccountPageContainer: UrlAccountPageContainerModule } =
    await import('../pages/urlAccount/UrlAccountPage');
  return { default: UrlAccountPageContainerModule };
});

const UrlAccountLanding = LazyLoadPage(async () => {
  const { UrlAccountLanding: UrlAccountLandingModule } =
    await import('../pages/urlAccount/UrlAccountPage');
  return { default: UrlAccountLandingModule };
});

const ReferralLanding = LazyLoadPage(async () => {
  const { ReferralLandingPage } =
    await import('../pages/referralLanding/ReferralLandingPage');
  return { default: ReferralLandingPage };
});

const RedeemBitcoinVoucherLanding = LazyLoadPage(async () => {
  const { RedeemBitcoinVoucherLandingPage } =
    await import('../pages/redeemBitcoinVoucher/RedeemBitcoinVoucherLandingPage');
  return { default: RedeemBitcoinVoucherLandingPage };
});

const PrimeSubscriptionLanding = LazyLoadPage(async () => {
  const { PrimeSubscriptionLandingPage } =
    await import('../pages/primeSubscription/PrimeSubscriptionLandingPage');
  return { default: PrimeSubscriptionLandingPage };
});

const PrimeDashboardLanding = LazyLoadPage(async () => {
  const { PrimeDashboardLandingPage } =
    await import('../pages/primeSubscription/PrimeDashboardLandingPage');
  return { default: PrimeDashboardLandingPage };
});

const PrimePurchaseCompleteLanding = LazyLoadPage(async () => {
  const { PrimePurchaseCompleteLandingPage } =
    await import('../pages/primePurchaseComplete/PrimePurchaseCompleteLandingPage');
  return { default: PrimePurchaseCompleteLandingPage };
});

const PrimeRedeemLanding = LazyLoadPage(async () => {
  const { PrimeRedeemLandingPage } =
    await import('../../Prime/pages/PrimeRedeemLanding/PrimeRedeemLandingPage');
  return { default: PrimeRedeemLandingPage };
});

const BulkSendAddressesInput = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/BulkSend/pages/BulkSendAddressesInput'),
);

const BulkSendAmountsInput = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/BulkSend/pages/BulkSendAmountsInput'),
);

const BulkSendProcess = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/BulkSend/pages/BulkSendProcess'),
);

const ApprovalListPage = LazyLoadPage(
  () => import('../pages/ApprovalListPage'),
);

const DustSweepPage = LazyLoadPage(
  () => import('../../DustSweep/DustSweepPage'),
);

export const urlAccountRoutes = [
  {
    name: ETabHomeRoutes.TabHomeUrlAccountPage,
    component: UrlAccountPageContainer,
  },
];

// Rewrite pattern for referral landing with app redirect: /r/:code/app/:page
export const referralLandingRewrite = '/r/:code/app/:page';
// Rewrite pattern for referral landing without page: /r/:code/app
export const referralLandingRewriteWithoutPage = '/r/:code/app';
// Rewrite pattern for referral landing with code only: /r/:code
export const referralLandingRewriteCodeOnly = '/r/:code';
export const redeemBitcoinVoucherLandingRewrite = '/redeem-bitcoin-voucher';
export const primeSubscriptionLandingRewrite = PRIME_SUBSCRIPTION_LANDING_PATH;
export const primeDashboardLandingRewrite = PRIME_DASHBOARD_LANDING_PATH;
export const primePurchaseCompleteLandingRewrite = PRIME_PURCHASE_COMPLETE_PATH;
export const primeRedeemLandingRewrite = PRIME_REDEEM_LANDING_PATH;

export const homeRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    name: ETabHomeRoutes.TabHome,
    component: HomePageContainer,
    // translationId: 'wallet__wallet',
    rewrite: '/',
    headerShown: !platformEnv.isNative,
    // dApp mode keeps the stack header on every width.
    inPageHeaderOnSmallScreen: !platformEnv.isWebDappMode,
  },
  {
    // web refresh will match this route first, make sure it's different url from the home route
    name: ETabHomeRoutes.TabHomeUrlAccountLanding,
    component: UrlAccountLanding,
    rewrite: urlAccountLandingRewrite,
    exact: true,
  },
  {
    name: ETabHomeRoutes.TabHomeUrlAccountPage,
    component: UrlAccountPageContainer,
    exact: true,
  },
  {
    // Referral landing page with app redirect: /r/:code/app/:page
    // e.g., /r/65OUPH/app/perp -> navigates to perp page with referral code
    name: ETabHomeRoutes.TabHomeReferralLanding,
    component: ReferralLanding,
    rewrite: referralLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    // Referral landing page without page param: /r/:code/app
    // e.g., /r/65OUPH/app -> navigates to home page with referral code
    name: ETabHomeRoutes.TabHomeReferralLandingWithoutPage,
    component: ReferralLanding,
    rewrite: referralLandingRewriteWithoutPage,
    exact: true,
    headerShown: false,
  },
  {
    // Referral landing page with code only: /r/:code
    // e.g., /r/65OUPH -> navigates to home page with referral code
    name: ETabHomeRoutes.TabHomeReferralLandingCodeOnly,
    component: ReferralLanding,
    rewrite: referralLandingRewriteCodeOnly,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomeRedeemBitcoinVoucher,
    component: RedeemBitcoinVoucherLanding,
    rewrite: redeemBitcoinVoucherLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomePrimeSubscription,
    component: PrimeSubscriptionLanding,
    rewrite: primeSubscriptionLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomePrimeDashboard,
    component: PrimeDashboardLanding,
    rewrite: primeDashboardLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomePrimePurchaseComplete,
    component: PrimePurchaseCompleteLanding,
    rewrite: primePurchaseCompleteLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomePrimeRedeem,
    component: PrimeRedeemLanding,
    rewrite: primeRedeemLandingRewrite,
    exact: true,
    headerShown: false,
  },
  {
    name: ETabHomeRoutes.TabHomeBulkSendAddressesInput,
    component: BulkSendAddressesInput,
    exact: true,
    rewrite: '/bulk-send-addresses',
  },
  {
    name: ETabHomeRoutes.TabHomeBulkSendAmountsInput,
    component: BulkSendAmountsInput,
    rewrite: '/bulk-send-amounts',
  },
  {
    name: ETabHomeRoutes.TabHomeBulkSendProcess,
    component: BulkSendProcess,
    rewrite: '/bulk-send-process',
  },
  {
    name: ETabHomeRoutes.TabHomeApprovalList,
    component: ApprovalListPage,
    exact: true,
    rewrite: '/approval-list',
  },
  {
    name: ETabHomeRoutes.TabHomeDustSweep,
    component: DustSweepPage,
    exact: true,
    rewrite: '/dust-sweep',
  },
  // A phone opens a token or stock from search here, so closing it returns here.
  ...(platformEnv.isNative
    ? [ETabMarketRoutes.MarketDetailV2, ETabMarketRoutes.MarketStockDetail].map(
        (name) => ({ name, component: MarketDetailV2, headerShown: false }),
      )
    : []),
];
