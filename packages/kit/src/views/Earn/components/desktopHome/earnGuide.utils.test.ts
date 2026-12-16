import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import {
  EARN_GUIDE_PROVIDER,
  EARN_GUIDE_VAULT,
  deriveGuideFlow,
  findGuideEntryRowKey,
  findGuideGas,
  getDesktopGuideScope,
  getEarnDoneReturn,
  getEarnGuideOfferKey,
  getEarnGuideToken,
  getGuideProgress,
  getGuideProgressPatch,
  getGuideScope,
  hasGuideFeeStep,
  hasGuideGas,
  isGuideVaultOffer,
  normalizeGuideSaved,
  shouldShowGuide,
} from './earnGuide.utils';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

const BASE = 'evm--8453';

describe('desktop external account scope', () => {
  const accountId = 'external--eth--injected--example';
  const address = '0x1111111111111111111111111111111111111111';
  it('binds external progress to the resolved Base address', () => {
    const first = getDesktopGuideScope({
      accountId,
      baseAccountId: accountId,
      baseAddress: address,
    });
    const second = getDesktopGuideScope({
      accountId,
      baseAccountId: accountId,
      baseAddress: '0x2222222222222222222222222222222222222222',
    });
    expect(first.isPending).toBe(false);
    expect(first.scope).not.toBe(second.scope);
    expect(first.scope).not.toBe(accountId);
  });
  it('does not use legacy external state before a matching valid Base address resolves', () => {
    for (const params of [
      {},
      { baseAccountId: accountId, baseAddress: '0x1234' },
      { baseAccountId: 'other', baseAddress: address },
      { baseAccountId: accountId, baseAddress: address, accountLoading: true },
    ]) {
      const result = getDesktopGuideScope({ accountId, ...params });
      expect(result.isPending).toBe(true);
      expect(result.scope).not.toBe(accountId);
    }
  });
  it('retains old scopes for indexed and other accounts', () => {
    expect(
      getDesktopGuideScope({ accountId, indexedAccountId: 'indexed' }),
    ).toEqual({ scope: 'indexed', isPending: false });
    expect(getDesktopGuideScope({ accountId: 'imported--x' })).toEqual({
      scope: 'imported--x',
      isPending: false,
    });
  });
});

const token = (
  symbol: string,
  key: string,
  extra: Partial<IAccountToken> = {},
): IAccountToken => ({
  $key: key,
  symbol,
  name: symbol,
  address: key,
  decimals: 18,
  isNative: false,
  ...extra,
});

const fiat = (balanceParsed: string): ITokenFiat => ({
  balance: balanceParsed,
  balanceParsed,
  fiatValue: '0',
  price: 0,
  currency: 'usd',
});

const group = (
  networkId: string,
  tokens: IAccountToken[],
  map: Record<string, ITokenFiat>,
): IEarnDesktopWalletNetworkGroup => ({
  accountId: 'acc',
  networkId,
  tokens,
  map,
});

const protocolOffer = (
  provider: string,
  vault?: string,
): IEarnDesktopHoldOffer => ({
  kind: 'protocol',
  key: `${BASE}-${provider}-${vault ?? ''}`,
  apr: 4,
  isFixedRate: false,
  item: {
    symbol: 'USDC',
    provider: { name: provider, vault },
    network: { networkId: BASE, name: 'Base', logoURI: '' },
    isEarning: false,
  } as unknown as IStakeProtocolListItem,
});

const doneCount = (flow: ReturnType<typeof deriveGuideFlow>) =>
  flow.steps.filter((step) => flow.done[step]).length;

