import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { USDC_TOKEN_INFO } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

export function isPerpsDirectDepositToken(token?: {
  networkId?: string;
  contractAddress?: string;
}) {
  return equalTokenNoCaseSensitive({
    token1: token,
    token2: {
      networkId: PERPS_NETWORK_ID,
      contractAddress: USDC_TOKEN_INFO.address,
    },
  });
}

export function shouldWaitForPerpsDepositQuoteAccount({
  hasValidDepositQuoteInput,
  isDepositQuoteAccountLoading,
}: {
  hasValidDepositQuoteInput: boolean;
  isDepositQuoteAccountLoading: boolean | undefined;
}) {
  return hasValidDepositQuoteInput && isDepositQuoteAccountLoading === true;
}
