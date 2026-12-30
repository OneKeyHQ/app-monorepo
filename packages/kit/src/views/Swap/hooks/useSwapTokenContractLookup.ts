import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import {
  filterSwapTokenContractNetworks,
  findSwapTokensByContract,
  getSwapTokenContractKeyword,
} from '../utils/swapTokenContractLookupUtils';

export type ISwapTokenContractLookupNetwork = {
  networkId: string;
  name?: string;
  logoURI?: string;
  accountAddress?: string;
  accountId?: string;
};

export type ISwapTokenContractLookupSuggestion = {
  networkId: string;
  name?: string;
  logoURI?: string;
  isLookingUp: boolean;
};

const NO_TOKENS: ISwapToken[] = [];
const NO_SUGGESTIONS: ISwapTokenContractLookupSuggestion[] = [];
const NO_LOOKUPS: Record<string, ISwapToken[] | undefined> = {};

/**
 * A token selector's handling of search text that is exactly 32-byte hex. Such
 * text may be a private key, so it is never searched. It is matched against
 * the tokens the selector already has, which sends nothing. When none matches,
 * each of `networks` where the text has the form of a token contract becomes a
 * suggestion: the user can ask for a lookup by contract address there, and
 * only that sends it.
 */
export function useSwapTokenContractLookup({
  keywords,
  enabled = true,
  knownTokenSources,
  networks,
  protocol,
  currency,
  isAnswerCurrent,
}: {
  keywords?: string;
  enabled?: boolean;
  // Tokens the selector already has on the device, most trusted first. The
  // array is compared by identity: memoize it.
  knownTokenSources: (readonly ISwapToken[] | undefined)[];
  // Where a lookup may go, each with the account whose balance it shows.
  networks: readonly ISwapTokenContractLookupNetwork[];
  protocol?: string;
  currency?: string;
  // For a selector that shows another owner's balances: whether an answer
  // still belongs to the owner on screen.
  isAnswerCurrent?: () => Promise<boolean>;
}) {
  const intl = useIntl();
  const contractAddress = enabled
    ? getSwapTokenContractKeyword(keywords)
    : undefined;
  const knownTokens = useMemo(
    () =>
      contractAddress
        ? findSwapTokensByContract({
            contractAddress,
            sources: knownTokenSources,
          })
        : NO_TOKENS,
    [contractAddress, knownTokenSources],
  );
  const lookupNetworks = useMemo(
    () =>
      contractAddress
        ? filterSwapTokenContractNetworks({ contractAddress, networks })
        : [],
    [contractAddress, networks],
  );
  // What the answers belong to: the text, and whose balances they carry.
  const lookupKey = contractAddress
    ? JSON.stringify([
        contractAddress,
        lookupNetworks.map(({ networkId, accountAddress, accountId }) => [
          networkId,
          accountAddress,
          accountId,
        ]),
        protocol,
        currency,
      ])
    : '';
  // Per network: `undefined` while its lookup runs, then the tokens it found.
  const [lookups, setLookups] = useState<{
    key: string;
    byNetworkId: Record<string, ISwapToken[] | undefined>;
  }>({ key: lookupKey, byNetworkId: NO_LOOKUPS });
  // The request each network is waiting for.
  const requestSeqRef = useRef(0);
  const requestsRef = useRef<{
    key: string;
    idByNetworkId: Record<string, number>;
  }>({ key: lookupKey, idByNetworkId: {} });
  // Another query starts with no lookup running and none answered. A request
  // of the query before it then finds no place for its answer, also when that
  // query is typed again later.
  if (lookups.key !== lookupKey) {
    setLookups({ key: lookupKey, byNetworkId: NO_LOOKUPS });
  }
  if (requestsRef.current.key !== lookupKey) {
    requestsRef.current = { key: lookupKey, idByNetworkId: {} };
  }
  const byNetworkId =
    lookups.key === lookupKey ? lookups.byNetworkId : NO_LOOKUPS;
  // A selector closed while a lookup runs has no place for its answer, and
  // the toast of its failure would show on the screen after it.
  useEffect(
    () => () => {
      requestsRef.current.idByNetworkId = {};
    },
    [],
  );

  const lookUp = useCallback(
    async (networkId: string) => {
      const network = lookupNetworks.find(
        (item) => item.networkId === networkId,
      );
      if (!contractAddress || !network) {
        return;
      }
      const key = lookupKey;
      const requests = requestsRef.current;
      if (requests.key !== key) {
        return;
      }
      requestSeqRef.current += 1;
      const requestId = requestSeqRef.current;
      requests.idByNetworkId[networkId] = requestId;
      const isCurrentRequest = () =>
        requestsRef.current === requests &&
        requests.idByNetworkId[networkId] === requestId;
      const setNetworkLookup = (
        update: (next: Record<string, ISwapToken[] | undefined>) => void,
      ) =>
        setLookups((previous) => {
          if (previous.key !== key) {
            return previous;
          }
          const next = { ...previous.byNetworkId };
          update(next);
          return { key, byNetworkId: next };
        });
      // Ends this request, unless another one has taken its place: with the
      // tokens it found, or back to the suggestion without any.
      const finish = (found?: ISwapToken[]) => {
        if (!isCurrentRequest()) {
          return false;
        }
        delete requests.idByNetworkId[networkId];
        setNetworkLookup((next) => {
          if (found) {
            next[networkId] = found;
          } else {
            delete next[networkId];
          }
        });
        return true;
      };
      setNetworkLookup((next) => {
        next[networkId] = undefined;
      });
      try {
        const tokens =
          await backgroundApiProxy.serviceSwap.fetchSwapTokensByHex64Contract({
            contractAddress,
            network: {
              networkId,
              accountAddress: network.accountAddress,
              accountId: network.accountId,
            },
            protocol,
            currency,
          });
        if (!isCurrentRequest()) {
          return;
        }
        if (isAnswerCurrent && !(await isAnswerCurrent())) {
          finish();
          return;
        }
        finish(
          tokens.map((token) =>
            token.networkLogoURI || !network.logoURI
              ? token
              : { ...token, networkLogoURI: network.logoURI },
          ),
        );
      } catch {
        if (!finish()) {
          return;
        }
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.token_selector_search_failed__title,
          }),
          message: intl.formatMessage({
            id: ETranslations.token_selector_search_failed__desc,
          }),
        });
      }
    },
    [
      contractAddress,
      currency,
      intl,
      isAnswerCurrent,
      lookupKey,
      lookupNetworks,
      protocol,
    ],
  );

  const tokens = useMemo(() => {
    if (knownTokens.length) {
      return knownTokens;
    }
    const found = lookupNetworks.flatMap(
      (network) => byNetworkId[network.networkId] ?? [],
    );
    return found.length ? found : NO_TOKENS;
  }, [byNetworkId, knownTokens, lookupNetworks]);
  // The networks a lookup can still go to. None once a token is on screen:
  // one contract is one token.
  const suggestions = useMemo(
    () =>
      tokens.length
        ? NO_SUGGESTIONS
        : lookupNetworks.flatMap((network) =>
            Array.isArray(byNetworkId[network.networkId])
              ? []
              : [
                  {
                    networkId: network.networkId,
                    name: network.name,
                    logoURI: network.logoURI,
                    isLookingUp: network.networkId in byNetworkId,
                  },
                ],
          ),
    [byNetworkId, lookupNetworks, tokens.length],
  );

  return {
    // Set while the search text is 32-byte hex
    contractAddress,
    tokens,
    suggestions,
    lookUp,
  };
}