describe('guide steps (GUIDE-03, GUIDE-04)', () => {
  it('has two steps starting at the deposit when ETH covers the fee', () => {
    const flow = deriveGuideFlow({
      feeStep: false,
      hasGas: true,
      hasPositions: false,
    });
    expect(flow.steps).toEqual(['deposit', 'view']);
    expect(flow.current).toBe('deposit');
  });

  it('has three steps starting at the fee when ETH is short', () => {
    const flow = deriveGuideFlow({
      feeStep: true,
      hasGas: false,
      hasPositions: false,
    });
    expect(flow.steps).toEqual(['fee', 'deposit', 'view']);
    expect(flow.current).toBe('fee');
    expect(doneCount(flow)).toBe(0);
  });

  it('keeps the fee step once ETH lands, one of three done (D176)', () => {
    const flow = deriveGuideFlow({
      feeStep: true,
      hasGas: true,
      hasPositions: false,
    });
    expect(flow.steps).toHaveLength(3);
    expect(flow.current).toBe('deposit');
    expect(doneCount(flow)).toBe(1);
  });

  it('ticks the deposit only once the account has a position', () => {
    // Nothing a send reports counts: without a position the deposit waits
    expect(
      deriveGuideFlow({ feeStep: true, hasGas: true, hasPositions: false }).done
        .deposit,
    ).toBe(false);
    const landed = deriveGuideFlow({
      feeStep: true,
      hasGas: false,
      hasPositions: true,
    });
    // The deposit paid its fee, whatever ETH is left
    expect(landed.done).toEqual({ fee: true, deposit: true, view: false });
    expect(landed.current).toBe('view');
  });

  it('marks every step done once ended', () => {
    const flow = deriveGuideFlow({
      feeStep: false,
      hasGas: true,
      hasPositions: true,
      completed: true,
    });
    expect(doneCount(flow)).toBe(flow.steps.length);
  });
});

describe('the fee step (G1.6)', () => {
  it('follows the saved decision whatever ETH there is now', () => {
    expect(hasGuideFeeStep({ saved: { feeStep: true }, hasGas: true })).toBe(
      true,
    );
    expect(hasGuideFeeStep({ saved: { feeStep: false }, hasGas: false })).toBe(
      false,
    );
  });

  it('counts a sponsorship not known as none until decided', () => {
    expect(hasGuideFeeStep({ saved: {}, hasGas: false })).toBe(true);
    expect(hasGuideFeeStep({ saved: {}, hasGas: false, sponsored: true })).toBe(
      false,
    );
    expect(hasGuideFeeStep({ saved: {}, hasGas: true })).toBe(false);
  });
});

describe('what the guide saves as it shows', () => {
  const shown = {
    isShown: true,
    hasWallet: true,
    hasPositions: false,
    saved: {},
    hasGas: false,
  };

  it('starts the guide for a wallet without positions', () => {
    expect(getGuideProgressPatch(shown)).toEqual({ started: true });
  });

  it('decides the fee step once the sponsorship read is in', () => {
    const started = { ...shown, saved: { started: true } };
    expect(getGuideProgressPatch({ ...started, sponsored: false })).toEqual({
      feeStep: true,
    });
    expect(getGuideProgressPatch({ ...started, sponsored: true })).toEqual({
      feeStep: false,
    });
    expect(
      getGuideProgressPatch({ ...started, hasGas: true, sponsored: false }),
    ).toEqual({ feeStep: false });
  });

  it('only ever adds the fee step, and only before the deposit', () => {
    // ETH arriving never takes the step away
    expect(
      getGuideProgressPatch({
        ...shown,
        saved: { started: true, feeStep: true },
        hasGas: true,
        sponsored: false,
      }),
    ).toBeUndefined();
    // ETH gone before the deposit adds it
    expect(
      getGuideProgressPatch({
        ...shown,
        saved: { started: true, feeStep: false },
        sponsored: false,
      }),
    ).toEqual({ feeStep: true });
    expect(
      getGuideProgressPatch({
        ...shown,
        hasPositions: true,
        saved: { started: true, feeStep: false },
        sponsored: false,
      }),
    ).toBeUndefined();
  });

  it('saves nothing for a guide not shown or no wallet', () => {
    expect(
      getGuideProgressPatch({ ...shown, isShown: false, sponsored: false }),
    ).toBeUndefined();
    expect(
      getGuideProgressPatch({ ...shown, hasWallet: false, sponsored: false }),
    ).toBeUndefined();
  });
});

