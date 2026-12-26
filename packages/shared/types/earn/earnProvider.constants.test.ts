import { getNetworkIdsMap } from '../../src/config/networkIds';
import { EthereumUSDC, KatanaVbUSDC } from '../../src/consts/addresses';
import platformEnv from '../../src/platformEnv';
import { ESwapTabSwitchType } from '../swap/types';

import {
  getEarnProviderDisplayName,
  getImportFromToken,
  isSupportStaking,
  normalizeToEarnProvider,
  normalizeToEarnSymbol,
} from './earnProvider.constants';

describe('Bitway Earn provider constants', () => {
  it('normalizes the provider name used by Earn routes', () => {
    expect(normalizeToEarnProvider('bitway')).toBe('Bitway');
    expect(normalizeToEarnProvider('BITWAY')).toBe('Bitway');
  });

  it.each([
    ['u', 'U'],
    ['btw', 'BTW'],
  ])('normalizes the Bitway symbol %s to %s', (input, expected) => {
    expect(normalizeToEarnSymbol(input)).toBe(expected);
  });

  it.each(['U', 'BTW'])(
    'exposes the %s Market token as Earn-capable',
    (symbol) => {
      expect(isSupportStaking(symbol)).toBe(true);
    },
  );

  it('exposes the vbUSDC Market token as Earn-capable', () => {
    expect(normalizeToEarnSymbol('vbusdc')).toBe('vbUSDC');
    expect(isSupportStaking('vbUSDC')).toBe(true);
  });

  it('uses Ethereum USDC as the default funding token for Katana vbUSDC', () => {
    const { importFromToken, swapTabSwitchType } = getImportFromToken({
      networkId: getNetworkIdsMap().katana,
      tokenAddress: KatanaVbUSDC,
    });

    expect(importFromToken).toMatchObject({
      networkId: getNetworkIdsMap().eth,
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
    });
    expect(importFromToken?.contractAddress.toLowerCase()).toBe(
      EthereumUSDC.toLowerCase(),
    );
    expect(swapTabSwitchType).toBe(ESwapTabSwitchType.SWAP);
  });

  it('does not apply the vbUSDC default to other Katana tokens', () => {
    const { importFromToken } = getImportFromToken({
      networkId: getNetworkIdsMap().katana,
      tokenAddress: '0x0000000000000000000000000000000000000001',
    });

    expect(importFromToken).toBeUndefined();
  });
});

describe('Unitas Earn provider constants (OK-61790)', () => {
  it('normalizes the provider name used by Earn routes', () => {
    expect(normalizeToEarnProvider('unitas')).toBe('Unitas');
    expect(normalizeToEarnProvider('UNITAS')).toBe('Unitas');
  });

  it('normalizes the XAUt symbol and exposes it as Earn-capable', () => {
    expect(normalizeToEarnSymbol('xaut')).toBe('XAUt');
    expect(normalizeToEarnSymbol('XAUT')).toBe('XAUt');
    expect(isSupportStaking('XAUt')).toBe(true);
  });
});

// OK-70460
describe('ether.fi display name', () => {
  afterEach(() => {
    platformEnv.isNative = false;
  });

  it('is spelled as the protocol spells it, in any case the server sends', () => {
    expect(getEarnProviderDisplayName('etherfi')).toBe('ether.fi');
    expect(getEarnProviderDisplayName('EtherFi')).toBe('ether.fi');
  });

  it("keeps today's spelling on the phone", () => {
    platformEnv.isNative = true;
    expect(getEarnProviderDisplayName('etherfi')).toBe('EtherFi');
  });
});
