import axios from 'axios';

import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { getEndpointsMap } from '@onekeyhq/shared/src/config/endpointsMap';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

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

export const GACHA_ERROR_CODES = {
  VALIDATION_FAILED: 422,
  UPSTREAM_CLIENT_ERROR: 32_400,
  BUILDER_CODE_MISMATCH: 32_409,
  UPSTREAM_SERVER_ERROR: 32_500,
  UPSTREAM_UNAVAILABLE: 32_502,
  NOT_CONFIGURED: 32_503,
} as const;

export type IGachaApiError = OneKeyLocalError & { code?: number };

export function createGachaApiError(
  message: string,
  code?: number,
): IGachaApiError {
  const err = new OneKeyLocalError(message) as IGachaApiError;
  if (code !== undefined) {
    err.code = code;
  }
  return err;
}

/**
 * True only when the server/proxy deterministically rejected the request before
 * or without accepting an upstream order (safe to clear a newly persisted
 * pending marker). Network errors, timeouts, 32500, and 32502 remain unknown.
 */
export function isDefinitelyNotSubmittedError(error: unknown): boolean {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    return status !== undefined && status >= 400 && status < 500;
  }
  const code = (error as { code?: unknown } | null)?.code;
  return (
    code === GACHA_ERROR_CODES.VALIDATION_FAILED ||
    code === GACHA_ERROR_CODES.UPSTREAM_CLIENT_ERROR ||
    code === GACHA_ERROR_CODES.BUILDER_CODE_MISMATCH ||
    code === GACHA_ERROR_CODES.NOT_CONFIGURED
  );
}

export function proxyUrl(network: IRenaissNetwork) {
  return `/utility/v1/gacha/${network}`;
}

export const renaiss = axios.create({
  timeout: 25_000,
});

renaiss.interceptors.request.use(async (config) => {
  if (!config.url?.startsWith('http')) {
    const endpoints = await getEndpointsMap();
    config.baseURL = endpoints.utility;
  }
  return config;
});

renaiss.interceptors.response.use((response) => {
  const body = response.data as unknown;
  if (
    body &&
    typeof body === 'object' &&
    'code' in body &&
    typeof (body as { code: unknown }).code === 'number'
  ) {
    const envelope = body as {
      code: number;
      message?: unknown;
      data?: unknown;
    };
    if (envelope.code !== 0) {
      const msg =
        typeof envelope.message === 'string' && envelope.message.trim()
          ? envelope.message.trim()
          : `请求失败 (${envelope.code})`;
      return Promise.reject(createGachaApiError(msg, envelope.code));
    }
    response.data = envelope.data;
  }
  return response;
});
