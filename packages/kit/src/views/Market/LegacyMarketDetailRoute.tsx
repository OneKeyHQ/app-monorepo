import { useLayoutEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Button,
  Page,
  SizableText,
  Spinner,
  Stack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';
import type { ITabMarketParamList } from '@onekeyhq/shared/src/routes';
import { isMarketXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';

import { MarketDetailV2 } from './MarketDetailV2';
import { getLegacyMarketDetailV2RouteParams } from './utils/legacyMarketNetwork';

type ILegacyMarketDetailRouteProps = IPageScreenProps<
  ITabMarketParamList,
  ETabMarketRoutes.MarketDetail
>;

type ILegacyDetailRequestState =
  | { status: 'pending' }
  | { status: 'success'; data: IMarketTokenDetail; marketTokenId: string }
  | { status: 'error' };

export default function LegacyMarketDetailRoute(
  props: ILegacyMarketDetailRouteProps,
) {
  const intl = useIntl();
  const { navigation, route } = props;
  const marketTokenId = route.params.token;
  const preferredToken = route.params.preferredToken;
  const isUnavailable = isMarketXmrUnavailableOnWeb({
    assetId: marketTokenId,
    networkId: preferredToken?.networkId,
  });
  useLayoutEffect(() => {
    if (isUnavailable) navigation.popTo(ETabMarketRoutes.TabMarket);
  }, [isUnavailable, navigation]);
  const {
    result: legacyDetailResult,
    isLoading,
    run: retry,
  } = usePromiseResult<ILegacyDetailRequestState>(
    async () => {
      if (isUnavailable) return { status: 'pending' };
      try {
        const data =
          await backgroundApiProxy.serviceMarket.fetchMarketTokenDetail(
            marketTokenId,
          );
        return { status: 'success', data, marketTokenId };
      } catch (_error) {
        return { status: 'error' };
      }
    },
    [isUnavailable, marketTokenId],
    {
      initResult: { status: 'pending' },
      watchLoading: true,
      checkIsFocused: false,
    },
  );
  // `usePromiseResult` keeps the previous result while a new token loads;
  // never render (or report) another token's detail under this route.
  const legacyDetail =
    legacyDetailResult.status === 'success' &&
    legacyDetailResult.marketTokenId === marketTokenId
      ? legacyDetailResult.data
      : undefined;
  const v2Route = useMemo(() => {
    if (!legacyDetail) {
      return undefined;
    }
    return {
      ...route,
      name: ETabMarketRoutes.MarketDetailV2,
      params: getLegacyMarketDetailV2RouteParams({
        marketTokenId,
        token: legacyDetail,
        preferredToken,
      }),
    };
  }, [legacyDetail, marketTokenId, preferredToken, route]);

  if (isUnavailable) return null;

  const isError = legacyDetailResult.status === 'error';
  if (isError || !v2Route) {
    return (
      <IOSBootRecoveryMainUIVisibilityProvider visible={isError && !isLoading}>
        <Page>
          <Page.Header />
          <Page.Body>
            {isError ? (
              <Stack
                flex={1}
                alignItems="center"
                justifyContent="center"
                gap="$2"
              >
                <SizableText color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.global_unknown_error_retry_message,
                  })}
                </SizableText>
                <Button
                  testID="legacy-market-detail-retry"
                  size="small"
                  variant="tertiary"
                  loading={isLoading}
                  onPress={() => void retry()}
                >
                  {intl.formatMessage({ id: ETranslations.global_retry })}
                </Button>
              </Stack>
            ) : (
              <Stack flex={1} alignItems="center" justifyContent="center">
                <Spinner size="large" />
              </Stack>
            )}
          </Page.Body>
        </Page>
      </IOSBootRecoveryMainUIVisibilityProvider>
    );
  }

  const v2Props = {
    ...props,
    route: v2Route,
  } as unknown as IPageScreenProps<
    ITabMarketParamList,
    ETabMarketRoutes.MarketDetailV2
  >;

  return <MarketDetailV2 {...v2Props} />;
}
