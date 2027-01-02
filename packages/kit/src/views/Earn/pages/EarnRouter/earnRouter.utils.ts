import { isTagElement, parse } from '@formatjs/icu-messageformat-parser';
import BigNumber from 'bignumber.js';

import { isSwapQuoteMultiplierCompatible } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchQuoteResult,
  ISwapNetwork,
  ISwapNetworkBase,
  ISwapToken,
  ISwapTokenBase,
} from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopWalletNetworkGroup,
  IEarnDesktopWalletTokenGroup,
} from '../../components/desktopHome/earnDesktopHome.utils';
import type { MessageFormatElement } from '@formatjs/icu-messageformat-parser';

function collectTipText(
  elements: MessageFormatElement[],
  source: string,
): string {
  return elements
    .map((element) => {
      if (isTagElement(element)) {
        return collectTipText(element.children, source);
      }
      const location = element.location;
      return location
        ? source.slice(location.start.offset, location.end.offset)
        : '';
    })
    .join('');
}

export function getEarnOfferTipText(value?: string | null) {
  const source = value ?? '';
  let text = source;
  if (source.includes('<')) {
    try {
      const elements = parse(source, { captureLocation: true });
      text = collectTipText(elements, source);
    } catch {
      // Malformed rich text falls back to the original React text.
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

// ---------- Pay with ----------

export type IEarnRouterPayToken = {
  key: string;
  token: IAccountToken;
  /** The network the token is on: another than the deposit's is bridged */
  networkId: string;
  /** The wallet's account there, which pays; unset for a pick not held */
  accountId?: string;
  payerLabel?: string;
  /** Retains selection identity when the wallet stops listing the holding. */
  isHoldingFallback?: boolean;
  /** The balance in display units */
  amount: string;
  /** Its value in USD, the basis the token cache keeps; '0' in another */
  fiatValueUsd: string;
  /** One unit's price in USD, on the same terms */
  priceUsd: string;
  /** The token the offer itself takes in, on the offer's network */
  isDepositToken: boolean;
};

type IEarnDepositAsset = { address?: string; isNative?: boolean };

export function matchesEarnDepositToken(
  token: IEarnDepositAsset,
  networkId: string,
  target: IEarnDepositAsset | undefined,
  targetNetworkId: string,
) {
  if (!target || !networkId || networkId !== targetNetworkId) return false;
  if (token.isNative || target.isNative)
    return Boolean(token.isNative && target.isNative);
  if (!token.address || !target.address) return false;
  return equalTokenNoCaseSensitive({
    token1: { networkId, contractAddress: token.address },
    token2: { networkId: targetNetworkId, contractAddress: target.address },
  });
}

// The wallet's tokens on the router's network, as Pay with lists them: the
// deposit token first, then the most valuable. Positions (DeFi-marked),
// shared-balance twins and empty balances stay out. Given `payableSymbols`
// (the tokens Earn itself lists), only those and the network's own coin stay:
// a receipt token, an LP or a PT is already earning somewhere
export function listPayTokens({
  group,
  depositSymbol,
  depositNetworkId,
  payableSymbols,
  depositToken,
}: {
  // One network's tokens: the account and network they are on, where known
  group?: IEarnDesktopWalletTokenGroup & {
    networkId?: string;
    accountId?: string;
    payerLabel?: string;
  };
  depositSymbol: string;
  // The offer's network: the deposit token is the symbol there only
  depositNetworkId?: string;
  /** Lowercased */
  payableSymbols?: Set<string>;
  depositToken?: IEarnDepositAsset;
}): IEarnRouterPayToken[] {
  if (!group) {
    return [];
  }
  const depositKey = depositSymbol.toLowerCase();
  const tokens: IEarnRouterPayToken[] = [];
  group.tokens.forEach((token) => {
    const fiat = group.map[token.$key];
    if (!fiat || token.defiMarked || fiat.sharedBalanceExcludedFromTotal) {
      return;
    }
    const symbolKey = token.symbol.toLowerCase();
    if (
      payableSymbols &&
      !token.isNative &&
      symbolKey !== depositKey &&
      !payableSymbols.has(symbolKey)
    ) {
      return;
    }
    const balanceMultiplier = fiat.balanceMultiplier ?? token.balanceMultiplier;
    const amount = new BigNumber(
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: fiat.balanceParsed,
        balanceMultiplier,
      }),
    );
    if (!amount.isFinite() || amount.lte(0)) {
      return;
    }
    const isUsd = (fiat.currency ?? USD_CURRENCY_ID) === USD_CURRENCY_ID;
    const value = new BigNumber(fiat.fiatValue);
    const price = new BigNumber(fiat.price ?? 0);
    const networkId = group.networkId || token.networkId || '';
    tokens.push({
      key: token.$key,
      // Quote eligibility must see the same multiplier as the displayed balance.
      token:
        token.balanceMultiplier === balanceMultiplier
          ? token
          : { ...token, balanceMultiplier },
      networkId,
      accountId: group.accountId,
      payerLabel: group.payerLabel,
      amount: amount.toFixed(),
      fiatValueUsd: isUsd && value.isFinite() ? value.toFixed() : '0',
      priceUsd: isUsd && price.isFinite() ? price.toFixed() : '0',
      isDepositToken: matchesEarnDepositToken(
        token,
        networkId,
        depositToken,
        depositNetworkId ?? networkId,
      ),
    });
  });
  return tokens.toSorted((a, b) => {
    if (a.isDepositToken !== b.isDepositToken) {
      return a.isDepositToken ? -1 : 1;
    }
    return new BigNumber(b.fiatValueUsd).comparedTo(a.fiatValueUsd) ?? 0;
  });
}

/** A pasted address displays only this account's holdings of that exact contract. */
export function getEarnContractBalance(
  groups: IEarnDesktopWalletNetworkGroup[],
  networkId: string,
  address: string,
) {
  // No address names no contract (a native coin's is empty)
  if (!address.trim()) return { balance: undefined, fiatValue: undefined };
  const contract = normalizeTokenContractAddress({
    networkId,
    contractAddress: address,
  });
  let balance = new BigNumber(0);
  let fiatValue = new BigNumber(0);
  groups.forEach((group) => {
    if (group.networkId !== networkId) return;
    listPayTokens({ group, depositSymbol: '' }).forEach((item) => {
      if (
        item.token.isNative ||
        normalizeTokenContractAddress({
          networkId,
          contractAddress: item.token.address,
        }) !== contract
      )
        return;
      balance = balance.plus(item.amount);
      fiatValue = fiatValue.plus(item.fiatValueUsd);
    });
  });
  return {
    balance: balance.gt(0) ? balance.toFixed() : undefined,
    fiatValue: fiatValue.gt(0) ? fiatValue.toNumber() : undefined,
  };
}

// Pay with starts on the deposit token when the wallet holds it, else on the
// most valuable token the wallet holds on that network that can fund it
export function pickDefaultPayToken(
  tokens: IEarnRouterPayToken[],
  funding?: IEarnDepositFunding,
): IEarnRouterPayToken | undefined {
  const deposit = tokens.find((item) => item.isDepositToken);
  if (deposit) return deposit;
  if (funding) {
    if (!canPayEarnDepositWithOtherTokens(funding, false)) return undefined;
    return (
      tokens.find((item) => canFundEarnDepositOnNetwork(item, funding)) ??
      tokens[0]
    );
  }
  return tokens[0];
}

/**
 * The wallet's tokens on every network, as Pay with lists them when it
 * bridges (11-05): the deposit token on the offer's network first, the
 * same token elsewhere next, then the most valuable
 */
export function listPayTokensAcrossNetworks({
  groups,
  depositSymbol,
  depositNetworkId,
  payableSymbols,
  depositToken,
}: {
  groups: IEarnDesktopWalletNetworkGroup[];
  depositSymbol: string;
  depositNetworkId: string;
  /** Lowercased */
  payableSymbols?: Set<string>;
  depositToken?: IEarnDepositAsset;
}): IEarnRouterPayToken[] {
  const depositKey = depositSymbol.toLowerCase();
  const rank = (item: IEarnRouterPayToken) => {
    if (item.isDepositToken) {
      return 0;
    }
    return item.token.symbol.toLowerCase() === depositKey ? 1 : 2;
  };
  return groups
    .flatMap((group) =>
      listPayTokens({
        group,
        depositSymbol,
        depositNetworkId,
        payableSymbols,
        depositToken,
      }),
    )
    .toSorted(
      (a, b) =>
        rank(a) - rank(b) ||
        (new BigNumber(b.fiatValueUsd).comparedTo(a.fiatValueUsd) ?? 0),
    );
}

type IEarnSwapNetworkSupport = Pick<
  ISwapNetworkBase,
  'networkId' | 'supportCrossChainSwap'
>;

/**
 * Across networks, the tokens Swap can bring to the deposit's network: the
 * ones already on it, and the ones on a network Swap bridges from when Swap
 * bridges into the deposit's network too. A chain Swap doesn't list (ZEC's)
 * neither shows in Pay with nor starts it. Until Swap's networks are in, or
 * when they fail, the list stays as the wallet's
 */
export function filterPayTokensBySwapNetworks<
  T extends Pick<IEarnRouterPayToken, 'networkId'>,
>({
  tokens,
  depositNetworkId,
  swapNetworks,
}: {
  tokens: T[];
  depositNetworkId: string;
  swapNetworks?: IEarnSwapNetworkSupport[];
}): T[] {
  if (!swapNetworks?.length) {
    return tokens;
  }
  const bridgeNetworkIds = new Set(
    swapNetworks
      .filter((item) => item.supportCrossChainSwap)
      .map((item) => item.networkId),
  );
  const bridgesIn = bridgeNetworkIds.has(depositNetworkId);
  const kept = tokens.filter(
    (item) =>
      item.networkId === depositNetworkId ||
      (bridgesIn && bridgeNetworkIds.has(item.networkId)),
  );
  return kept.length === tokens.length ? tokens : kept;
}

/**
 * The networks Pay with's picker lists across networks: the deposit's, and
 * each one a bridge leaves from where the wallet holds a token Pay with
 * takes. Any other has nothing to pay with
 */
export function listPayWithPickerNetworks({
  swapNetworks,
  depositNetworkId,
  heldTokens,
}: {
  swapNetworks: ISwapNetwork[];
  depositNetworkId: string;
  heldTokens: Pick<ISwapTokenBase, 'networkId'>[];
}): ISwapNetwork[] {
  const heldNetworkIds = new Set(heldTokens.map((item) => item.networkId));
  return swapNetworks.filter(
    (item) =>
      !item.isAllNetworks &&
      (item.networkId === depositNetworkId ||
        (Boolean(item.supportCrossChainSwap) &&
          heldNetworkIds.has(item.networkId))),
  );
}

/**
 * What can pay for a deposit on the deposit's own network: the deposit
 * token, a token the provider takes in itself (a zap), or a token a swap
 * turns into the deposit token where the swap's receipt proves the amount
 */
export type IEarnDepositFunding = {
  depositNetworkId: string;
  // The token the deposit takes, as a swap would deliver it
  depositToken?: {
    address?: string;
    isNative?: boolean;
    decimals?: number;
    balanceMultiplier?: string;
  };
  /** Canonical wrapped token a same-chain swap delivers when depositToken is native */
  swapOutputToken?: {
    address?: string;
    isNative?: boolean;
    decimals?: number;
    balanceMultiplier?: string;
  };
  // The tokens the provider takes in itself (Pendle, native staking)
  zapInputs?: { address?: string; isNative?: boolean }[];
  // False where the protocol runs the stake itself: no combined order of a
  // swap and the deposit; another token pays in two steps through Swap
  supportsSwapFunding?: boolean;
  /** True where the two-step standalone Swap flow (useEarnWays) can run */
  supportsStandaloneSwap?: boolean;
};

export function canFundEarnDepositOnNetwork(
  payToken: IEarnRouterPayToken,
  funding: IEarnDepositFunding,
) {
  const { depositNetworkId, depositToken, zapInputs } = funding;
  if (payToken.networkId !== depositNetworkId) {
    return false;
  }
  const mode = resolvePayMode({
    payToken,
    takesOtherTokens: Boolean(zapInputs?.length),
    zapInputs,
    depositNetworkId,
  });
  if (mode === 'direct' || mode === 'zap') {
    return true;
  }
  // A protocol that runs the deposit itself (Unitas), or a non-EVM contract
  // token (Solana Kamino), is paid here too where standalone ways run: the
  // swap is a step of its own, then the deposit (12-10)
  const swapOutput = funding.swapOutputToken ?? depositToken;
  if (
    mode !== 'swapThenDeposit' ||
    swapOutput?.decimals === undefined ||
    tokenRebaseUtils.isScalingBalanceMultiplier(
      payToken.token.balanceMultiplier,
    )
  ) {
    return false;
  }
  const output = {
    networkId: depositNetworkId,
    contractAddress: swapOutput.address ?? '',
    isNative: swapOutput.isNative,
    decimals: swapOutput.decimals,
    balanceMultiplier: swapOutput.balanceMultiplier,
  };
  if (funding.supportsStandaloneSwap !== false) {
    return canVerifyEarnStandaloneSwapOutput({
      payNetworkId: payToken.networkId,
      token: output,
    });
  }
  if (funding.supportsSwapFunding === false) {
    return false;
  }
  return canVerifyEarnSwapOutput({
    payNetworkId: payToken.networkId,
    token: output,
  });
}

/**
 * Whether anything but the deposit's own token pays: a token the provider
 * takes in itself, a token on another network (the form bridges it over
 * first), or a swap on the deposit's network whose output the form can
 * check. Without any, Pay with has nothing to pick
 */
export function canPayEarnDepositWithOtherTokens(
  funding: IEarnDepositFunding,
  acrossNetworks = false,
) {
  const { depositNetworkId, depositToken, zapInputs } = funding;
  if (zapInputs?.length) return true;
  // Across networks every token pays: another network's is bridged over
  // first, and where the protocol runs the deposit itself (Unitas) a token
  // on its own network is swapped first too, each then deposited on the
  // next press (12-10)
  if (acrossNetworks) return true;
  const swapOutput = funding.swapOutputToken ?? depositToken;
  if (swapOutput?.decimals === undefined) return false;
  const output = {
    networkId: depositNetworkId,
    contractAddress: swapOutput.address ?? '',
    isNative: swapOutput.isNative,
    decimals: swapOutput.decimals,
    balanceMultiplier: swapOutput.balanceMultiplier,
  };
  if (funding.supportsStandaloneSwap) {
    return canVerifyEarnStandaloneSwapOutput({
      payNetworkId: depositNetworkId,
      token: output,
    });
  }
  // On one network without standalone ways, the swap and the deposit are one
  // combined order, which a protocol that runs the deposit itself can't follow
  if (funding.supportsSwapFunding === false) return false;
  return canVerifyEarnSwapOutput({
    payNetworkId: depositNetworkId,
    token: output,
  });
}

/**
 * Where Pay with starts when it lists every network (11-05): the token it
 * starts on (`symbol`: the deposit's, or a kind's while comparing it) where
 * the wallet holds most of it, else the largest holding of anything (the
 * 10-21 rule). A bridge before the deposit isn't offered (#312), so given
 * `funding`, a holding on the deposit's own network that pays for it comes
 * first (EARN-01): the token itself there, then, with none of it anywhere,
 * any other there
 */
export function pickDefaultPayTokenAcrossNetworks(
  tokens: IEarnRouterPayToken[],
  symbol: string,
  funding?: IEarnDepositFunding,
): IEarnRouterPayToken | undefined {
  const symbolKey = symbol.toLowerCase();
  const byValue = (a: IEarnRouterPayToken, b: IEarnRouterPayToken) =>
    new BigNumber(b.fiatValueUsd).comparedTo(a.fiatValueUsd) ?? 0;
  const paysHere = (items: IEarnRouterPayToken[]) => {
    if (!funding) return undefined;
    const local = items.filter(
      (item) => item.networkId === funding.depositNetworkId,
    );
    return (
      local.find((item) => item.isDepositToken) ??
      local.find((item) => canFundEarnDepositOnNetwork(item, funding))
    );
  };
  const same = tokens
    .filter((item) => item.token.symbol.toLowerCase() === symbolKey)
    .toSorted(byValue);
  if (same.length) {
    return paysHere(same) ?? same[0];
  }
  const all = tokens.toSorted(byValue);
  return paysHere(all) ?? all[0];
}

export type IEarnDefaultPaySymbolResolver = ((params: {
  depositSymbol: string;
  depositNetworkId: string;
  preferSymbol?: string;
  depositToken?: IEarnDepositFunding['depositToken'];
  swapOutputToken?: IEarnDepositFunding['swapOutputToken'];
  zapInputs?: IEarnDepositFunding['zapInputs'];
  supportsSwapFunding?: boolean;
  supportsStandaloneSwap?: boolean;
  acrossNetworks?: boolean;
}) => string | undefined) & {
  isAuthoritative?: boolean;
  walletFingerprint?: string;
  filterMask?: number;
};

export function buildEarnWalletHoldingsFingerprint(
  groups: IEarnDesktopWalletNetworkGroup[],
): string {
  return groups
    .map((group) => {
      const entries = (group.tokens ?? [])
        .map((token) => {
          const fiat = group.map?.[token.$key];
          if (
            !fiat ||
            token.defiMarked ||
            fiat.sharedBalanceExcludedFromTotal
          ) {
            return '';
          }
          return `${token.$key}:${fiat.balanceParsed ?? ''}:${fiat.fiatValue ?? ''}:${fiat.currency ?? ''}`;
        })
        .filter(Boolean)
        .toSorted()
        .join(',');
      return `${group.networkId ?? ''}|${group.accountId ?? ''}|${entries}`;
    })
    .toSorted()
    .join(';');
}

export function createEarnDefaultPaySymbolResolver({
  groups,
  payableSymbols,
  swapNetworks,
  getSwapNetworks,
  isWalletLoaded = true,
}: {
  groups: IEarnDesktopWalletNetworkGroup[];
  payableSymbols?: Set<string>;
  swapNetworks?: IEarnSwapNetworkSupport[];
  getSwapNetworks?: () => IEarnSwapNetworkSupport[] | undefined;
  isWalletLoaded?: boolean;
}): IEarnDefaultPaySymbolResolver {
  const payable = payableSymbols?.size ? payableSymbols : undefined;
  const walletFingerprint = buildEarnWalletHoldingsFingerprint(groups);
  const resolver: IEarnDefaultPaySymbolResolver = ({
    depositSymbol,
    depositNetworkId,
    preferSymbol,
    depositToken,
    swapOutputToken,
    zapInputs,
    supportsSwapFunding = true,
    supportsStandaloneSwap = true,
    acrossNetworks = true,
  }) => {
    const resolvedDepositToken = depositToken
      ? {
          ...depositToken,
          decimals: depositToken.decimals ?? 18,
        }
      : undefined;
    const resolvedSwapOutputToken = swapOutputToken
      ? {
          ...swapOutputToken,
          decimals: swapOutputToken.decimals ?? 18,
        }
      : undefined;
    const funding: IEarnDepositFunding = {
      depositNetworkId,
      depositToken: resolvedDepositToken,
      swapOutputToken: resolvedSwapOutputToken,
      zapInputs,
      supportsSwapFunding,
      supportsStandaloneSwap,
    };
    const preferKey = preferSymbol?.toLowerCase();
    if (acrossNetworks) {
      const tokens = filterPayTokensBySwapNetworks({
        tokens: listPayTokensAcrossNetworks({
          groups,
          depositSymbol,
          depositNetworkId,
          payableSymbols: payable,
          depositToken: resolvedDepositToken,
        }),
        depositNetworkId,
        swapNetworks: swapNetworks ?? getSwapNetworks?.(),
      });
      if (preferKey) {
        const preferred = tokens.find(
          (item) => item.token.symbol.toLowerCase() === preferKey,
        );
        if (preferred) {
          return (
            pickDefaultPayTokenAcrossNetworks(
              tokens.filter(
                (item) => item.token.symbol.toLowerCase() === preferKey,
              ),
              preferKey,
              funding,
            ) ?? preferred
          ).token.symbol;
        }
      }
      return pickDefaultPayTokenAcrossNetworks(tokens, depositSymbol, funding)
        ?.token.symbol;
    }
    const group = groups.find((item) => item.networkId === depositNetworkId);
    const tokens = listPayTokens({
      group,
      depositSymbol,
      depositNetworkId,
      payableSymbols: payable,
      depositToken: resolvedDepositToken,
    });
    if (preferKey) {
      const preferred = tokens.find(
        (item) => item.token.symbol.toLowerCase() === preferKey,
      );
      if (preferred) {
        return preferred.token.symbol;
      }
    }
    return pickDefaultPayToken(tokens, funding)?.token.symbol;
  };
  resolver.isAuthoritative = isWalletLoaded;
  resolver.walletFingerprint = walletFingerprint;
  resolver.filterMask =
    (payable ? 1 : 0) | ((swapNetworks ?? getSwapNetworks?.())?.length ? 2 : 0);
  return resolver;
}

/**
 * The networks Earn offers on, sorted so a key built from them holds still:
 * where views spanning every network fetch the wallet's balances fresh, as
 * the home does
 */
export function listEarnNetworkIds({
  assets,
  marketNetworkIds = [],
  alsoNetworkIds = [],
}: {
  assets: { protocols: { networkId: string }[] }[];
  marketNetworkIds?: string[];
  alsoNetworkIds?: string[];
}) {
  return Array.from(
    new Set(
      [
        ...assets.flatMap((asset) =>
          asset.protocols.map((item) => item.networkId),
        ),
        ...marketNetworkIds,
        ...alsoNetworkIds,
      ].filter(Boolean),
    ),
  ).toSorted();
}

/**
 * A Pay with token as Swap's picker lists one: the wallet's balance, with
 * its value in USD as Pay with keeps it (the picker shows it converted)
 */
export function toPayTokenSwapToken(item: IEarnRouterPayToken): ISwapToken {
  return {
    networkId: item.networkId,
    contractAddress: item.token.isNative ? '' : item.token.address,
    isNative: Boolean(item.token.isNative),
    symbol: item.token.symbol,
    name: item.token.name,
    decimals: item.token.decimals,
    logoURI: item.token.logoURI,
    balanceMultiplier: item.token.balanceMultiplier,
    balanceParsed: item.amount,
    fiatValue: item.fiatValueUsd,
    price: item.priceUsd,
    currency: USD_CURRENCY_ID,
  };
}

// Keys of tokens picked in Pay with's picker that the wallet's list lacks:
// `${PICKED_PAY_TOKEN_KEY}|networkId|address` with an optional `|accountId`
const PICKED_PAY_TOKEN_KEY = 'earn-pay-picked';

const isPickedPayTokenKey = (key: string) =>
  key.startsWith(`${PICKED_PAY_TOKEN_KEY}|`);

export function parsePickedPayTokenKey(key: string) {
  if (!isPickedPayTokenKey(key)) {
    return undefined;
  }
  const [, networkId, address, accountId] = key.split('|');
  return { address, networkId, accountId };
}

export function normalizeEarnPayTokenAddress({
  networkId,
  address,
  isNative,
}: {
  networkId: string;
  address?: string;
  isNative?: boolean;
}) {
  return isNative
    ? ''
    : (normalizeTokenContractAddress({ networkId, contractAddress: address }) ??
        '');
}

export function getEarnPaymentAssetId(token?: {
  networkId?: string;
  address?: string;
  isNative?: boolean;
}) {
  if (!token?.networkId || (!token.isNative && !token.address))
    return undefined;
  const address = normalizeEarnPayTokenAddress({
    ...token,
    networkId: token.networkId,
  });
  if (!token.isNative && !address) return undefined;
  return `${token.networkId}|${address}`;
}

export function isPayWithTokenSelected({
  token,
  selectedToken,
  acrossNetworks,
}: {
  token: IEarnPayWithToken;
  selectedToken?: {
    address: string;
    isNative: boolean;
    networkId?: string;
    payWithAccountId?: string;
  };
  acrossNetworks?: boolean;
}) {
  if (
    !selectedToken ||
    (acrossNetworks &&
      selectedToken.networkId &&
      token.networkId !== selectedToken.networkId) ||
    (selectedToken.payWithAccountId &&
      token.payWithAccountId !== selectedToken.payWithAccountId) ||
    Boolean(token.isNative) !== selectedToken.isNative
  ) {
    return false;
  }
  return (
    normalizeEarnPayTokenAddress({
      networkId: token.networkId,
      address: token.contractAddress,
      isNative: token.isNative,
    }) ===
    normalizeEarnPayTokenAddress({
      networkId: token.networkId,
      address: selectedToken.address,
      isNative: selectedToken.isNative,
    })
  );
}

export function getPayTokenAddressesForNetwork(
  tokens: IEarnPayWithToken[],
  networkId: string,
) {
  return tokens
    .filter((token) => token.networkId === networkId && !token.isNative)
    .map((token) =>
      normalizeEarnPayTokenAddress({
        networkId,
        address: token.contractAddress,
      }),
    )
    .filter(Boolean);
}

export const getPayTokenAddress = (item: IEarnRouterPayToken) =>
  normalizeEarnPayTokenAddress({
    networkId: item.networkId,
    address: item.token.address,
    isNative: item.token.isNative,
  });

// The same token: one address, on the same network where both say which
// (one contract can sit at the same address on several networks)
const isSamePayTokenPlace = (
  item: IEarnRouterPayToken,
  other: { address: string; networkId?: string; accountId?: string },
) =>
  getPayTokenAddress(item) === other.address &&
  (!item.networkId || !other.networkId || item.networkId === other.networkId) &&
  (!other.accountId || item.accountId === other.accountId);

// A token picked in Pay with's picker (Swap's, so any token on the network).
// The wallet's own entry when Pay with's list has it, its balance being the
// one to trust; else the picker's token, with the balance the picker showed
// and none for a token the wallet doesn't hold
export function toPickedPayToken({
  token,
  tokens,
  depositToken,
  depositNetworkId,
  accountId,
}: {
  token: IEarnPayWithToken;
  tokens: IEarnRouterPayToken[];
  // The offer's own token: a pick is the deposit token by its address
  depositToken?: { address?: string; isNative?: boolean };
  depositSymbol: string;
  // The offer's network: a pick on another is bridged
  depositNetworkId?: string;
  // The wallet's account on the pick's network, where known
  accountId?: string;
}): IEarnRouterPayToken {
  const address = normalizeEarnPayTokenAddress({
    networkId: token.networkId,
    address: token.contractAddress,
    isNative: token.isNative,
  });
  const { networkId, payWithAccountId } = token;
  const payerId = payWithAccountId ?? accountId;
  const listed = tokens.find((item) =>
    isSamePayTokenPlace(item, {
      address,
      networkId,
      accountId: payerId,
    }),
  );
  const isDepositToken = matchesEarnDepositToken(
    { address: token.contractAddress, isNative: token.isNative },
    networkId,
    depositToken,
    depositNetworkId ?? networkId,
  );
  if (listed) {
    return listed.isDepositToken === isDepositToken
      ? listed
      : { ...listed, isDepositToken };
  }
  const key = `${PICKED_PAY_TOKEN_KEY}|${networkId}|${address}${payerId ? `|${payerId}` : ''}`;
  const isUsd = (token.currency ?? USD_CURRENCY_ID) === USD_CURRENCY_ID;
  const amount = new BigNumber(token.balanceParsed ?? 0);
  const value = new BigNumber(token.fiatValue ?? 0);
  const price = new BigNumber(token.price ?? 0);
  return {
    key,
    token: {
      $key: key,
      address: token.contractAddress,
      decimals: token.decimals,
      isNative: token.isNative,
      logoURI: token.logoURI,
      name: token.name ?? token.symbol,
      symbol: token.symbol,
      networkId: token.networkId,
      balanceMultiplier: token.balanceMultiplier,
    },
    networkId: token.networkId,
    accountId: payerId,
    amount: amount.isFinite() && amount.gt(0) ? amount.toFixed() : '0',
    fiatValueUsd: isUsd && value.isFinite() ? value.toFixed() : '0',
    priceUsd: isUsd && price.isFinite() ? price.toFixed() : '0',
    isDepositToken,
  };
}

// A pick's balance, value and price from Swap's details of the token, read
// in USD as Pay with keeps them. A cached balance is usable only at its old scale.
export function withPickedTokenDetails(
  item: IEarnRouterPayToken,
  detail: ISwapToken,
): IEarnRouterPayToken {
  const isUsd = (detail.currency ?? USD_CURRENCY_ID) === USD_CURRENCY_ID;
  // Wallet supplies raw units. A cached pick is already in display units.
  const balanceMultiplier = tokenRebaseUtils.pickBalanceMultiplier({
    balanceMultiplier: detail.balanceMultiplier,
    info: item.token,
  });
  const amount = new BigNumber(
    tokenRebaseUtils.applyBalanceMultiplier({
      amount: detail.balanceParsed,
      balanceMultiplier,
    }) ?? Number.NaN,
  );
  const value = new BigNumber(detail.fiatValue ?? Number.NaN);
  const price = new BigNumber(detail.price ?? Number.NaN);
  let nextAmount = tokenRebaseUtils.equalBalanceMultipliers(
    item.token.balanceMultiplier,
    balanceMultiplier,
  )
    ? item.amount
    : '0';
  if (amount.isFinite()) {
    nextAmount = amount.gt(0) ? amount.toFixed() : '0';
  }
  return {
    ...item,
    token: { ...item.token, balanceMultiplier },
    amount: nextAmount,
    fiatValueUsd:
      isUsd && value.isFinite() ? value.toFixed() : item.fiatValueUsd,
    priceUsd:
      isUsd && price.isFinite() && price.gt(0)
        ? price.toFixed()
        : item.priceUsd,
  };
}

// Pay with's tokens and the picks its list lacks, after the wallet's own. A
// pick the wallet has come to hold gives way to the wallet's entry
export function mergePickedPayTokens(
  tokens: IEarnRouterPayToken[],
  picked: IEarnRouterPayToken[],
): IEarnRouterPayToken[] {
  if (!picked.length) {
    return tokens;
  }
  const extra = picked.filter((item) => {
    const address = getPayTokenAddress(item);
    const accountId = parsePickedPayTokenKey(item.key)?.accountId;
    return !tokens.some((listed) =>
      isSamePayTokenPlace(listed, {
        address,
        networkId: item.networkId,
        accountId,
      }),
    );
  });
  return extra.length ? [...tokens, ...extra] : tokens;
}

// The pay token a key names. A pick of a token the wallet has since come to
// hold (a swap landed, a transfer arrived) finds the wallet's entry by its
// address and account, if scoped to one
export function findPayToken(
  tokens: IEarnRouterPayToken[],
  key?: string,
): IEarnRouterPayToken | undefined {
  if (!key) {
    return undefined;
  }
  const byKey = tokens.find((item) => item.key === key);
  if (byKey) {
    return byKey;
  }
  const place = parsePickedPayTokenKey(key);
  if (!place) {
    return undefined;
  }
  return tokens.find(
    (item) =>
      !isPickedPayTokenKey(item.key) && isSamePayTokenPlace(item, place),
  );
}

const getSwapTokenAddress = (token: ISwapToken) =>
  normalizeEarnPayTokenAddress({
    networkId: token.networkId,
    address: token.contractAddress,
    isNative: token.isNative,
  });

const isHeldSwapToken = (token: ISwapToken) =>
  new BigNumber(token.balanceParsed ?? 0).gt(0);

const getSwapTokenValue = (token: ISwapToken) => {
  const value = new BigNumber(token.fiatValue ?? 0);
  return value.isFinite() ? value : new BigNumber(0);
};

// A search the way it reads: the typed letters in the symbol or the name, or
// the whole contract address
export function matchesPayTokenKeyword(token: ISwapToken, keyword: string) {
  const search = keyword.trim();
  const typed = search.toLowerCase();
  if (!typed) {
    return true;
  }
  return (
    token.symbol.toLowerCase().includes(typed) ||
    (token.name ?? '').toLowerCase().includes(typed) ||
    normalizeEarnPayTokenAddress({
      networkId: token.networkId,
      address: token.contractAddress,
    }) ===
      normalizeEarnPayTokenAddress({
        networkId: token.networkId,
        address: search,
      })
  );
}

// The picker's list with the tokens Pay with itself offers that it lacks:
// Swap files some under DeFi tokens (sUSDe, sUSD3), and Pay with's chip can
// be on one. Only the wallet's, each among the wallet's tokens by its value;
// the list's own order stays
export function listWithPayTokens({
  list,
  candidates,
  payTokenAddresses,
}: {
  list: ISwapToken[];
  // The wallet's tokens Swap keeps out of the list
  candidates: ISwapToken[];
  // Pay with's own tokens, by address as `getPayTokenAddress` gives it
  payTokenAddresses: string[];
}): ISwapToken[] {
  const offered = new Set(payTokenAddresses);
  const listed = new Set(list.map(getSwapTokenAddress));
  const extra = candidates
    .filter((token) => {
      const address = getSwapTokenAddress(token);
      return (
        offered.has(address) && !listed.has(address) && isHeldSwapToken(token)
      );
    })
    .toSorted(
      (a, b) => getSwapTokenValue(b).comparedTo(getSwapTokenValue(a)) ?? 0,
    );
  if (!extra.length) {
    return list;
  }
  const result = [...list];
  extra.forEach((token) => {
    const value = getSwapTokenValue(token);
    const index = result.findIndex(
      (item) => !isHeldSwapToken(item) || getSwapTokenValue(item).lt(value),
    );
    result.splice(index === -1 ? result.length : index, 0, token);
  });
  return result;
}

export type IEarnRouterPayMode =
  // The offer takes the token as it is: the real form
  | 'direct'
  // The provider takes it in one transaction of its own (Pendle, native
  // staking): the real form, started on that token
  | 'zap'
  // Swap first through the app's swap service, then the provider's own
  // deposit form
  | 'swapThenDeposit'
  // The token is on another network: bridged there first (a swap on the
  // way where it is another token), then the provider's own deposit form
  | 'bridgeThenDeposit';

// How the chosen token reaches the provider. `takesOtherTokens`: the
// provider lists the tokens it takes in (Pendle, native staking), which
// are `zapInputs`
export function resolvePayMode({
  payToken,
  takesOtherTokens,
  zapInputs,
  depositNetworkId,
}: {
  payToken?: IEarnRouterPayToken;
  takesOtherTokens: boolean;
  zapInputs?: { address?: string; isNative?: boolean }[];
  // The offer's network, where Pay with lists other networks too
  depositNetworkId?: string;
}): IEarnRouterPayMode {
  if (
    payToken &&
    depositNetworkId &&
    payToken.networkId &&
    payToken.networkId !== depositNetworkId
  ) {
    return 'bridgeThenDeposit';
  }
  if (!payToken || payToken.isDepositToken) {
    return 'direct';
  }
  if (takesOtherTokens) {
    const payAddress = normalizeEarnPayTokenAddress({
      networkId: payToken.networkId,
      address: payToken.token.address,
      isNative: payToken.token.isNative,
    });
    const isTaken = (zapInputs ?? []).some(
      (input) =>
        normalizeEarnPayTokenAddress({
          ...input,
          networkId: depositNetworkId ?? payToken.networkId,
        }) === payAddress,
    );
    if (isTaken) {
      return 'zap';
    }
  }
  return 'swapThenDeposit';
}

// ---------- Offers ----------

// The offer for one provider among a token's offers: a vault, or a lending
// market, narrows it when given
export function findOffer({
  offers,
  provider,
  vault,
  marketAddress,
}: {
  offers: IEarnDesktopHoldOffer[];
  provider: string;
  vault?: string;
  marketAddress?: string;
}) {
  const providerKey = provider.toLowerCase();
  const vaultKey = vault?.toLowerCase();
  const marketKey = marketAddress?.toLowerCase();
  return offers.find((offer) => {
    if (offer.kind === 'lending') {
      const { market } = offer.offer;
      return (
        market.provider.toLowerCase() === providerKey &&
        (!marketKey || market.marketAddress.toLowerCase() === marketKey)
      );
    }
    const { name, vault: offerVault } = offer.item.provider;
    if (name.toLowerCase() !== providerKey) {
      return false;
    }
    return !vaultKey || !offerVault || offerVault.toLowerCase() === vaultKey;
  });
}

// ---------- After a withdrawal ----------

// How much more, in percentage points, another offer has to pay to be worth
// moving to: a rate that only differs past the second decimal reads the same
export const BETTER_RATE_MIN_GAIN = 0.5;

// The offer a withdrawal left and, among the token's other offers on that
// network (best rate first), the best one paying at least
// BETTER_RATE_MIN_GAIN more. Pendle sells into a token picked in the form
// and staking (native, Lido, validators, Babylon) waits to release it, so neither
// leaves the token in the wallet to deposit again. A cooldown or a queue on
// one withdrawal (Ethena, queued orders) is the withdraw form's to report
export function pickBetterOffer({
  offers,
  provider,
  vault,
}: {
  offers: IEarnDesktopHoldOffer[];
  provider: string;
  vault?: string;
}): { from?: IEarnDesktopHoldOffer; better?: IEarnDesktopHoldOffer } {
  if (
    earnUtils.isPendleProvider({ providerName: provider }) ||
    earnUtils.isNativeProvider({ providerName: provider }) ||
    earnUtils.isLidoProvider({ providerName: provider }) ||
    earnUtils.isValidatorProvider({ providerName: provider }) ||
    earnUtils.isBabylonProvider({ providerName: provider })
  ) {
    return {};
  }
  const from = findOffer({ offers, provider, vault });
  if (!from) {
    return {};
  }
  return {
    from,
    // In decimals: 4.35 - 3.85 falls just short of 0.5 in floating point
    better: offers.find(
      (offer) =>
        offer.key !== from.key &&
        new BigNumber(offer.apr).minus(from.apr).gte(BETTER_RATE_MIN_GAIN),
    ),
  };
}

// ---------- Swap, then deposit ----------

export type IEarnRouterSwapState =
  | { status: 'idle' }
  // Checks, a fresh quote and the transaction, before the wallet's confirm
  | { status: 'preparing' }
  // The wallet's confirm is up
  | { status: 'confirming' }
  // Sent: on its way on chain, then into the wallet
  | { status: 'swapping' }
  // In the wallet: the provider's deposit form takes over with this amount
  | { status: 'swapped'; amount: string; balance?: string };

export type IEarnRouterSwapAction =
  | { type: 'prepare' }
  | { type: 'confirm' }
  | { type: 'sent' }
  | { type: 'landed'; amount: string; balance?: string }
  // Rejected in the wallet, failed or given up: back to the start, the
  // amount kept
  | { type: 'stop' };

export const EARN_ROUTER_SWAP_IDLE: IEarnRouterSwapState = { status: 'idle' };

// One press runs the swap to the end: checks, the wallet's confirm, the
// chain. Once it lands the deposit form takes over, so nothing stops it
export function earnRouterSwapReducer(
  state: IEarnRouterSwapState,
  action: IEarnRouterSwapAction,
): IEarnRouterSwapState {
  switch (action.type) {
    case 'prepare':
      return state.status === 'idle' ? { status: 'preparing' } : state;
    case 'confirm':
      return state.status === 'preparing' ? { status: 'confirming' } : state;
    case 'sent':
      return state.status === 'confirming' ? { status: 'swapping' } : state;
    case 'landed':
      return state.status === 'swapping'
        ? { status: 'swapped', amount: action.amount, balance: action.balance }
        : state;
    case 'stop':
      return state.status === 'swapped' ? state : EARN_ROUTER_SWAP_IDLE;
    default:
      return state;
  }
}

export function buildEarnSwapToken({
  networkId,
  token,
  priceUsd,
}: {
  networkId: string;
  token: {
    address: string;
    decimals: number;
    symbol: string;
    name?: string;
    logoURI?: string;
    isNative?: boolean;
    balanceMultiplier?: string;
  };
  priceUsd?: string;
}): ISwapToken {
  return {
    networkId,
    contractAddress: token.isNative ? '' : token.address,
    isNative: Boolean(token.isNative),
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name ?? token.symbol,
    logoURI: token.logoURI,
    ...(token.balanceMultiplier !== undefined
      ? { balanceMultiplier: token.balanceMultiplier }
      : {}),
    price: priceUsd,
    ...(priceUsd !== undefined ? { currency: 'usd' } : {}),
  };
}

// Cards and executable loan quotes must check the same destination holding.
// A missing holding is normal when buying collateral for the first time.
export function buildLoanSwapOutput({
  networkId,
  collateral,
  heldTokens,
  accountId,
}: {
  networkId: string;
  collateral: Pick<
    IAccountToken,
    'address' | 'decimals' | 'symbol' | 'name' | 'logoURI'
  >;
  heldTokens: IEarnRouterPayToken[];
  accountId?: string;
}) {
  const target = { address: collateral.address, isNative: !collateral.address };
  const matches = (item: IEarnRouterPayToken) =>
    matchesEarnDepositToken(item.token, item.networkId, target, networkId);
  const holding =
    heldTokens.find((item) => item.accountId === accountId && matches(item)) ??
    heldTokens.find((item) => !item.accountId && matches(item));
  return buildEarnSwapToken({
    networkId,
    token: {
      ...collateral,
      isNative: target.isNative,
      balanceMultiplier: holding?.token.balanceMultiplier,
    },
  });
}

function isSameSwapToken(quoteToken: ISwapTokenBase, token: ISwapTokenBase) {
  if (quoteToken.networkId !== token.networkId) {
    return false;
  }
  // The swap API writes the native coin as an empty address or 0xeeee...
  if (quoteToken.isNative && token.isNative) {
    return true;
  }
  return equalTokenNoCaseSensitive({ token1: quoteToken, token2: token });
}

// null means the transaction spends the token itself. Undefined means the
// approval described by this quote cannot be prepared by the Earn swap path.
export function getEarnSwapSpender(
  fromToken: ISwapTokenBase,
  quote: Pick<IFetchQuoteResult, 'allowanceResult' | 'approvedInfo'>,
): string | null | undefined {
  if (fromToken.isNative) return null;
  const spender =
    quote.allowanceResult?.allowanceTarget ??
    quote.approvedInfo?.allowanceTarget;
  if (networkUtils.isSolanaNetworkByNetworkId(fromToken.networkId)) {
    return spender ||
      quote.allowanceResult ||
      quote.approvedInfo?.isApproved === false
      ? undefined
      : null;
  }
  if (spender) return spender;
  // The service names no spender for a token already approved, as Dust
  // Sweep reads it; the confirm page's estimate still checks the send
  if (quote.approvedInfo?.isApproved === true && !quote.allowanceResult) {
    return null;
  }
  return undefined;
}

type IEarnQuoteRequest = {
  quote: IFetchQuoteResult;
  fromToken: ISwapTokenBase;
  toToken: ISwapTokenBase;
  amount: string;
};

export type IEarnSwapLimitIssue = {
  kind: 'limit';
  side: 'min' | 'max';
  raw: string;
  value: string;
  source: 'structured' | 'providerText';
};

export type IEarnSwapQuoteIssue =
  | IEarnSwapLimitIssue
  | { kind: 'signedOrderUnsupported' }
  | { kind: 'wrapUnsupported' };

function matchesEarnQuoteToken(
  actual: ISwapTokenBase | undefined,
  expected: ISwapTokenBase,
) {
  if (
    !actual ||
    typeof actual.networkId !== 'string' ||
    typeof actual.contractAddress !== 'string'
  ) {
    return false;
  }
  if (
    actual.decimals !== undefined &&
    expected.decimals !== undefined &&
    actual.decimals !== expected.decimals
  ) {
    return false;
  }
  if (
    expected.balanceMultiplier !== undefined &&
    !tokenRebaseUtils.isValidBalanceMultiplier(expected.balanceMultiplier)
  ) {
    return false;
  }
  if (
    !isSwapQuoteMultiplierCompatible(
      actual.balanceMultiplier,
      expected.balanceMultiplier,
    )
  ) {
    return false;
  }
  return isSameSwapToken(actual, expected);
}

export function matchesEarnQuotePair({
  quote,
  fromToken,
  toToken,
}: IEarnQuoteRequest) {
  return (
    matchesEarnQuoteToken(quote.fromTokenInfo, fromToken) &&
    matchesEarnQuoteToken(quote.toTokenInfo, toToken)
  );
}

export function matchesEarnQuoteRequest({
  quote,
  fromToken,
  toToken,
  amount,
}: IEarnQuoteRequest) {
  if (!quote.fromTokenInfo || !quote.toTokenInfo) return false;
  if (
    (quote.fromTokenInfo.decimals !== undefined &&
      fromToken.decimals !== undefined &&
      quote.fromTokenInfo.decimals !== fromToken.decimals) ||
    (quote.toTokenInfo.decimals !== undefined &&
      toToken.decimals !== undefined &&
      quote.toTokenInfo.decimals !== toToken.decimals)
  ) {
    return false;
  }
  return (
    isSameSwapToken(quote.fromTokenInfo, fromToken) &&
    isSameSwapToken(quote.toTokenInfo, toToken) &&
    typeof quote.fromAmount === 'string' &&
    new BigNumber(quote.fromAmount).eq(amount)
  );
}

export function matchesEarnQuoteDiagnostic(request: IEarnQuoteRequest) {
  const { quote, amount } = request;
  if (!matchesEarnQuotePair(request)) return false;
  return (
    quote.fromAmount === undefined ||
    (typeof quote.fromAmount === 'string' &&
      new BigNumber(quote.fromAmount).eq(amount))
  );
}

function parsePositiveLimit(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^\d+(?:\.\d+)?$/.test(value)
  ) {
    return undefined;
  }
  const number = new BigNumber(value);
  return number.isFinite() && number.gt(0) ? number : undefined;
}

