import { SUI_TYPE_ARG } from '@mysten/sui/utils';

import { getNetworkIdsMap } from '../../src/config/networkIds';
import {
  ArbitrumUSDC,
  BaseUSDC,
  EthereumCbBTC,
  EthereumDAI,
  EthereumPol,
  EthereumUSDC,
  EthereumUSDF,
  EthereumUSDT,
  EthereumWBTC,
  EthereumWETH,
  KatanaVbUSDC,
  PlasmaNetworkId,
} from '../../src/consts/addresses';
import platformEnv from '../../src/platformEnv';
import { EEarnProviderEnum } from '../earn';
import { ESwapTabSwitchType } from '../swap/types';

import type { ISupportedSymbol } from '../earn';
import type { ISwapTokenBase } from '../swap/types';

const earnTradeDefaultSetETH = {
  'networkId': 'evm--1',
  'contractAddress': '',
  'name': 'Ethereum',
  'symbol': 'ETH',
  'decimals': 18,
  'isNative': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/eth.png',
};

const earnTradeDefaultSetUSDC = {
  'networkId': 'evm--1',
  'contractAddress': '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  'name': 'USD Coin',
  'symbol': 'USDC',
  'decimals': 6,
  'isNative': false,
  'isPopular': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/eth.png',
};

const earnTradeDefaultSetBaseETH = {
  'networkId': 'evm--8453',
  'contractAddress': '',
  'name': 'Ethereum',
  'symbol': 'ETH',
  'decimals': 18,
  'isNative': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/base.png',
};

const earnTradeDefaultSetBaseUSDC = {
  'networkId': 'evm--8453',
  'contractAddress': '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  'name': 'USD Coin',
  'symbol': 'USDC',
  'decimals': 6,
  'isNative': false,
  'isPopular': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/base.png',
};

const earnTradeDefaultSetArbitrumETH = {
  'networkId': 'evm--42161',
  'contractAddress': '',
  'name': 'Ethereum',
  'symbol': 'ETH',
  'decimals': 18,
  'isNative': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/arbitrum.png',
};

const earnTradeDefaultSetArbitrumUSDC = {
  'networkId': 'evm--42161',
  'contractAddress': ArbitrumUSDC,
  'name': 'USD Coin',
  'symbol': 'USDC',
  'decimals': 6,
  'isNative': false,
  'isPopular': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/arbitrum.png',
};

const earnTradeDefaultSetSOL = {
  'networkId': 'sol--101',
  'contractAddress': 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'name': 'USDC',
  'symbol': 'USDC',
  'decimals': 6,
  'isNative': false,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/sol.png',
};

const earnTradeDefaultSetSui = {
  'networkId': 'sui--mainnet',
  'contractAddress': SUI_TYPE_ARG,
  'name': 'SUI',
  'symbol': 'SUI',
  'decimals': 9,
  'isNative': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/sui.png',
};

const earnTradeDefaultSetBNB = {
  'networkId': 'evm--56',
  'contractAddress': '',
  'name': 'BNB',
  'symbol': 'BNB',
  'decimals': 18,
  'isNative': true,
  'networkLogoURI': 'https://uni.onekey-asset.com/static/chain/bsc.png',
};

export const isSupportStaking = (symbol: string) =>
  [
    'BTC',
    'SBTC',
    'ETH',
    // 'ADA',
    'SOL',
    'APT',
    'ATOM',
    'POL',
    'USDC',
    'USDT',
    'DAI',
    'WETH',
    'CBBTC',
    'WBTC',
    'U',
    'BTW',
    'VBUSDC',
    'XAUT',
    'USDAI',
  ].includes(symbol.toUpperCase());

export const earnMainnetNetworkIds: string[] = [
  getNetworkIdsMap().eth,
  getNetworkIdsMap().arbitrum,
  getNetworkIdsMap().base,
  getNetworkIdsMap().katana,
  getNetworkIdsMap().cosmoshub,
  getNetworkIdsMap().apt,
  getNetworkIdsMap().sol,
  getNetworkIdsMap().btc,
  getNetworkIdsMap().sui,
  getNetworkIdsMap().bsc,
  getNetworkIdsMap().ada,
  getNetworkIdsMap().hyperevm,
  PlasmaNetworkId,
];

export const earnTestnetNetworkIds: string[] = [getNetworkIdsMap().hoodi];

export function getEarnNetworkIds({
  enableTestEndpoint,
}: {
  enableTestEndpoint?: boolean;
}): string[] {
  if (enableTestEndpoint) {
    // Test environment: mainnet + testnet
    return [...earnMainnetNetworkIds, ...earnTestnetNetworkIds];
  }
  return earnMainnetNetworkIds;
}

