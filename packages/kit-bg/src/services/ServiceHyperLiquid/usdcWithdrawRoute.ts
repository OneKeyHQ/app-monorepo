import { HttpTransport } from '@nktkas/hyperliquid';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { requestLoggedHyperLiquidTransport } from './utils/logHyperLiquidApiFailure';
import { createWithdrawQuoteCache } from './withdrawQuoteCache';

// Hyperliquid's preferred USDC route applies to Arbitrum. External chains
// without a legacy bridge use CCTP independently of this preference.
export type IUsdcWithdrawRoute = 'bridge' | 'cctp';

// Absent from the pinned SDK's info client, so the request goes through the
// transport rather than bumping @nktkas/hyperliquid on a release branch.
interface IUsdcRoutingResponse {
  depositRoute?: string;
  withdrawalRoute?: string;
}

const routes = createWithdrawQuoteCache<'arbitrum', IUsdcWithdrawRoute>();

// A failed lookup teaches us nothing, so fall back to the rail that has always
// worked rather than one Hyperliquid may have turned off.
const FALLBACK_ROUTE: IUsdcWithdrawRoute = 'bridge';

// A rail seen live beats the blind fallback, so one failed lookup cannot
// downgrade the user to the 5x more expensive bridge.
let lastResolvedRoute: IUsdcWithdrawRoute | undefined;

function parseRoute(value: unknown): IUsdcWithdrawRoute | undefined {
  return value === 'cctp' || value === 'bridge' ? value : undefined;
}

async function fetchWithdrawRoute(): Promise<IUsdcWithdrawRoute> {
  const response =
    await requestLoggedHyperLiquidTransport<IUsdcRoutingResponse>(
      new HttpTransport(),
      'info',
      { type: 'usdcRouting' },
      { action: 'usdcRouting' },
    );
  const route = parseRoute(response?.withdrawalRoute);
  if (!route) {
    throw new OneKeyLocalError('Unsupported Hyperliquid withdrawal route');
  }
  return route;
}

export async function getUsdcWithdrawRoute(
  params: { forceRefresh?: boolean; requireConfirmed?: boolean } = {},
): Promise<IUsdcWithdrawRoute | undefined> {
  try {
    const route = await routes.read(
      'arbitrum',
      fetchWithdrawRoute,
      Boolean(params.forceRefresh),
    );
    lastResolvedRoute = route;
    return route;
  } catch {
    return params.forceRefresh || params.requireConfirmed
      ? undefined
      : (lastResolvedRoute ?? FALLBACK_ROUTE);
  }
}

export async function getLiveUsdcWithdrawRoute(): Promise<IUsdcWithdrawRoute> {
  const route = await routes.read('arbitrum', fetchWithdrawRoute, true);
  lastResolvedRoute = route;
  return route;
}

export function clearUsdcWithdrawRouteCacheForTest() {
  routes.clear();
  lastResolvedRoute = undefined;
}