export function readEarnSwapQuoteLimit({
  limit,
  amount,
  decimals,
  source = 'structured',
  allowEqualMin = false,
}: {
  limit: unknown;
  amount: string;
  decimals: number;
  source?: IEarnSwapLimitIssue['source'];
  allowEqualMin?: boolean;
}): IEarnSwapLimitIssue | 'invalid' | undefined {
  if (limit === undefined) return undefined;
  if (
    typeof limit !== 'object' ||
    limit === null ||
    Array.isArray(limit) ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 255
  ) {
    return 'invalid';
  }
  const rawMin = 'min' in limit ? limit.min : undefined;
  const rawMax = 'max' in limit ? limit.max : undefined;
  const min = parsePositiveLimit(rawMin);
  const max = parsePositiveLimit(rawMax);
  if ((rawMin !== undefined && !min) || (rawMax !== undefined && !max)) {
    return 'invalid';
  }
  const input = new BigNumber(amount);
  if (!input.isFinite() || !input.gt(0)) return 'invalid';

  const lower = min?.decimalPlaces(decimals, BigNumber.ROUND_CEIL);
  const upper = max?.decimalPlaces(decimals, BigNumber.ROUND_FLOOR);
  if (upper?.isZero() || (lower && upper && lower.gt(upper))) {
    return 'invalid';
  }
  if (min && lower && input.lt(min)) {
    return {
      kind: 'limit',
      side: 'min',
      raw: min.toFixed(),
      value: lower.toFixed(),
      source,
    };
  }
  if (allowEqualMin && min && lower && input.lte(lower)) {
    const rawMinText =
      typeof rawMin === 'string' ? rawMin.trim() : min.toFixed();
    const declaredMinDecimals = rawMinText.includes('.')
      ? (rawMinText.split('.')[1]?.length ?? 0)
      : 0;
    const inputDecimals = input.decimalPlaces() ?? 0;
    const baseStepDecimals =
      declaredMinDecimals === 0 && inputDecimals === 0
        ? Math.min(decimals, 2)
        : Math.max(
            declaredMinDecimals,
            lower.decimalPlaces() ?? 0,
            inputDecimals,
          );
    const stepDecimals = Math.min(decimals, baseStepDecimals);
    const base = BigNumber.max(input, lower);
    let bumped = base
      .plus(new BigNumber(1).shiftedBy(-stepDecimals))
      .decimalPlaces(decimals, BigNumber.ROUND_CEIL);
    if (upper && bumped.gt(upper) && stepDecimals < decimals) {
      bumped = base
        .plus(new BigNumber(1).shiftedBy(-decimals))
        .decimalPlaces(decimals, BigNumber.ROUND_CEIL);
    }
    if (upper && bumped.gt(upper)) {
      return 'invalid';
    }
    return {
      kind: 'limit',
      side: 'min',
      raw: bumped.toFixed(),
      value: bumped.toFixed(),
      source,
    };
  }
  if (max && upper && input.gt(max)) {
    return {
      kind: 'limit',
      side: 'max',
      raw: max.toFixed(),
      value: upper.toFixed(),
      source,
    };
  }
  return undefined;
}

