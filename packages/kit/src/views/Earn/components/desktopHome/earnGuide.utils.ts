import BigNumber from 'bignumber.js';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { BaseUSDC } from '@onekeyhq/shared/src/consts/addresses';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import { buildEarnStakeOfferKey } from './earnDesktopHome.utils';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopOfferRow,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

// The guide for a wallet without positions: add ETH on Base when the fee
// needs it, deposit USDC, view the position. Base because its network fees
// are a few cents; the PO picked this Morpho USDC vault as the example
export const EARN_GUIDE_SYMBOL = 'USDC';
export const EARN_GUIDE_PROVIDER = 'morpho';
export const EARN_GUIDE_VAULT = '0x1401d1271c47648ac70cbcdfa3776d4a87ce006b';
export const getEarnGuideNetworkId = () => getNetworkIdsMap().base;

// ETH on Base that counts as enough for the deposit and a later withdrawal;
// the guide asks for more than this, for room
export const EARN_GUIDE_MIN_GAS = 0.0001;
export const EARN_GUIDE_SUGGESTED_GAS = '0.0005';

/** What the guide keeps for an account between visits */
export type IEarnGuideSaved = {
  /** The guide showed while the account had no position (GUIDE-06) */
  started?: boolean;
  /** The fee step is part of the account's guide: decided once, only ever added (G1.6) */
  feeStep?: boolean;
  completed?: boolean;
  /** The account left the guide in its compact form. */
  collapsed?: boolean;
};

/** A saved entry as read back: one written before 12-06 has other fields */
export type IEarnGuideSavedStored = IEarnGuideSaved & {
  vaultKey?: string;
  depositedAt?: number;
  submissionId?: string;
  amount?: string;
  flowVersion?: 2;
  skipped?: boolean;
};

export type IEarnGuideFlowStep = 'fee' | 'deposit' | 'view';

/** The steps the guide shows, and where the account is in them */
export type IEarnGuideFlow = {
  /** In order; the fee step only when the account needs it (G1.6) */
  steps: IEarnGuideFlowStep[];
  done: Record<IEarnGuideFlowStep, boolean>;
  /** The first step not done */
  current: IEarnGuideFlowStep;
};

/**
 * The guide's steps from the account alone (GUIDE-04): the deposit is done
 * once the account has a position, never on a send. That deposit paid its
 * fee, so the fee step stays done after it whatever ETH is left
 */
export function deriveGuideFlow({
  feeStep,
  hasGas,
  hasPositions,
  completed,
}: {
  feeStep: boolean;
  hasGas: boolean;
  hasPositions: boolean;
  completed?: boolean;
}): IEarnGuideFlow {
  const steps: IEarnGuideFlowStep[] = feeStep
    ? ['fee', 'deposit', 'view']
    : ['deposit', 'view'];
  const done = {
    fee: hasGas || hasPositions,
    deposit: hasPositions,
    view: Boolean(completed),
  };
  return { steps, done, current: steps.find((step) => !done[step]) ?? 'view' };
}

/**
 * Whether the guide has the fee step: as saved once decided, else by the
 * rule it will be decided with. A sponsorship not known counts as none
 */
export function hasGuideFeeStep({
  saved,
  hasGas,
  sponsored,
}: {
  saved: IEarnGuideSaved;
  hasGas: boolean;
  sponsored?: boolean;
}) {
  return saved.feeStep ?? (!sponsored && !hasGas);
}

/**
 * What the guide saves while it shows for a wallet with no position: that it
 * started (GUIDE-06), and whether the fee step is in. That is decided once
 * the sponsorship read is in, the fee being needed when the deposit is not
 * sponsored and ETH on Base is under the mark; later it can only be added,
 * so the count shown never drops (G1.6). Undefined when nothing changes
 */
export function getGuideProgressPatch({
  isShown,
  hasWallet,
  hasPositions,
  saved,
  hasGas,
  sponsored,
}: {
  isShown: boolean;
  hasWallet: boolean;
  hasPositions: boolean;
  saved: IEarnGuideSaved;
  hasGas: boolean;
  /** Undefined while the read is out */
  sponsored?: boolean;
}): IEarnGuideSaved | undefined {
  if (!isShown || !hasWallet || hasPositions) {
    return undefined;
  }
  const patch: IEarnGuideSaved = {};
  if (!saved.started) {
    patch.started = true;
  }
  if (sponsored !== undefined) {
    const needsFee = !sponsored && !hasGas;
    if (saved.feeStep === undefined || (needsFee && !saved.feeStep)) {
      patch.feeStep = needsFee;
    }
  }
  return Object.keys(patch).length ? patch : undefined;
}

/**
 * An account's saved guide as this version reads it. An entry written before
 * 12-06 has no `started`: each was made while the guide showed, an
 * unfinished one keeps the fee step it showed (G1.6), a skip becomes the
 * compact form (GUIDE-07), and the deposit fields go, as only a position
 * ticks the deposit now (GUIDE-04)
 */
export function normalizeGuideSaved(
  entry: IEarnGuideSavedStored,
): IEarnGuideSaved {
  if (entry.started) {
    return entry;
  }
  return {
    started: true,
    feeStep: true,
    ...(entry.completed ? { completed: true } : {}),
    ...(entry.collapsed || entry.skipped ? { collapsed: true } : {}),
  };
}

/**
 * Whether the guide shows (GUIDE-06): for an account with nothing deposited,
 * and for no wallet at all; a watched account can't sign, so it gets none.
 * After a first position, from the guide or any other window, it stays for
 * its last step until that ends it; once ended it never comes back
 */