describe('saved guides from before 12-06', () => {
  it('keeps an unfinished guide going with its fee step and drops the deposit fields', () => {
    expect(
      normalizeGuideSaved({
        vaultKey: 'v',
        depositedAt: 1,
        amount: '5',
        submissionId: 'tx',
        flowVersion: 2,
      }),
    ).toEqual({ started: true, feeStep: true });
  });

  it('keeps a finished guide finished', () => {
    expect(
      normalizeGuideSaved({ completed: true, depositedAt: 1, flowVersion: 2 }),
    ).toEqual({ started: true, feeStep: true, completed: true });
  });

  it('turns a skip into the compact form (GUIDE-07)', () => {
    expect(normalizeGuideSaved({ skipped: true })).toEqual({
      started: true,
      feeStep: true,
      collapsed: true,
    });
  });

  it('reads a current entry as it is', () => {
    const saved = { started: true, feeStep: false, collapsed: true };
    expect(normalizeGuideSaved(saved)).toBe(saved);
  });
});

describe('when the guide shows (GUIDE-06)', () => {
  const base = {
    isLoading: false,
    hasWallet: true,
    isWatching: false,
    hasPositions: false,
    saved: {},
  };

  it('shows for a wallet without positions', () => {
    expect(shouldShowGuide(base)).toBe(true);
  });

  it('shows with no wallet at all', () => {
    expect(shouldShowGuide({ ...base, hasWallet: false })).toBe(true);
  });

  it('waits for the page to load', () => {
    expect(shouldShowGuide({ ...base, isLoading: true })).toBe(false);
  });

  it('never shows for a watched account', () => {
    expect(shouldShowGuide({ ...base, isWatching: true })).toBe(false);
  });

  it('stays for its last step after a first position from any window', () => {
    expect(
      shouldShowGuide({
        ...base,
        hasPositions: true,
        saved: { started: true },
      }),
    ).toBe(true);
  });

  it('does not start for an account that already had positions', () => {
    expect(shouldShowGuide({ ...base, hasPositions: true })).toBe(false);
  });

  it('never comes back once ended, a full withdrawal later included', () => {
    const saved = { started: true, completed: true };
    expect(shouldShowGuide({ ...base, hasPositions: true, saved })).toBe(false);
    expect(shouldShowGuide({ ...base, saved })).toBe(false);
    expect(shouldShowGuide({ ...base, hasWallet: false, saved })).toBe(false);
  });

  it("hides for the session after the pill's X (GUIDE-07)", () => {
    expect(shouldShowGuide({ ...base, isHidden: true })).toBe(false);
    expect(shouldShowGuide({ ...base, hasWallet: false, isHidden: true })).toBe(
      false,
    );
  });
});

