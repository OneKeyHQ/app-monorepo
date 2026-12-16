import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { getEarnExpandTabRequest } from '@onekeyhq/shared/src/utils/extensionExpandTabTargets';
import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import type { IEarnUtmParams } from '@onekeyhq/shared/types/staking';

import type { IEarnDesktopHomeCategoryRequest } from './components/desktopHome/useEarnHomeCategoryRequest';

export function getEarnFocusState({
  isFocus,
  isHideByModal,
  keepDataActiveWhileCovered = false,
}: {
  isFocus: boolean;
  isHideByModal: boolean;
  keepDataActiveWhileCovered?: boolean;
}) {
  const isVisibleFocus = isFocus && !isHideByModal;

  return {
    isVisibleFocus,
    isDataActive: isFocus && (!isHideByModal || keepDataActiveWhileCovered),
  };
}

// A token's Earn window the extension popup handed to the expand tab, in the
// home's address (openExtensionEarnInExpandTab): it opens over the home
export type IEarnHomeOffersRequest = {
  symbol: string;
  networkId: string;
  allNetworks: boolean;
  logoURI?: string;
  // The offer the window opens on (a vault page's Deposit, VAULT-07)
  offerKey?: string;
  payUsdc?: true;
  // The campaign link's attribution its deposit carries
  utm?: IEarnUtmParams;
  // The Earn guide opened it in the popup: the window shows its step cards
  guide?: boolean;
  // Tells one request from the next
  at: number;
};

// The params that drop a handled request, so a reload does not reopen it
export const EARN_HOME_OFFERS_REQUEST_CLEARED_PARAMS = {
  earnSymbol: undefined,
  earnNetworkId: undefined,
  earnAllNetworks: undefined,
  earnLogoURI: undefined,
  earnOfferKey: undefined,
  earnPayUsdc: undefined,
  earnUtmSource: undefined,
  earnUtmMedium: undefined,
  earnUtmCampaign: undefined,
  earnGuide: undefined,
};

// A request's time: an address carries it as a string
export function parseEarnHomeRequestAt(value: unknown): number | undefined {
  const at = typeof value === 'string' ? Number(value) : value;
  return typeof at === 'number' && Number.isFinite(at) && at > 0
    ? at
    : undefined;
}

export const EARN_HOME_HANDOFF_IDENTITY = '/defi?';

export function getEarnHomeSelectionRequestAt({
  path,
  params,
}: {
  path?: string;
  params?: { openAt?: unknown };
}): number | undefined {
  const at = parseEarnHomeRequestAt(params?.openAt);
  if (at === undefined || !Number.isSafeInteger(at) || !path) {
    return undefined;
  }
  // Consumed offers and portfolio params are cleared, but the original path
  // still identifies them. In-app links can also set params on a plain home.
  if (
    getEarnExpandTabRequest(path)?.identity !== EARN_HOME_HANDOFF_IDENTITY ||
    Object.entries(params ?? {}).some(
      ([key, value]) => key !== 'openAt' && value !== undefined,
    )
  ) {
    return undefined;
  }
  return at;
}

const EARN_HOME_CATEGORIES: Record<IEarnAssetClass, true> = {
  stable: true,
  eth: true,
  btc: true,
  sol: true,
};

function isEarnHomeCategory(value: unknown): value is IEarnAssetClass {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(EARN_HOME_CATEGORIES, value)
  );
}

// The kind whose list a link asks the home to open (the Earn window's
// Compare all); anything else in an address is dropped
export function parseEarnHomeOpenCategory(
  value: unknown,
): IEarnAssetClass | undefined {
  return isEarnHomeCategory(value) ? value : undefined;
}

