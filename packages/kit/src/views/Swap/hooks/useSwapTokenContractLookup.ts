import { useCallback, useMemo, useRef, useState } from 'react';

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
  const lookupKeyRef = useRef(lookupKey);
  lookupKeyRef.current = lookupKey;
  // Per network: `undefined` while its lookup runs, then the tokens it found.
  const [lookups, setLookups] = useState<{
    key: string;
    byNetworkId: Record<string, ISwapToken[] | undefined>;
  }>({ key: '', byNetworkId: NO_LOOKUPS });
  const byNetworkId =
    lookups.key === lookupKey ? lookups.byNetworkId : NO_LOOKUPS;

  const lookUp = useCallback(
    async (networkId: string) => {
      const network = lookupNetworks.find(
        (item) => item.networkId === networkId,
      );
      if (!contractAddress || !network) {
        return;
      }
      const key = lookupKey;
      const setAnswer = (answer: { tokens?: ISwapToken[]; failed?: boolean }) =>
        setLookups((previous) => {
          const next = {
            ...(previous.key === key ? previous.byNetworkId : undefined),
          };
          if (answer.failed) {
            delete next[networkId];
          } else {
            next[networkId] = answer.tokens;
          }
          return { key, byNetworkId: next };
        });
      setAnswer({});
      try {
        const tokens =
          await backgroundApiProxy.serviceSwap.fetchSwapTokensByHex64Contract({
            contractAddress,
            networks: [
              {
                networkId,
                accountAddress: network.accountAddress,
                accountId: network.accountId,
              },
            ],
            protocol,
            currency,
          });
        if (
          lookupKeyRef.current !== key ||
          (isAnswerCurrent && !(await isAnswerCurrent())) ||
          lookupKeyRef.current !== key
        ) {
          return;
        }
        setAnswer({
          tokens: tokens.map((token) =>
            token.networkLogoURI || !network.logoURI
              ? token
              : { ...token, networkLogoURI: network.logoURI },
          ),
        });
      } catch {
        if (lookupKeyRef.current !== key) {
          return;
        }
        // Back to the suggestion
        setAnswer({ failed: true });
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