export function getEarnUnsupportedOrderKind(
  quote: IFetchQuoteResult,
): 'signedOrderUnsupported' | 'wrapUnsupported' | undefined {
  if (quote.swapShouldSignedData) {
    return 'signedOrderUnsupported';
  }
  if (quote.isWrapped || quote.shouldWrappedToken) {
    return 'wrapUnsupported';
  }
  return undefined;
}

// A quote this path can carry out: one on-chain swap of exactly this pair
// and amount, settled by its own transaction. Signed orders settle later,
// wraps aren't swaps
export function isUsableEarnSwapQuote(request: IEarnQuoteRequest) {
  const { quote, fromToken, amount } = request;
  // EVM providers may supply the allowance target only when building the swap.
  if (
    networkUtils.isSolanaNetworkByNetworkId(fromToken.networkId) &&
    getEarnSwapSpender(fromToken, quote) === undefined
  )
    return false;
  const toAmount = new BigNumber(quote.toAmount ?? '');
  if (
    quote.errorMessage ||
    !toAmount.isFinite() ||
    toAmount.lte(0) ||
    getEarnUnsupportedOrderKind(quote) ||
    !matchesEarnQuoteRequest(request)
  ) {
    return false;
  }
  if (quote.limit !== undefined) {
    return (
      typeof fromToken.decimals === 'number' &&
      readEarnSwapQuoteLimit({
        limit: quote.limit,
        amount,
        decimals: fromToken.decimals,
      }) === undefined
    );
  }
  return true;
}