export function normalizeToEarnSymbol(symbol: string): string {
  const symbolMap: Record<string, ISupportedSymbol> = {
    'btc': 'BTC',
    'sbtc': 'SBTC',
    'eth': 'ETH',
    'ada': 'ADA',
    'sol': 'SOL',
    'apt': 'APT',
    'atom': 'ATOM',
    'pol': 'POL',
    'usdc': 'USDC',
    'usdt': 'USDT',
    'dai': 'DAI',
    'weth': 'WETH',
    'cbbtc': 'cbBTC',
    'wbtc': 'WBTC',
    'usdf': 'USDf',
    'usde': 'USDe',
    'susde': 'sUSDe',
    'usdai': 'USDai',
    'susdai': 'sUSDai',
    'cusd': 'cUSD',
    'srusde': 'srUSDe',
    'jrusde': 'jrUSDe',
    'cusdo': 'cUSDO',
    'syrupusdt': 'syrupUSDT',
    'sena': 'sENA',
    'unibtc': 'uniBTC',
    'slisbnbx': 'slisBNBx',
    'plasmausd': 'PlasmaUSD',
    'wsteth': 'wstETH',
    'weeth': 'weETH',
    'eeth': 'eETH',
    'steth': 'stETH',
    'ebtc': 'eBTC',
    'ausdt0': 'aUSDT0',
    'stcusd': 'stcUSD',
    'khype': 'kHYPE',
    'lista': 'LISTA',
    'u': 'U',
    'btw': 'BTW',
    'vbusdc': 'vbUSDC',
    'xaut': 'XAUt',
  };
  // Known symbols get case-normalized; unknown symbols (e.g. Pendle tokens) pass through
  return symbolMap[symbol.toLowerCase()] ?? symbol;
}

export function normalizeToEarnProvider(
  provider: string,
): EEarnProviderEnum | undefined {
  const providerMap: Record<string, EEarnProviderEnum> = {
    'lido': EEarnProviderEnum.Lido,
    'everstake': EEarnProviderEnum.Everstake,
    'babylon': EEarnProviderEnum.Babylon,
    'morpho': EEarnProviderEnum.Morpho,
    'pendle': EEarnProviderEnum.Pendle,
    'lista': EEarnProviderEnum.Lista,
    'stakefish': EEarnProviderEnum.Stakefish,
    'falcon': EEarnProviderEnum.Falcon,
    'ethena': EEarnProviderEnum.Ethena,
    'momentum': EEarnProviderEnum.Momentum,
    'native': EEarnProviderEnum.Native,
    'spark': EEarnProviderEnum.Spark,
    'etherfi': EEarnProviderEnum.EtherFi,
    'bitway': EEarnProviderEnum.Bitway,
    'unitas': EEarnProviderEnum.Unitas,
    'usdai': EEarnProviderEnum.USDai,
    'staked': EEarnProviderEnum.Lista,
  };
  return providerMap[provider.toLowerCase()];
}

/**
 * Display name for an earn provider (OK-59245).
 *
 * The canonical casing lives in EEarnProviderEnum (Lido / Stakefish / Bitway
 * ...), so a known provider resolves to it. Unknown providers — new ones the
 * server ships before the client knows about them — fall back to capitalizing
 * the raw name, which is what the protocol lists used to do everywhere and is
 * still better than rendering the raw lowercase id.
 */
