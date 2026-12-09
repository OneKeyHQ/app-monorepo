import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';

type IManagePositionParams =
  IModalStakingParamList[EModalStakingRoutes.ManagePosition];

type IManagePositionUrlOffers = Pick<
  NonNullable<IManagePositionParams['earnOffers']>,
  'offerKey' | 'offerOnly' | 'wide' | 'narrow' | 'assetClass' | 'allNetworks'
>;

type IManagePositionRouteCodec = {
  stringify: {
    [K in keyof IManagePositionParams]?: (value: unknown) => string;
  };
  parse: {
    [K in keyof IManagePositionParams]?: (
      value: string,
    ) => IManagePositionParams[K];
  };
};

// React Navigation leaves a query param out of the URL when it stringifies to
// 'undefined'.
const OMITTED_FROM_URL = 'undefined';

const EARN_ASSET_CLASSES: Record<IEarnAssetClass, true> = {
  stable: true,
  eth: true,
  btc: true,
  sol: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEarnAssetClass(value: unknown): value is IEarnAssetClass {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(EARN_ASSET_CLASSES, value)
  );
}

function parseJsonRecord(value: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// Only the window's offer and layout survive a reload. Typed amounts, Pay
// with drafts, external-wallet owner tokens and the guide flag stay in memory,
// out of the address bar and the browser history.
function pickUrlOffers(
  offers: Record<string, unknown>,
): IManagePositionUrlOffers {
  const { offerKey, offerOnly, wide, narrow, assetClass, allNetworks } = offers;
  const urlOffers: IManagePositionUrlOffers = {};
  if (typeof offerKey === 'string' && offerKey) urlOffers.offerKey = offerKey;
  if (typeof offerOnly === 'boolean') urlOffers.offerOnly = offerOnly;
  if (typeof wide === 'boolean') urlOffers.wide = wide;
  if (typeof narrow === 'boolean') urlOffers.narrow = narrow;
  if (isEarnAssetClass(assetClass)) urlOffers.assetClass = assetClass;
  if (typeof allNetworks === 'boolean') urlOffers.allNetworks = allNetworks;
  return urlOffers;
}

/**
 * Web and extension URLs of the Earn window (ManagePosition). Without it
 * React Navigation writes every param with String(value): a reload then hands
 * the page '[object Object]' for earnOffers and utm, and the source text of
 * onStakeWithdrawSuccess in place of a callback.
 */
export const earnManagePositionRouteConfig = {
  stringify: {
    earnOffers: (value: unknown) =>
      isRecord(value) ? JSON.stringify(pickUrlOffers(value)) : OMITTED_FROM_URL,
    utm: (value: unknown) => {
      const utm = isRecord(value)
        ? earnUtils.normalizeEarnUtmParams(value)
        : undefined;
      return utm ? JSON.stringify(utm) : OMITTED_FROM_URL;
    },
    enableProtocolSwitch: (value: unknown) =>
      value === true ? 'true' : OMITTED_FROM_URL,
    details: () => OMITTED_FROM_URL,
    onStakeWithdrawSuccess: () => OMITTED_FROM_URL,
  },
  parse: {
    earnOffers: (value: string) => {
      const offers = parseJsonRecord(value);
      return offers ? pickUrlOffers(offers) : undefined;
    },
    utm: (value: string) => {
      const utm = parseJsonRecord(value);
      return utm ? earnUtils.normalizeEarnUtmParams(utm) : undefined;
    },
    enableProtocolSwitch: (value: string) =>
      value === 'true' ? true : undefined,
    tab: (value: string) =>
      value === 'deposit' || value === 'withdraw' ? value : undefined,
    details: () => undefined,
    onStakeWithdrawSuccess: () => undefined,
  },
} satisfies IManagePositionRouteCodec;