/**
 * Pay with on another network than the offer's runs no combined order
 * (#312): the bridge goes first, from the ways row, for what the offer's
 * network lacks. The typed amount in the offer token's units: the same coin
 * one for one, another coin at the two USD prices; undefined without an
 * amount or while a price is unknown
 */
export function getEarnBridgeStepAmount({
  amount,
  paySymbol,
  payPriceUsd,
  depositSymbol,
  depositPriceUsd,
}: {
  amount: string;
  paySymbol: string;
  payPriceUsd: string | undefined;
  depositSymbol: string;
  depositPriceUsd: string | undefined;
}): string | undefined {
  const typed = new BigNumber(amount);
  if (!typed.isFinite() || !typed.gt(0)) return undefined;
  if (paySymbol.toLowerCase() === depositSymbol.toLowerCase()) {
    return typed.toFixed();
  }
  const payPrice = new BigNumber(payPriceUsd ?? '');
  const depositPrice = new BigNumber(depositPriceUsd ?? '');
  if (!payPrice.gt(0) || !depositPrice.gt(0)) return undefined;
  return typed.times(payPrice).div(depositPrice).toFixed();
}

/** The tokens are on two networks: the swap is a bridge (11-05) */
export const isEarnBridge = ({
  fromToken,
  toToken,
}: {
  fromToken: { networkId: string };
  toToken: { networkId: string };
}) => fromToken.networkId !== toToken.networkId;

