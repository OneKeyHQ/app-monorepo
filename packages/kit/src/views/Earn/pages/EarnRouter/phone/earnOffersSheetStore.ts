import { useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';

import type { IEarnDesktopHoldOffer } from '../../../components/desktopHome/earnDesktopHome.utils';

// What the Earn panel's Offers page (P412) lists, as the panel's form has it.
// The form publishes it while it is mounted, so the page pushed over it
// follows its offers, its pick and its network as they change
export type IEarnOffersSheet = {
  offers: IEarnDesktopHoldOffer[];
  selectedKey?: string;
  // The network's logo where an offer carries none of its own
  networkLogoURI?: string;
  // The offers span networks: each row names its own
  showsNetwork: boolean;
  // Comparing a kind of token: each row's token
  tokenOf?: (
    offer: IEarnDesktopHoldOffer,
  ) => { symbol: string; logoURI?: string } | undefined;
  // What comes before a row's deposit: a swap or a bridge from Pay with
  payRouteOf?: (offer: IEarnDesktopHoldOffer) => 'swap' | 'bridge' | undefined;
  // A deposit or a swap is running: nothing is picked until it ends
  disabled: boolean;
  // The network field over the rows (P413)
  networkField?: ReactNode;
  // One token's offers end on its whole kind (D212): the row comparing them
  compareClass?: {
    assetClass: IEarnAssetClass;
    // The best rate any token of the kind pays; unset where none pays yet
    rate?: number;
    logos: string[];
    // The home's list of the kind replaces the panel (P466); otherwise the
    // form compares the kind itself
    opensHome: boolean;
    onPress: () => void;
  };
  onSelect: (offer: IEarnDesktopHoldOffer) => void;
};

const sheets = new Map<string, IEarnOffersSheet>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function publishEarnOffersSheet(
  sheetId: string,
  sheet: IEarnOffersSheet,
) {
  sheets.set(sheetId, sheet);
  notify();
}

export function clearEarnOffersSheet(sheetId: string) {
  if (sheets.delete(sheetId)) notify();
}

export function readEarnOffersSheet(sheetId: string) {
  return sheets.get(sheetId);
}

export function useEarnOffersSheet(
  sheetId: string,
): IEarnOffersSheet | undefined {
  const read = useCallback(() => sheets.get(sheetId), [sheetId]);
  return useSyncExternalStore(subscribe, read, read);
}
