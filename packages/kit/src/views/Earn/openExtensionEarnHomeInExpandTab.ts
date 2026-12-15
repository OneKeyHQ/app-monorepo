import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  ETabEarnRoutes,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';
import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import type { IEarnUtmParams } from '@onekeyhq/shared/types/staking';

import { getShareNameByNetworkId } from './utils/earnShareNetworkUtils';

type IEarnHomeParams = NonNullable<ITabEarnParamList[ETabEarnRoutes.EarnHome]>;

// The DeFi home's address in the expand tab (the Earn tab's rewrite)
const EARN_HOME_PATH = '/defi';
// Navigator hides the extension's tab bar in the popup and the side panel
// below Tamagui's `md` breakpoint
const EXT_TAB_BAR_HIDDEN_MEDIA_QUERY = '(max-width: 767px)';

/**
 * Earn pages (the DeFi home, vault, reserve and list pages, My portfolio)
 * open in the expand tab wherever the extension shows no tab bar: the popup,
 * and a side panel narrower than 768px. Read at press time: a side panel can
 * be resized while it is open.
 */
export function shouldHandEarnPagesToExpandTab(): boolean {
  if (platformEnv.isExtensionUiPopup) {
    return true;
  }
  if (!platformEnv.isExtensionUiSidePanel) {
    return false;
  }
  return (
    globalThis.matchMedia?.(EXT_TAB_BAR_HIDDEN_MEDIA_QUERY)?.matches ?? true
  );
}

/**
 * The popup closes as soon as it loses focus, so it runs no Earn or Loans
 * window: they open in the expand tab. The side panel stays open and keeps
 * them in place.
 */
export function shouldHandEarnWindowsToExpandTab(): boolean {
  return Boolean(platformEnv.isExtensionUiPopup);
}

export type IEarnExpandTabTarget =
  | {
      kind: 'home';
      mode?: IEarnHomeParams['mode'];
      tab?: IEarnHomeParams['tab'];
      // The token whose row the home opens
      openSymbol?: string;
      // The kind whose list the home opens (the Earn window's Compare all)
      openCategory?: IEarnAssetClass;
      // With the portfolio tab: the protocols My portfolio scrolls to
      focusProtocols?: string[];
    }
  | {
      // A token's Earn window, opened over the home
      kind: 'offers';
      payUsdc?: true;
      symbol: string;
      networkId: string;
      logoURI?: string;
      allNetworks?: boolean;
      // The offer the window opens on (a vault page's Deposit, VAULT-07)
      offerKey?: string;
      // The campaign link's attribution that deposit carries
      utm?: IEarnUtmParams;
      // The Earn guide opened it: the window shows its step cards (GUIDE-01)
      guide?: boolean;
    }
  | {
      kind: 'vault';
      payUsdc?: true;
      networkId: string;
      symbol: string;
      provider: string;
      vault?: string;
    }
  | {
      kind: 'reserve';
      networkId: string;
      symbol: string;
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      logoURI?: string;
    };

export type IEarnExpandTabRoute = {
  path: string;
  params: Record<string, string>;
};

/**
 * The expand tab's address for a target. Vault and reserve pages use their
 * share links' paths. `openAt` makes every address unique, so a reused expand
 * tab takes it as a new hash navigation and the home handles it once.
 */
export function getEarnExpandTabRoute(
  target: IEarnExpandTabTarget,
  openAt: number,
): IEarnExpandTabRoute {
  const params: Record<string, string> = {};
  const setParam = (key: string, value: string | undefined) => {
    if (value) {
      params[key] = value;
    }
  };
  let path = EARN_HOME_PATH;
  switch (target.kind) {
    case 'offers':
      setParam('earnSymbol', target.symbol);
      setParam('earnNetworkId', target.networkId);
      setParam('earnAllNetworks', target.allNetworks ? '1' : undefined);
      setParam('earnLogoURI', target.logoURI);
      setParam('earnOfferKey', target.offerKey);
      if (target.payUsdc) setParam('earnPayUsdc', '1');
      setParam('earnUtmSource', target.utm?.utmSource);
      setParam('earnUtmMedium', target.utm?.utmMedium);
      setParam('earnUtmCampaign', target.utm?.utmCampaign);
      setParam('earnGuide', target.guide ? '1' : undefined);
      break;
    case 'vault': {
      // A network without a share name keeps its id, which the share page
      // also resolves
      const network =
        getShareNameByNetworkId(target.networkId) ?? target.networkId;
      path = `/earn/${[network, target.symbol, target.provider.toLowerCase()]
        .map((segment) => encodeURIComponent(segment))
        .join('/')}`;
      setParam('vault', target.vault);
      if (target.payUsdc) setParam('earnPayUsdc', '1');
      break;
    }
    case 'reserve':
      path = `/borrow/${[
        target.networkId,
        target.symbol,
        target.provider.toLowerCase(),
      ]
        .map((segment) => encodeURIComponent(segment))
        .join('/')}`;
      setParam('marketAddress', target.marketAddress);
      setParam('reserveAddress', target.reserveAddress);
      setParam('logoURI', target.logoURI);
      break;
    case 'home':
      setParam('mode', target.mode);
      setParam('tab', target.tab);
      setParam('openSymbol', target.openSymbol);
      setParam('openCategory', target.openCategory);
      // One param: the home splits it (parseEarnHomeFocusProtocols)
      setParam('focusProtocols', target.focusProtocols?.join(','));
      break;
  }
  params.openAt = String(openAt);
  return { path, params };
}

let lastOpenAt = 0;

/** Opens the target in the expand tab, then closes the popup. */
export function openExtensionEarnInExpandTab(target: IEarnExpandTabTarget) {
  lastOpenAt = Math.max(Date.now(), lastOpenAt + 1);
  return backgroundApiProxy.serviceApp
    .openExtensionExpandTab(getEarnExpandTabRoute(target, lastOpenAt))
    .then(closeExtensionPopupAfterExpandTabOpen);
}

export function openExtensionEarnHomeInExpandTab() {
  return openExtensionEarnInExpandTab({ kind: 'home' });
}