// Bridge amounts are passed to Swap in raw token units and measured from
// wallet balance growth. Display-scaled balances cannot be used for either.
export function canVerifyEarnBridgeAmounts(
  fromToken: Pick<ISwapTokenBase, 'balanceMultiplier'>,
  toToken: Pick<ISwapTokenBase, 'balanceMultiplier'>,
) {
  return (
    tokenRebaseUtils.equalBalanceMultipliers(
      fromToken.balanceMultiplier,
      '1',
    ) &&
    tokenRebaseUtils.equalBalanceMultipliers(toToken.balanceMultiplier, '1')
  );
}

const EVM_TOKEN_ADDRESS = /^0x[0-9a-f]{40}$/i;

/**
 * Whether the swap's own receipt can prove what a same-network swap
 * delivered: an ERC-20 with plain balances on an EVM network. A combined
 * swap into anything else stops after the swap with an unknown amount, so it
 * is not offered
 */
export function canVerifyEarnSwapOutput({
  payNetworkId,
  token,
}: {
  payNetworkId: string;
  token: Pick<
    ISwapTokenBase,
    | 'networkId'
    | 'contractAddress'
    | 'isNative'
    | 'decimals'
    | 'balanceMultiplier'
  >;
}) {
  return (
    token.networkId === payNetworkId &&
    networkUtils.isEvmNetwork({ networkId: token.networkId }) &&
    !token.isNative &&
    EVM_TOKEN_ADDRESS.test(token.contractAddress) &&
    Number.isInteger(token.decimals) &&
    token.decimals >= 0 &&
    token.decimals <= 255 &&
    tokenRebaseUtils.equalBalanceMultipliers(token.balanceMultiplier, '1')
  );
}

