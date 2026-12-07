import axios from 'axios';

import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';

export type IRenaissNetwork = 'mainnet' | 'testnet';

export function useRenaissNetwork(): IRenaissNetwork {
  const [dev] = useDevSettingsPersistAtom();
  return dev.enabled && dev.settings?.renaissUseMainnet ? 'mainnet' : 'testnet';
}

export const networks = {
  mainnet: {
    chainId: 56,
    nft: '0xf8646a3ca093e97bb404c3b25e675c0394dd5b30',
    machine: '0xd4d18607d6111c5fa2f93a4a5b2c0e28f1563f9f',
    usdt: '0x55d398326f99059ff775485246999027b3197955',
  },
  testnet: {
    chainId: 97,
    nft: '0x57ee95884ac93e6d081fd9366afef9891c8eceb4',
    machine: '0xeeddf88d5cb406cc27f6eea4636566b4943e3737',
    usdt: '0x3d2745c844cee4a62b66df18b5fd93781c26958b',
  },
};
export const usdtLogoURI =
  'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xdac17f958d2ee523a2206206994597c13d831ec7-1722246302921.png';
export const permit2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';

export function proxyUrl(network: IRenaissNetwork) {
  // Android devices and emulators use adb reverse tcp:18473 tcp:18473.
  return `http://127.0.0.1:18473/${network}/v2`;
}
export const renaiss = axios.create({
  headers: { 'x-onekey-renaiss': 'local' },
  timeout: 25_000,
});
