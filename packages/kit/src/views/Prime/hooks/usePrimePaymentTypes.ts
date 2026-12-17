import type {
  EPrimeFeatures,
  ISubscriptionPeriod,
} from '@onekeyhq/shared/src/routes/prime';
import type {
  IRevenueCatCustomerInfo,
  IRevenueCatPurchaseResult,
  IRevenueCatStorefront,
} from '@onekeyhq/shared/types/prime/revenueCat';

import type {
  CustomerInfo as CustomerInfoWeb,
  PurchaseResult,
} from '@revenuecat/purchases-js';
import type {
  CustomerInfo as CustomerInfoNative,
  MakePurchaseResult,
} from 'react-native-purchases';

export type { ISubscriptionPeriod };

export type IPackageFreeTrial = {
  periodIso: string; // e.g. "P3D"
  periodNumber: number; // e.g. 3
  periodUnit: 'day' | 'week' | 'month' | 'year';
  source: 'native' | 'web';
};

export type IPackage = {
  subscriptionPeriod: ISubscriptionPeriod;
  currencyCode: string;
  pricePerMonth: number;
  pricePerMonthString: string;
  pricePerYear: number;
  pricePerYearString: string;
  priceTotalPerYearString: string;
  freeTrial?: IPackageFreeTrial;
};

export type IRevenueCatCustomerInfoWeb = CustomerInfoWeb;
export type IRevenueCatCustomerInfoNative = CustomerInfoNative;

export type IUsePrimePayment = {
  isReady: boolean;
  initializationError?: Error;
  getStorefront?: () => Promise<IRevenueCatStorefront | null>;
  getCustomerInfo: () => Promise<
    | IRevenueCatCustomerInfoWeb
    | IRevenueCatCustomerInfoNative
    | IRevenueCatCustomerInfo
  >;
  getPackagesNative: (() => Promise<IPackage[]>) | undefined;
  getPackagesWeb: (() => Promise<IPackage[]>) | undefined;
  restorePurchases: (() => Promise<void>) | undefined;
  webEmbedQueryParams?: {
    apiKey: string;
    isSandboxKey: boolean;
    primeUserId: string;
    primeUserEmail: string;
    subscriptionPeriod: ISubscriptionPeriod;
    locale: string;
    currency?: string;
    mode: 'dev' | 'prod';
    featureName?: string;
  };
  purchasePackageNative:
    | (({
        subscriptionPeriod,
        featureName,
      }: {
        subscriptionPeriod: ISubscriptionPeriod;
        featureName?: EPrimeFeatures;
      }) => Promise<MakePurchaseResult | IRevenueCatPurchaseResult | undefined>)
    | undefined;
  purchasePackageWeb:
    | (({
        subscriptionPeriod,
        email,
        locale,
        currency,
        featureName,
      }: {
        subscriptionPeriod: ISubscriptionPeriod;
        email: string;
        locale?: string;
        currency?: string;
        featureName?: EPrimeFeatures;
      }) => Promise<PurchaseResult>)
    | undefined;
};