/**
 * Whether a two-step standalone same-network swap (12-10) can measure what
 * landed from the wallet's balance growth: a non-native contract token with
 * plain balances on the paying network. Native gas coins (whose own balance
 * also pays network fees) and rebasing tokens remain excluded.
 */
export function canVerifyEarnStandaloneSwapOutput({
  payNetworkId,
  token,
}: {
  payNetworkId: string;
  token: Pick<
    ISwapTokenBase,
    | 'networkId'
    | 'contractAddress'
    | 'isNative'
    | 'decimals'
    | 'balanceMultiplier'
  >;
}) {
  const contractAddress = token.contractAddress.trim();
  const hasValidContract = networkUtils.isEvmNetwork({
    networkId: payNetworkId,
  })
    ? EVM_TOKEN_ADDRESS.test(contractAddress)
    : Boolean(contractAddress);
  return (
    token.networkId === payNetworkId &&
    !token.isNative &&
    hasValidContract &&
    Number.isInteger(token.decimals) &&
    token.decimals >= 0 &&
    token.decimals <= 255 &&
    tokenRebaseUtils.equalBalanceMultipliers(token.balanceMultiplier, '1')
  );
}

/**
 * About how long the swap takes to land, in minutes, as the provider
 * quoted it (a bridge's arrival); undefined when it gave no time
 */
