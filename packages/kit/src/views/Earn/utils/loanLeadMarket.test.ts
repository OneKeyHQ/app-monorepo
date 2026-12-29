import {
  LEAD_LOAN_NETWORK_ID,
  LEAD_LOAN_SUPPLY_TOKEN_ID,
  getLoanStartNetworkId,
  isLeadLoanAlone,
  isLeadLoanMarket,
  isLeadLoanPick,
} from './loanLeadMarket';

import type { IEarnAssetPick } from '../pages/EarnAssetSelect/earnAssetSelect.utils';

const cbBTC: IEarnAssetPick = { kind: 'token', symbol: 'cbBTC' };
const USDC: IEarnAssetPick = { kind: 'token', symbol: 'USDC' };
const ETH: IEarnAssetPick = { kind: 'token', symbol: 'ETH' };
const BTC: IEarnAssetPick = { kind: 'class', assetClass: 'btc' };

// OK-70493
describe('the leading market of USDC against cbBTC', () => {
  it("is Morpho's on Base", () => {
    expect(LEAD_LOAN_NETWORK_ID).toBe('evm--8453');
    expect(LEAD_LOAN_SUPPLY_TOKEN_ID).toBe(
      'evm--8453:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
    );
    const isLead = (provider: string, networkId: string) =>
      isLeadLoanMarket({ provider, networkId });
    expect(isLead('morpho-market', 'evm--8453')).toBe(true);
    expect(isLead('morpho-market', 'evm--1')).toBe(false);
    expect(isLead('aave', 'evm--8453')).toBe(false);
  });

  it('leads for the two tokens, not for their kinds or another pair', () => {
    expect(isLeadLoanPick(cbBTC, USDC)).toBe(true);
    expect(isLeadLoanPick(BTC, USDC)).toBe(false);
    expect(isLeadLoanPick(cbBTC, { kind: 'class', assetClass: 'stable' })).toBe(
      false,
    );
    expect(isLeadLoanPick(ETH, USDC)).toBe(false);
    expect(isLeadLoanPick(USDC, cbBTC)).toBe(false);
  });

  it.each([
    ['nowhere in particular', undefined, 'evm--8453'],
    [
      "Morpho's row",
      'morpho-market:evm--8453:0x9103|0xcbb7|0x8335',
      'evm--8453',
    ],
    ["Aave's row", 'aave:evm--1:0x8787|0xcbb7|0xa0b8', undefined],
    ["Morpho's row elsewhere", 'morpho-market:evm--1:0x64d6', undefined],
  ])('opens the window on its network from %s', (_, marketKey, expected) => {
    expect(
      getLoanStartNetworkId({ collateral: cbBTC, borrow: USDC, marketKey }),
    ).toBe(expected);
  });

  it.each([
    ['nowhere in particular', undefined, true],
    ["Morpho's row", 'morpho-market:evm--8453:0x9103|0xcbb7|0x8335', true],
    ["Aave's row elsewhere", 'aave:evm--1:0x8787|0xcbb7|0xa0b8', true],
    ["Aave's row on Base", 'aave:evm--8453:0xa238|0xcbb7|0x8335', false],
  ])(
    'is listed alone on Base in a window opened from %s: %s, %s',
    (_, openedKey, expected) => {
      const isAlone = (networkId?: string, collateral = cbBTC) =>
        isLeadLoanAlone({ collateral, borrow: USDC, networkId, openedKey });
      expect(isAlone(LEAD_LOAN_NETWORK_ID)).toBe(expected);
      expect(isAlone('evm--1')).toBe(false);
      expect(isAlone()).toBe(false);
      expect(isAlone(LEAD_LOAN_NETWORK_ID, ETH)).toBe(false);
    },
  );

  it('opens any other pair on every network', () => {
    expect(
      getLoanStartNetworkId({ collateral: ETH, borrow: USDC }),
    ).toBeUndefined();
  });
});
