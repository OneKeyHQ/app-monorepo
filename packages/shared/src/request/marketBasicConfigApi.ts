import { isAxiosError } from 'axios';

import { OneKeyServerApiError } from '../errors';

import type { IMarketBasicConfigResponse } from '../../types/marketV2';
import type { AxiosInstance } from 'axios';

const legacyRetryAt = new WeakMap<IMarketBasicConfigResponse, number>();

export function getMarketBasicConfigValidUntil(
  response: IMarketBasicConfigResponse,
) {
  return (
    response.data?.stockTradingHours?.US?.validUntil ??
    legacyRetryAt.get(response)
  );
}

export async function requestMarketBasicConfig({
  client,
  locale,
  timeZone,
  autoHandleError,
}: {
  client: Pick<AxiosInstance, 'get'>;
  locale: string;
  timeZone: string;
  autoHandleError?: boolean;
}): Promise<IMarketBasicConfigResponse> {
  const request = async (queryTimeZone?: string) =>
    (
      await client.get<IMarketBasicConfigResponse>(
        '/utility/v2/market/basic-config',
        {
          params: {
            configVersion: 2,
            ...(queryTimeZone ? { timeZone: queryTimeZone } : {}),
          },
          headers: { 'x-onekey-request-locale': locale },
          ...(autoHandleError === false ? { autoHandleError: false } : {}),
        },
      )
    ).data;

  try {
    const response = await request(timeZone);
    if (response.code !== 422) return response;
  } catch (error) {
    const isBusinessRejection =
      error instanceof OneKeyServerApiError && error.code === 422;
    const isHttpRejection =
      isAxiosError(error) && error.response?.status === 422;
    if (!isBusinessRejection && !isHttpRejection) {
      throw error;
    }
  }

  const response = await request();
  if (response.code !== 0) return response;
  // Keep the common config usable. Hours from the legacy request may use the
  // exchange's time zone. Check server support again on the next minute tick.
  const legacyResponse = {
    ...response,
    data: { ...response.data, stockTradingHours: undefined },
  };
  legacyRetryAt.set(legacyResponse, Date.now() / 1000 + 60);
  return legacyResponse;
}