export function getEarnSwapMinutes(quote?: IFetchQuoteResult) {
  if (!quote) {
    return undefined;
  }
  const minutes = new BigNumber(quote.estTime ?? Number.NaN);
  if (minutes.isFinite() && minutes.gt(0)) {
    return minutes.toNumber();
  }
  const seconds = new BigNumber(quote.estimatedTime ?? Number.NaN);
  return seconds.isFinite() && seconds.gt(0)
    ? seconds.div(60).toNumber()
    : undefined;
}

/**
 * The quote's estimated network fee, when it has one: in the app's currency
 * already (the quote is asked for in it), as the Swap page prints it
 */
export function getEarnSwapFee(quote?: IFetchQuoteResult) {
  const fee = quote?.fee?.estimatedFeeFiatValue;
  return fee !== undefined && Number.isFinite(fee) && fee > 0 ? fee : undefined;
}

// The slippage a quote asks for: the provider's suggestion, as the Swap
// page's automatic setting takes it
export const getEarnSwapSlippage = (quote: IFetchQuoteResult) =>
  quote.autoSuggestedSlippage && quote.autoSuggestedSlippage > 0
    ? quote.autoSuggestedSlippage
    : swapSlippageAutoValue;

/**
 * What a swap's receipt lets the deposit continue with by itself (#328,
 * #336): the credit the receipt proves, never more than the swap's quote
 * the confirm page showed, rounded down. Undefined when either is missing
 * or not a positive amount: the user then finishes the swap by hand
 */
export function capEarnSwapCredit({
  credit,
  quoted,
  decimals,
}: {
  credit?: string;
  quoted?: string;
  decimals: number;
}) {
  const proven = new BigNumber(credit ?? '');
  const intended = new BigNumber(quoted ?? '');
  if (
    !proven.isFinite() ||
    proven.lte(0) ||
    !intended.isFinite() ||
    intended.lte(0) ||
    !Number.isInteger(decimals) ||
    decimals < 0
  ) {
    return undefined;
  }
  const capped = BigNumber.min(proven, intended).decimalPlaces(
    decimals,
    BigNumber.ROUND_DOWN,
  );
  return capped.gt(0) ? capped.toFixed() : undefined;
}