// The Earn window's Compare all asks for the kind's list (D130), in the
// app's params or the expand tab's address; openAt tells one press from the
// next
export function getEarnHomeCategoryRequest(
  params: unknown,
): IEarnDesktopHomeCategoryRequest | undefined {
  if (!params || typeof params !== 'object') {
    return undefined;
  }
  const { openCategory, openAt } = params as Record<string, unknown>;
  const category = parseEarnHomeOpenCategory(openCategory);
  const at = parseEarnHomeRequestAt(openAt);
  return category && at !== undefined ? { category, at } : undefined;
}

// The protocols My portfolio scrolls to, lowercased as its cards match them:
// a list from the app, or an address's one comma-joined param
export function parseEarnHomeFocusProtocols(
  value: unknown,
): string[] | undefined {
  let items: unknown[] = [];
  if (Array.isArray(value)) {
    items = value;
  } else if (typeof value === 'string') {
    items = value.split(',');
  }
  const protocols = items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return protocols.length ? protocols : undefined;
}

// The Earn window request in the home's params, unless it is the one the
// home handled last
export function getEarnHomeOffersRequest(
  params: unknown,
  handledAt?: number,
): IEarnHomeOffersRequest | undefined {
  if (!params || typeof params !== 'object') {
    return undefined;
  }
  const {
    earnSymbol,
    earnNetworkId,
    earnAllNetworks,
    earnLogoURI,
    earnOfferKey,
    earnPayUsdc,
    earnUtmSource,
    earnUtmMedium,
    earnUtmCampaign,
    earnGuide,
    openAt,
  } = params as Record<string, unknown>;
  const at = parseEarnHomeRequestAt(openAt);
  if (
    typeof earnSymbol !== 'string' ||
    !earnSymbol ||
    typeof earnNetworkId !== 'string' ||
    !earnNetworkId ||
    at === undefined ||
    at === handledAt
  ) {
    return undefined;
  }
  return {
    symbol: earnSymbol,
    networkId: earnNetworkId,
    allNetworks: earnAllNetworks === '1',
    // A token logo is served over https; anything else is dropped
    logoURI:
      typeof earnLogoURI === 'string' && /^https:\/\/[^\s]+$/i.test(earnLogoURI)
        ? earnLogoURI
        : undefined,
    ...(earnPayUsdc === '1' ? { payUsdc: true as const } : {}),
    offerKey:
      typeof earnOfferKey === 'string' && earnOfferKey
        ? earnOfferKey
        : undefined,
    utm: earnUtils.normalizeEarnUtmParams({
      utmSource: earnUtmSource,
      utmMedium: earnUtmMedium,
      utmCampaign: earnUtmCampaign,
    }),
    guide: earnGuide === '1' ? true : undefined,
    at,
  };
}

export type IEarnPageBannerLoadStatus =
  | 'loading'
  | 'resolved'
  | 'retryableError';

export function getNextEarnPageBannerLoadStatus({
  currentStatus,
  event,
}: {
  currentStatus: IEarnPageBannerLoadStatus;
  event: 'requestStarted' | 'requestResolved' | 'requestFailed';
}): IEarnPageBannerLoadStatus {
  if (event === 'requestResolved') {
    return 'resolved';
  }
  if (currentStatus === 'resolved') {
    return currentStatus;
  }
  return event === 'requestStarted' ? 'loading' : 'retryableError';
}

/**
 * Which home the Earn tab draws: the desktop design from 768 px on web,
 * desktop and the extension; the phone design's home (PHONE-BUILD-PLAN
 * Phase 4) on native and below 768 px once its phase is on; today's homes
 * there until then (kept for one release)
 */
export type IEarnHomeLayout = 'desktop' | 'phone' | 'legacyPhone';

export function getEarnHomeLayout({
  isDesktopDesign,
  isPhoneHome,
}: {
  isDesktopDesign: boolean;
  /** The 'home' phase of the phone rollout */
  isPhoneHome: boolean;
}): IEarnHomeLayout {
  if (isDesktopDesign) {
    return 'desktop';
  }
  return isPhoneHome ? 'phone' : 'legacyPhone';
}
