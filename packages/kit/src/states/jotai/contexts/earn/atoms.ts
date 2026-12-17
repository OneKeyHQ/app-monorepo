import memoizee from 'memoizee';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  // eslint-disable-next-line @typescript-eslint/no-restricted-imports
  atom,
  createJotaiContext,
} from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import type {
  EAvailableAssetsTypeEnum,
  IEarnPermitCache,
} from '@onekeyhq/shared/types/earn';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IEarnAtomData,
  IEarnPortfolioInvestment,
} from '@onekeyhq/shared/types/staking';

const {
  Provider: ProviderJotaiContextEarn,
  contextAtom,
  contextAtomMethod,
} = createJotaiContext();
export { ProviderJotaiContextEarn, contextAtomMethod };

export const { atom: basicEarnAtom, useContextAtom } =
  contextAtom<IEarnAtomData>({
    earnAccount: {},
    availableAssetsByType: {},
    recommendedTokens: [],
    refreshTrigger: 0,
  });

export const { atom: earnStorageReadyAtom, use: useEarnStorageReadyAtom } =
  contextAtom<boolean>(false);

const INIT = Symbol('INIT');
export const earnAtom = memoizee(() =>
  atom(
    (get) => ({
      ...get(basicEarnAtom()),
      isMounted: get(earnStorageReadyAtom()),
    }),
    (get, set, arg: typeof INIT | IEarnAtomData) => {
      if (arg === INIT) {
        const read = () => backgroundApiProxy.simpleDb.earn.getEarnData();
        void read()
          .catch(read)
          .then(
            (data) => {
              set(basicEarnAtom(), {
                ...data,
                earnAccount: data.earnAccount || {},
                availableAssetsByType: data.availableAssetsByType || {},
                recommendedTokens: data.recommendedTokens || [],
                refreshTrigger: data.refreshTrigger || 0,
              });
              set(earnStorageReadyAtom(), true);
            },
            () => {
              if (!get(earnStorageReadyAtom())) {
                Toast.error({
                  title: ETranslations.global_unknown_error,
                  message: ETranslations.global_unknown_error_retry_message,
                });
              }
            },
          );
      } else {
        set(basicEarnAtom(), arg);
      }
    },
  ),
);

earnAtom().onMount = (setAtom) => {
  setAtom(INIT);
};

export const { atom: earnPermitCacheAtom, use: useEarnPermitCacheAtom } =
  contextAtom<Record<string, IEarnPermitCache>>({});

// Runtime-only request state. The catalog itself stays in earnAtom's persisted data.
export const { atom: earnAssetRequestsAtom, use: useEarnAssetRequestsAtom } =
  contextAtom<
    Partial<
      Record<
        EAvailableAssetsTypeEnum,
        { pending?: Promise<void>; failed: boolean }
      >
    >
  >({});

export const { atom: earnLoadingStatesAtom, use: useEarnLoadingStatesAtom } =
  contextAtom<Record<string, boolean>>({});

export type IEarnPrincipalRead = 'complete' | 'failed' | 'airdropIncomplete';

export const {
  atom: earnPortfolioInvestmentsAtom,
  use: useEarnPortfolioInvestmentsAtom,
} = contextAtom<
  Record<
    string,
    {
      accountScope: string;
      investments: IEarnPortfolioInvestment[];
      principalRead?: IEarnPrincipalRead;
      /** Scoped failures from the last full read. Absent on a discovery failure. */
      unavailableNormalKeys?: string[];
    }
  >
>({});

export type IEarnPortfolioReadFailures = {
  discovery: boolean;
  /** Entire failed scopes. Per-vault errors live on each cached response. */
  scopes: string[];
};

export type IEarnPortfolioReadScope = {
  key: string;
  networkId: string;
  provider: string;
};

/**
 * Phone positions page (OK-61377): the last response of every
 * (account, network, provider) scope, stored under the earn account key and
 * bound to the wallet's current address scope.
 */
export const {
  atom: earnPortfolioPositionsAtom,
  use: useEarnPortfolioPositionsAtom,
} = contextAtom<
  Record<
    string,
    {
      accountScope: string;
      scopes: Record<string, IEarnPortfolioPositionsResponse>;
      /** Wide readers need every discovered scope, including outstanding ones. */
      requestedScopes?: IEarnPortfolioReadScope[];
      failures?: IEarnPortfolioReadFailures;
    }
  >
>({});

export const useEarnAtom = () => useContextAtom(earnAtom());
