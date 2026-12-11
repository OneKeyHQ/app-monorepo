import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  getEarnDepositOffersMaxApr,
  getEarnTokenEntry,
  getEarnYearlyEstimate,
  mergeSimpleEarnWithStakingAssets,
  parseFormattedLiquidityValue,
} from './availableAssetsUtils';

function buildAsset(symbol: string, apr = '1'): IEarnAvailableAsset {
  return {
    name: symbol,
    symbol,
    logoURI: '',
    apr,
    aprWithoutFee: apr,
    tags: [],
    protocols: [],
  } as unknown as IEarnAvailableAsset;
}

function buildOffer(
  apr: string,
  {
    group = EStakeProtocolGroupEnum.Available,
    button,
    networkId = 'evm--1',
  }: {
    group?: EStakeProtocolGroupEnum;
    button?: 'redeem';
    networkId?: string;
  } = {},
) {
  return {
    provider: { name: 'aave', group, aprWithoutFee: apr },
    network: { networkId },
    aprInfo: button ? { button: { type: button } } : undefined,
  } as unknown as IStakeProtocolListItem;
}

describe('availableAssetsUtils', () => {
  describe('getEarnDepositOffersMaxApr', () => {
    it('takes the best rate among the offers taking deposits only', () => {
      expect(
        getEarnDepositOffersMaxApr([
          buildOffer('12', { group: EStakeProtocolGroupEnum.WithdrawOnly }),
          buildOffer('9', { button: 'redeem' }),
          buildOffer('3.5'),
          buildOffer('2.00% - 4.25% APR'),
        ]),
      ).toBe(4.25);
    });

    it('is 0 when no offer takes deposits', () => {
      expect(getEarnDepositOffersMaxApr([])).toBe(0);
      expect(
        getEarnDepositOffersMaxApr([
          buildOffer('6', { group: EStakeProtocolGroupEnum.WithdrawOnly }),
          buildOffer('9', { button: 'redeem' }),
          buildOffer('0'),
        ]),
      ).toBe(0);
    });
  });

  // The token page's block and Market's Earn action share it, so the choice
  // takes no platform or width: every platform opens the panel
  describe('getEarnTokenEntry', () => {
    const withdrawOnly = buildOffer('6', {
      group: EStakeProtocolGroupEnum.WithdrawOnly,
      networkId: 'btc--0',
    });
    const redeemOnly = buildOffer('9', { button: 'redeem' });

    it('opens the Earn panel on the first offer taking deposits', () => {
      expect(
        getEarnTokenEntry({
          protocolList: [
            withdrawOnly,
            redeemOnly,
            buildOffer('3', { networkId: 'evm--8453' }),
            buildOffer('5'),
          ],
        }),
      ).toEqual({ kind: 'panel', networkId: 'evm--8453' });
    });

    it("opens the panel on the caller's network when it names one", () => {
      expect(
        getEarnTokenEntry({
          protocolList: [buildOffer('3', { networkId: 'evm--8453' })],
          networkId: 'evm--1',
        }),
      ).toEqual({ kind: 'panel', networkId: 'evm--1' });
    });

    it("keeps the only protocol's vault page without a deposit offer", () => {
      expect(getEarnTokenEntry({ protocolList: [withdrawOnly] })).toEqual({
        kind: 'vault',
        protocol: withdrawOnly,
      });
    });

    it('lists the protocols when none takes deposits', () => {
      expect(
        getEarnTokenEntry({ protocolList: [withdrawOnly, redeemOnly] }),
      ).toEqual({ kind: 'list' });
      expect(getEarnTokenEntry({ protocolList: [] })).toEqual({ kind: 'list' });
    });
  });

  describe('getEarnYearlyEstimate', () => {
    it("is the balance's earnings in a year at the rate", () => {
      // The design's "≈ $9.77 a year" at 5.29%
      expect(getEarnYearlyEstimate({ fiatValue: '184.73', apr: 5.29 })).toBe(
        '9.772217',
      );
      expect(getEarnYearlyEstimate({ fiatValue: '0.1', apr: 5 })).toBe('0.005');
    });

    it('gives nothing without a positive balance and rate', () => {
      expect(
        getEarnYearlyEstimate({ fiatValue: undefined, apr: 5 }),
      ).toBeUndefined();
      expect(getEarnYearlyEstimate({ fiatValue: '0', apr: 5 })).toBeUndefined();
      expect(getEarnYearlyEstimate({ fiatValue: '-', apr: 5 })).toBeUndefined();
      expect(
        getEarnYearlyEstimate({ fiatValue: '100', apr: 0 }),
      ).toBeUndefined();
      expect(
        getEarnYearlyEstimate({ fiatValue: '100', apr: Number.NaN }),
      ).toBeUndefined();
    });
  });

  it('parses formatted liquidity values and tolerates missing data', () => {
    expect(parseFormattedLiquidityValue('$1.25B')).toBe(1_250_000_000);
    expect(parseFormattedLiquidityValue('850K')).toBe(850_000);
    expect(parseFormattedLiquidityValue(undefined)).toBe(0);
    expect(parseFormattedLiquidityValue('not-a-number')).toBe(0);
  });

  describe('mergeSimpleEarnWithStakingAssets', () => {
    it('keeps native-staking-only symbols that simpleEarn omits (OK-59854)', () => {
      const merged = mergeSimpleEarnWithStakingAssets(
        [buildAsset('USDC'), buildAsset('WETH')],
        [buildAsset('SOL'), buildAsset('ATOM')],
      );
      expect(merged.map((asset) => asset.symbol)).toEqual([
        'USDC',
        'WETH',
        'SOL',
        'ATOM',
      ]);
    });

    it('lets the simpleEarn entry win for a symbol in both categories', () => {
      const merged = mergeSimpleEarnWithStakingAssets(
        [buildAsset('ETH', '3')],
        [buildAsset('ETH', '9'), buildAsset('APT')],
      );
      expect(merged).toHaveLength(2);
      expect(merged[0].symbol).toBe('ETH');
      expect(merged[0].apr).toBe('3');
      expect(merged[1].symbol).toBe('APT');
    });

    it('tolerates either dataset being empty', () => {
      expect(mergeSimpleEarnWithStakingAssets([], [])).toEqual([]);
      expect(
        mergeSimpleEarnWithStakingAssets([], [buildAsset('BTC')]).map(
          (asset) => asset.symbol,
        ),
      ).toEqual(['BTC']);
    });
  });
});