export function getEarnProviderDisplayName(provider?: string): string {
  if (!provider) {
    return '';
  }
  const known = normalizeToEarnProvider(provider);
  if (known === EEarnProviderEnum.USDai) {
    return 'USD.AI';
  }
  // Its own spelling, as the server's positions have it. The phone keeps
  // today's names until its redesign
  if (known === EEarnProviderEnum.EtherFi && !platformEnv.isNative) {
    return 'ether.fi';
  }
  if (known) {
    return known;
  }
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function getImportFromToken({
  networkId,
  tokenAddress,
}: {
  networkId: string;
  tokenAddress: string;
}) {
  let importFromToken: ISwapTokenBase | undefined;
  const swapTabSwitchType = ESwapTabSwitchType.SWAP;
  const networkIdsMap = getNetworkIdsMap();
  switch (networkId) {
    case networkIdsMap.btc:
    case networkIdsMap.sbtc:
      importFromToken = earnTradeDefaultSetETH;
      break;
    case networkIdsMap.eth:
    case networkIdsMap.sepolia: {
      if (
        [
          EthereumPol.toLowerCase(),
          EthereumUSDC.toLowerCase(),
          EthereumUSDT.toLowerCase(),
          EthereumDAI.toLowerCase(),
          EthereumWETH.toLowerCase(),
          EthereumWBTC.toLowerCase(),
          EthereumCbBTC.toLowerCase(),
          EthereumUSDF.toLowerCase(),
        ].includes(tokenAddress.toLowerCase())
      ) {
        importFromToken = earnTradeDefaultSetETH;
      } else {
        importFromToken = earnTradeDefaultSetUSDC;
      }
      break;
    }
    case networkIdsMap.base: {
      if ([BaseUSDC.toLowerCase()].includes(tokenAddress.toLowerCase())) {
        importFromToken = earnTradeDefaultSetBaseETH;
      } else {
        importFromToken = earnTradeDefaultSetBaseUSDC;
      }
      break;
    }
    case networkIdsMap.arbitrum: {
      if (tokenAddress.toLowerCase() === ArbitrumUSDC.toLowerCase()) {
        importFromToken = earnTradeDefaultSetArbitrumETH;
      } else {
        importFromToken = earnTradeDefaultSetArbitrumUSDC;
      }
      break;
    }
    case networkIdsMap.katana: {
      if (tokenAddress.toLowerCase() === KatanaVbUSDC.toLowerCase()) {
        importFromToken = earnTradeDefaultSetUSDC;
      }
      break;
    }
    case networkIdsMap.sol: {
      importFromToken = earnTradeDefaultSetSOL;
      break;
    }
    case networkIdsMap.apt:
      importFromToken = earnTradeDefaultSetETH;
      break;
    case networkIdsMap.sui:
      importFromToken = earnTradeDefaultSetSui;
      break;
    case networkIdsMap.bsc:
      importFromToken = earnTradeDefaultSetBNB;
      break;
    default:
      break;
  }
  return {
    importFromToken,
    swapTabSwitchType,
  };
}

// Symbol to supported networks mapping for earn protocols
export function getSymbolSupportedNetworks(): Record<
  ISupportedSymbol,
  string[]
> {
  const networkIdsMap = getNetworkIdsMap();

  return {
    'BTC': [networkIdsMap.btc],
    'SBTC': [networkIdsMap.sbtc],
    'ETH': [networkIdsMap.eth],
    'ADA': [networkIdsMap.ada],
    'SOL': [networkIdsMap.sol],
    'APT': [networkIdsMap.apt],
    'ATOM': [networkIdsMap.cosmoshub],
    'POL': [networkIdsMap.eth],
    'USDC': [networkIdsMap.eth, networkIdsMap.sui, networkIdsMap.base],
    'USDT': [networkIdsMap.eth, networkIdsMap.bsc],
    'DAI': [networkIdsMap.eth],
    'WETH': [networkIdsMap.eth],
    'cbBTC': [networkIdsMap.eth],
    'WBTC': [networkIdsMap.eth, networkIdsMap.sui],
    'USDf': [networkIdsMap.eth],
    'USDe': [networkIdsMap.eth],
    'sUSDe': [networkIdsMap.eth],
    'USDai': [networkIdsMap.arbitrum],
    'sUSDai': [networkIdsMap.arbitrum],
    'cUSD': [networkIdsMap.eth],
    'srUSDe': [networkIdsMap.eth],
    'jrUSDe': [networkIdsMap.eth],
    'cUSDO': [networkIdsMap.eth],
    'syrupUSDT': [PlasmaNetworkId],
    'sENA': [networkIdsMap.eth],
    'uniBTC': [networkIdsMap.base],
    'slisBNBx': [networkIdsMap.bsc],
    'PlasmaUSD': [PlasmaNetworkId],
    'wstETH': [networkIdsMap.eth],
    'weETH': [networkIdsMap.arbitrum, networkIdsMap.eth],
    'eETH': [networkIdsMap.eth],
    'stETH': [networkIdsMap.eth],
    'eBTC': [networkIdsMap.eth],
    'aUSDT0': [PlasmaNetworkId],
    'stcUSD': [networkIdsMap.eth],
    'kHYPE': [networkIdsMap.hyperevm],
    'MORPHO': [networkIdsMap.eth],
    'LISTA': [networkIdsMap.bsc],
    'U': [networkIdsMap.bsc],
    'BTW': [networkIdsMap.bsc],
    'vbUSDC': [networkIdsMap.katana],
    'XAUt': [networkIdsMap.bsc],
  };
}