describe('the guide on the home and in the Earn window (GUIDE-01)', () => {
  it("counts the steps done and places the current one for the cards' dots and the pill", () => {
    expect(
      getGuideProgress(
        deriveGuideFlow({ feeStep: true, hasGas: false, hasPositions: false }),
      ),
    ).toEqual({ index: 1, done: 0, total: 3 });
    expect(
      getGuideProgress(
        deriveGuideFlow({ feeStep: true, hasGas: true, hasPositions: false }),
      ),
    ).toEqual({ index: 2, done: 1, total: 3 });
    expect(
      getGuideProgress(
        deriveGuideFlow({ feeStep: false, hasGas: false, hasPositions: true }),
      ),
    ).toEqual({ index: 2, done: 1, total: 2 });
    expect(
      getGuideProgress(
        deriveGuideFlow({
          feeStep: false,
          hasGas: false,
          hasPositions: true,
          completed: true,
        }),
      ),
    ).toEqual({ index: 2, done: 2, total: 2 });
  });

  it("opens the window on the PO's vault", () => {
    expect(getEarnGuideOfferKey()).toBe(
      `${BASE}-${EARN_GUIDE_PROVIDER}-${EARN_GUIDE_VAULT}`,
    );
    expect(
      isGuideVaultOffer(protocolOffer(EARN_GUIDE_PROVIDER, EARN_GUIDE_VAULT)),
    ).toBe(true);
  });

  it('puts the entry card on the USDC row, the one on Base first (D120, P456)', () => {
    const row = (key: string, symbol: string, networkId: string) => ({
      key,
      networkId,
      asset: { symbol } as unknown as IEarnAvailableAsset,
    });
    expect(
      findGuideEntryRowKey([
        row('eth', 'ETH', BASE),
        row('usdc-eth', 'USDC', 'evm--1'),
        row('usdc-base', 'usdc', BASE),
      ]),
    ).toBe('usdc-base');
    expect(findGuideEntryRowKey([row('usdc-eth', 'USDC', 'evm--1')])).toBe(
      'usdc-eth',
    );
    expect(findGuideEntryRowKey([row('eth', 'ETH', BASE)])).toBeUndefined();
  });

  it('names USDC on Base for the ways in before the wallet holds any (D124)', () => {
    expect(getEarnGuideToken('usdc.png')).toMatchObject({
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
      networkId: BASE,
      logoURI: 'usdc.png',
    });
  });
});

describe('guide gas and vault', () => {
  it('reads native ETH on Base only', () => {
    const groups = [
      group(
        BASE,
        [token('ETH', 'base_eth', { isNative: true }), token('USDC', 'u')],
        { base_eth: fiat('0.0004'), u: fiat('25') },
      ),
      group('evm--1', [token('ETH', 'eth', { isNative: true })], {
        eth: fiat('1'),
      }),
    ];
    expect(findGuideGas(groups, BASE)).toBeCloseTo(0.0004);
    expect(findGuideGas([], BASE)).toBe(0);
  });

  it('needs at least the minimum', () => {
    expect(hasGuideGas(0.0001)).toBe(true);
    expect(hasGuideGas('0.00009')).toBe(false);
    expect(hasGuideGas(undefined)).toBe(false);
  });

  it('finds the example vault whatever the address case', () => {
    expect(
      isGuideVaultOffer(
        protocolOffer(
          'Morpho',
          EARN_GUIDE_VAULT.toUpperCase().replace('X', 'x'),
        ),
      ),
    ).toBe(true);
    expect(isGuideVaultOffer(protocolOffer('morpho', '0xabc'))).toBe(false);
    expect(isGuideVaultOffer(protocolOffer('aave'))).toBe(false);
  });

  it('keeps no wallet under its own scope', () => {
    expect(getGuideScope({})).toBe('none');
    expect(getGuideScope({ accountId: 'a', indexedAccountId: 'i' })).toBe('i');
    expect(getGuideScope({ accountId: 'a' })).toBe('a');
  });
});

describe('Done after a deposit (D170)', () => {
  it("goes back to the guide's window as wide as it was, else closes the modal", () => {
    expect(
      getEarnDoneReturn({
        isGuideWindow: true,
        isDepositDone: true,
        wasWide: true,
      }),
    ).toBe('wideWindow');
    expect(
      getEarnDoneReturn({
        isGuideWindow: true,
        isDepositDone: true,
        wasWide: false,
      }),
    ).toBe('window');
    // A withdrawal's done view, and any other window, close as before
    expect(
      getEarnDoneReturn({
        isGuideWindow: true,
        isDepositDone: false,
        wasWide: true,
      }),
    ).toBe('close');
    expect(
      getEarnDoneReturn({
        isGuideWindow: false,
        isDepositDone: true,
        wasWide: true,
      }),
    ).toBe('close');
  });
});
