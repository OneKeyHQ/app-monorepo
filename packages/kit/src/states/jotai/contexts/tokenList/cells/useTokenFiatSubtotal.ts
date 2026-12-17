import { useMemo } from 'react';

// oxlint-disable-next-line no-restricted-imports -- Local derived read-only atom over token list cell projection.
import { atom, useAtomValue } from 'jotai';

import { isAgg } from '@onekeyhq/kit-bg/src/states/jotai/contexts/tokenList/cellsPure/pure';
import { sumFiatValuesFromTokens } from '@onekeyhq/shared/src/utils/tokenValueUtils';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { useTokenListContextData } from '../atoms';

import { aggCell, cell, ensureStoreProjection, meta } from './projection';

export function useTokenFiatSubtotal(tokens?: IAccountToken[]): string {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const store = useTokenListContextData().store!;
  const subtotalAtom = useMemo(() => {
    const { valuationUpdating } = ensureStoreProjection(store);
    let lastValue = '0';
    return atom((get) => {
      if (!tokens?.length) return '0';
      // Detach cell dependencies until the complete synchronous frame lands.
      if (get(valuationUpdating)) return lastValue;
      const map: Record<string, ITokenFiat> = {};
      for (const token of tokens) {
        const aggregate = isAgg(token.$key, get(meta(store, token.$key)));
        const fiat = get(
          aggregate ? aggCell(store, token.$key) : cell(store, token.$key),
        );
        if (fiat) map[token.$key] = fiat;
      }
      lastValue = sumFiatValuesFromTokens(tokens, map).toFixed();
      return lastValue;
    });
  }, [store, tokens]);

  return useAtomValue(subtotalAtom, { store });
}
