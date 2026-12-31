// What an account holds, in the currency that is on, worked out as the app's own rows do (accountSelectorValueV2.ts).
import BigNumber from 'bignumber.js';

import type { IAccountSelectorValueItem } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { calculateAccountTotalValue } from '@onekeyhq/shared/src/utils/tokenUtils';

import { convertFiat } from '../../utils/fiatConvert';

type ITotalParams = Parameters<typeof calculateAccountTotalValue>[0];

export type IWorthAsk = {
  item?: IAccountSelectorValueItem;
  // Of the account in use, which is known sooner than the others.
  active?: {
    value?: IAccountSelectorValueItem['value'];
    currency?: string;
  };
  walletId: string;
  linkedAccountId: string;
  // The one network meant, if it is not all of them.
  linkedNetworkId?: string;
  mergeDeriveAssetsEnabled?: boolean;
  networks?: {
    compatibleNetworks: ITotalParams['enabledNetworksCompatibleWithWalletId'];
    networkInfoMap: ITotalParams['networkInfoMap'];
  };
  currencyMap: Parameters<typeof convertFiat>[0]['currencyMap'];
  targetCurrency: string;
};

// None: there is nothing to say of it, which is not zero.
export function worthOf({
  item,
  active,
  walletId,
  linkedAccountId,
  linkedNetworkId,
  mergeDeriveAssetsEnabled,
  networks,
  currencyMap,
  targetCurrency,
}: IWorthAsk): BigNumber | undefined {
  if (!item?.currency) return undefined;
  const own = active ?? item;
  const currency = own.currency ?? item.currency;
  const tokensValue = own.value ?? '';
  const { deFi } = item;
  const perps = deFi?.perpsNetWorthUsd
    ? convertFiat({
        value: deFi.perpsNetWorthUsd,
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currency,
        currencyMap,
      })
    : '0';
  const one = linkedNetworkId ?? '';
  const onOne = new BigNumber(deFi?.overview?.[one]?.netWorth ?? '0')
    .plus(perps)
    .toFixed();
  let total: string | undefined;
  if (typeof tokensValue === 'string') {
    total = calculateAccountTotalValue({ tokensValue, deFiNetWorth: onOne });
  } else if (one && mergeDeriveAssetsEnabled) {
    total = calculateAccountTotalValue({
      tokensValue,
      deFiNetWorth: 0,
      mergeDeriveAssetsEnabled: true,
      networkId: one,
    });
  } else if (one && !networkUtils.isAllNetwork({ networkId: one })) {
    total = calculateAccountTotalValue({
      tokensValue,
      // With nothing read there of either, it is not known, and is not said to be zero.
      deFiNetWorth:
        deFi?.overview?.[one]?.netWorth === undefined &&
        deFi?.perpsNetWorthUsd === undefined
          ? undefined
          : onOne,
      accountId: linkedAccountId,
      networkId: one,
    });
  } else if (networks) {
    total = calculateAccountTotalValue({
      tokensValue,
      deFiNetWorth: Object.values(deFi?.overview ?? {})
        .reduce(
          (sum, current) => sum.plus(current?.netWorth ?? '0'),
          new BigNumber(perps),
        )
        .toFixed(),
      walletId,
      enabledNetworksCompatibleWithWalletId: networks.compatibleNetworks,
      networkInfoMap: networks.networkInfoMap,
    });
  }
  if (!total || total === '--') return undefined;
  return new BigNumber(
    convertFiat({
      value: total,
      sourceCurrency: currency,
      targetCurrency,
      currencyMap,
    }),
  );
}