// A quote can carry more precision than the deposit accepts. The preview
// and the pre-funding check must agree on whether anything is spendable.
export function getEarnSwapDepositPreviewAmount(
  quotedAmount: string | undefined,
  decimals: number,
) {
  const received = new BigNumber(quotedAmount ?? '');
  if (!received.isFinite() || !Number.isInteger(decimals) || decimals < 0) {
    return '';
  }
  const spendable = received.decimalPlaces(decimals, BigNumber.ROUND_DOWN);
  return spendable.gt(0) ? spendable.toFixed() : '';
}

export type IEarnVaultQuoteLimits = {
  precision: number;
  minimumDeposit?: string;
  remainingCap?: string;
};

// Aligns with Swap's PreSwapInfoGroup (!isNil(minToAmount) && gt(0)):
// undefined, null, empty string, and zero string mean the provider omitted a
// minimum guarantee, whereas non-string non-nil values remain malformed.
export function isOmittedEarnQuoteMinToAmount(
  minToAmount: unknown,
): minToAmount is undefined | null | '' {
  if (minToAmount === undefined || minToAmount === null || minToAmount === '') {
    return true;
  }
  return typeof minToAmount === 'string' && new BigNumber(minToAmount).isZero();
}

export function resolveEarnQuoteExpectedAmount(
  minToAmount: unknown,
  toAmount?: string,
): string {
  if (isOmittedEarnQuoteMinToAmount(minToAmount)) {
    return typeof toAmount === 'string' && toAmount ? toAmount : '0';
  }
  return typeof minToAmount === 'string' ? minToAmount : 'invalid';
}

// Follow Swap's optional minToAmount contract: check an explicit guarantee
// against the floor when present, or fall back to the quoted estimate for
// estimate-only providers while checking the full estimate against capacity.
export function checkEarnVaultQuote(
  {
    minToAmount,
    toAmount,
  }: Pick<IFetchQuoteResult, 'minToAmount' | 'toAmount'>,
  { precision, minimumDeposit, remainingCap }: IEarnVaultQuoteLimits,
) {
  const hasExplicitMinimum = !isOmittedEarnQuoteMinToAmount(minToAmount);
  if (
    typeof toAmount !== 'string' ||
    (hasExplicitMinimum && typeof minToAmount !== 'string')
  ) {
    return { error: 'unavailable' as const };
  }
  const rawToAmount = new BigNumber(toAmount);
  const rawMinimum = hasExplicitMinimum
    ? new BigNumber(minToAmount)
    : rawToAmount;
  // Rounding to deposit precision can hide an inverted guarantee.
  if (
    !rawToAmount.isFinite() ||
    !rawToAmount.gt(0) ||
    !rawMinimum.isFinite() ||
    !rawMinimum.gt(0) ||
    rawMinimum.gt(rawToAmount)
  ) {
    return { error: 'unavailable' as const };
  }
  const amount = getEarnSwapDepositPreviewAmount(toAmount, precision);
  const minimum = hasExplicitMinimum
    ? getEarnSwapDepositPreviewAmount(minToAmount, precision)
    : amount;
  if (minimumDeposit && new BigNumber(minimum || '0').lt(minimumDeposit)) {
    return { error: 'belowMinimum' as const };
  }
  if (
    !minimum ||
    !amount ||
    new BigNumber(amount).lt(minimum) ||
    (remainingCap !== undefined &&
      (!new BigNumber(remainingCap).isFinite() ||
        new BigNumber(amount).gt(remainingCap)))
  ) {
    return { error: 'unavailable' as const };
  }
  return { amount };
}

/**
 * What goes into the deposit after the swap: what its receipt proves it
 * delivered (capped by its quote, capEarnSwapCredit), never more than the
 * balance holds, rounded down to what the provider takes
 */
export function getEarnSwapDepositAmount({
  receivedAmount,
  balanceAfter,
  decimals,
}: {
  receivedAmount?: string;
  balanceAfter?: string;
  decimals: number;
}) {
  const received = new BigNumber(receivedAmount ?? '');
  const available = new BigNumber(balanceAfter ?? '');
  if (
    !received.isFinite() ||
    received.lte(0) ||
    !available.isFinite() ||
    available.lte(0) ||
    !Number.isInteger(decimals) ||
    decimals < 0
  ) {
    return '';
  }
  return BigNumber.min(received, available)
    .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
    .toFixed();
}

export type IEarnSwapPayMaxNotice =
  | 'none'
  | 'reserveExceedsBalance'
  | 'reserveUnknown';

export function resolveEarnSwapPayMax({
  balance,
  isNative,
  reserveGas,
  decimals,
  reserveMultiplier = 2,
}: {
  balance: string;
  isNative?: boolean;
  reserveGas?: number | string;
  decimals: number;
  reserveMultiplier?: number;
}): {
  max: string;
  requiredGas: string;
  notice: IEarnSwapPayMaxNotice;
} {
  const amount = new BigNumber(balance);
  if (!amount.isFinite() || amount.lte(0)) {
    return { max: '0', requiredGas: '0', notice: 'none' };
  }
  if (!isNative) {
    return { max: amount.toFixed(), requiredGas: '0', notice: 'none' };
  }
  const reserve = new BigNumber(reserveGas ?? 0);
  if (!reserve.isFinite() || !reserve.gt(0)) {
    return {
      max: amount.decimalPlaces(decimals, BigNumber.ROUND_DOWN).toFixed(),
      requiredGas: '0',
      notice: 'reserveUnknown',
    };
  }
  const kept = reserve.times(reserveMultiplier);
  const rawMax = amount.minus(kept);
  const max = rawMax.gt(0)
    ? rawMax.decimalPlaces(decimals, BigNumber.ROUND_DOWN)
    : new BigNumber(0);
  if (!max.gt(0)) {
    return {
      max: '0',
      requiredGas: kept.toFixed(),
      notice: 'reserveExceedsBalance',
    };
  }
  return {
    max: max.toFixed(),
    requiredGas: kept.toFixed(),
    notice: 'none',
  };
}

/**
 * Max for a pay token: all of it, except the network's coin, which keeps
 * what the swap and the deposit after it cost in fees
 */
export function getEarnSwapPayMax(params: {
  balance: string;
  isNative?: boolean;
  reserveGas?: number | string;
  decimals: number;
  reserveMultiplier?: number;
}) {
  return resolveEarnSwapPayMax(params).max;
}

// ---------- Pendle on the swap path ----------

// Pendle's quote less what only its buy's own execution sets (the least
// received, the fee, the route): the buy is quoted again for what the swap
// actually brings, at the second step, and shows those there. The market's
// rate before and after the buy stays
export function keepPendleMarketRows(
  quote?: IStakeTransactionConfirmation,
): IStakeTransactionConfirmation | undefined {
  const details = quote?.transactionDetails;
  if (!quote || !details?.data) {
    return quote;
  }
  return {
    ...quote,
    transactionDetails: {
      ...details,
      data: {
        ...details.data,
        transactionDetails: details.data.transactionDetails?.filter(
          (item) =>
            !item.description?.text &&
            Boolean(item.current?.title?.text || item.latest?.title?.text),
        ),
        swapRoute: undefined,
      },
    },
  };
}

// A protocol offer's key (collectNetworkOffers) read back into the vault it
// names, against the network it is on: a vault address never holds a dash,
// so the last one ends the provider. A lending market's key (with its
// reserve after a colon) names no vault
export function parseEarnProtocolOfferKey(
  offerKey: string,
  networkId: string,
): { networkId: string; provider: string; vault?: string } | undefined {
  const prefix = `${networkId}-`;
  if (!networkId || !offerKey.startsWith(prefix) || offerKey.includes(':')) {
    return undefined;
  }
  const rest = offerKey.slice(prefix.length);
  const cut = rest.lastIndexOf('-');
  if (cut <= 0) {
    return undefined;
  }
  const vault = rest.slice(cut + 1);
  return {
    networkId,
    provider: rest.slice(0, cut),
    vault: vault || undefined,
  };
}