export function shouldShowGuide({
  isLoading,
  hasWallet,
  isWatching,
  hasPositions,
  saved,
  isHidden = false,
}: {
  isLoading: boolean;
  hasWallet: boolean;
  isWatching: boolean;
  hasPositions: boolean;
  saved: IEarnGuideSaved;
  /** The pill's X hid it until the next launch (GUIDE-07) */
  isHidden?: boolean;
}) {
  if (isLoading || saved.completed || isHidden) {
    return false;
  }
  if (!hasWallet) {
    return true;
  }
  if (isWatching) {
    return false;
  }
  return !hasPositions || Boolean(saved.started);
}

/** The wallet's ETH on Base, from the home's balances a network at a time */
export function findGuideGas(
  groups: IEarnDesktopWalletNetworkGroup[],
  networkId: string,
): number {
  let total = new BigNumber(0);
  groups
    .filter((group) => group.networkId === networkId)
    .forEach(({ tokens, map }) => {
      tokens
        .filter((token) => token.isNative)
        .forEach((token) => {
          const fiat = map[token.$key];
          if (!fiat) {
            return;
          }
          const amount = new BigNumber(
            tokenRebaseUtils.applyBalanceMultiplier({
              amount: fiat.balanceParsed,
              balanceMultiplier:
                fiat.balanceMultiplier ?? token.balanceMultiplier,
            }),
          );
          if (amount.isFinite() && amount.gt(0)) {
            total = total.plus(amount);
          }
        });
    });
  return total.toNumber();
}

export const hasGuideGas = (amount: number | string | undefined) =>
  new BigNumber(amount ?? 0).gte(EARN_GUIDE_MIN_GAS);

/** The PO's example vault among the deposit modal's offers */
export function isGuideVaultOffer(offer: IEarnDesktopHoldOffer) {
  return (
    offer.kind === 'protocol' &&
    (!offer.catalogOffer ||
      (offer.item.network.networkId === getEarnGuideNetworkId() &&
        offer.item.symbol?.toUpperCase() === EARN_GUIDE_SYMBOL)) &&
    offer.item.provider.name.toLowerCase() === EARN_GUIDE_PROVIDER &&
    (offer.item.provider.vault ?? '').toLowerCase() === EARN_GUIDE_VAULT
  );
}

/** Where the saved state of an account lives; no wallet keeps its own */
export const getGuideScope = ({
  accountId,
  indexedAccountId,
}: {
  accountId?: string;
  indexedAccountId?: string;
}) => indexedAccountId || accountId || 'none';

/** External account IDs identify a connection, not its current address. */
export function getDesktopGuideScope({
  accountId,
  indexedAccountId,
  baseAccountId,
  baseAddress,
  accountLoading,
}: {
  accountId?: string;
  indexedAccountId?: string;
  baseAccountId?: string;
  baseAddress?: string;
  accountLoading?: boolean;
}): { scope: string; isPending: boolean } {
  if (
    indexedAccountId ||
    !accountId ||
    !accountUtils.isExternalAccount({ accountId })
  ) {
    return {
      scope: getGuideScope({ accountId, indexedAccountId }),
      isPending: false,
    };
  }
  if (
    accountLoading ||
    baseAccountId !== accountId ||
    !baseAddress ||
    !/^0x[0-9a-fA-F]{40}$/.test(baseAddress)
  ) {
    return {
      scope: JSON.stringify(['external-base-pending', accountId]),
      isPending: true,
    };
  }
  return {
    scope: JSON.stringify([
      'external-base-v1',
      accountId,
      baseAddress.toLowerCase(),
    ]),
    isPending: false,
  };
}

/**
 * The current step's place among the guide's steps, and how many are done:
 * the cards' dots and the pill's count
 */
export function getGuideProgress(flow: IEarnGuideFlow) {
  return {
    index: flow.steps.indexOf(flow.current) + 1,
    done: flow.steps.filter((step) => flow.done[step]).length,
    total: flow.steps.length,
  };
}

/**
 * The guide's offer as the Earn window keys it. The window also finds the
 * vault by isGuideVaultOffer, as the list may spell its address otherwise
 */
export const getEarnGuideOfferKey = () =>
  buildEarnStakeOfferKey({
    networkId: getEarnGuideNetworkId(),
    providerName: EARN_GUIDE_PROVIDER,
    vault: EARN_GUIDE_VAULT,
  });

/**
 * Where Done takes a deposit's done view: in the guide's window, back to the
 * window as wide as it was, where the guide waits for the position (D170);
 * elsewhere the modal closes
 */
export function getEarnDoneReturn({
  isGuideWindow,
  isDepositDone,
  wasWide,
}: {
  isGuideWindow: boolean;
  isDepositDone: boolean;
  wasWide: boolean;
}): 'close' | 'window' | 'wideWindow' {
  if (!isGuideWindow || !isDepositDone) return 'close';
  return wasWide ? 'wideWindow' : 'window';
}

/** USDC on Base, the coin the guide's ways bring in before the wallet holds any */
export function getEarnGuideToken(logoURI?: string): IToken {
  return {
    address: BaseUSDC,
    symbol: EARN_GUIDE_SYMBOL,
    name: EARN_GUIDE_SYMBOL,
    decimals: 6,
    isNative: false,
    networkId: getEarnGuideNetworkId(),
    logoURI,
  };
}

/**
 * The Trending row the entry card sits on (D120, P456): USDC, the one on Base
 * where the list has it
 */
export function findGuideEntryRowKey(
  rows: Pick<IEarnDesktopOfferRow, 'key' | 'networkId' | 'asset'>[],
): string | undefined {
  const usdcRows = rows.filter(
    (row) => row.asset.symbol.toUpperCase() === EARN_GUIDE_SYMBOL,
  );
  return (
    usdcRows.find((row) => row.networkId === getEarnGuideNetworkId()) ??
    usdcRows[0]
  )?.key;
}
