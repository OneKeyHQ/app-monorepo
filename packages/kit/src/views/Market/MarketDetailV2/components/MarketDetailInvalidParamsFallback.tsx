import { useCallback, useEffect } from 'react';

import { useIntl } from 'react-intl';

import { Button, Page, SizableText, Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { finishMarketDetailTabBarTransition } from '../../utils/marketDetailNavigation';

export type IMarketDetailInvalidParamsNavigation = {
  canGoBack?: () => boolean;
  goBack?: () => void;
  getParent?: () => unknown;
  navigate?: (screen: ETabMarketRoutes.TabMarket) => void;
};

export function MarketDetailInvalidParamsFallback({
  navigation,
}: {
  navigation: IMarketDetailInvalidParamsNavigation;
}) {
  const intl = useIntl();

  useEffect(() => {
    finishMarketDetailTabBarTransition();
  }, []);

  const handleBack = useCallback(() => {
    let current:
      | {
          canGoBack?: () => boolean;
          goBack?: () => void;
          getParent?: () => unknown;
        }
      | undefined = navigation;
    while (current) {
      if (current.canGoBack?.()) {
        current.goBack?.();
        return;
      }
      current = current.getParent?.() as typeof current;
    }
    navigation.navigate?.(ETabMarketRoutes.TabMarket);
  }, [navigation]);

  return (
    <Page>
      <Page.Header headerShown={false} />
      <Page.Body>
        <Stack
          flex={1}
          alignItems="center"
          justifyContent="center"
          px="$5"
          gap="$3"
          testID="market-detail-invalid-params-fallback"
        >
          <SizableText textAlign="center">
            {intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            })}
          </SizableText>
          <Button
            testID="market-detail-invalid-params-back"
            onPress={handleBack}
          >
            {intl.formatMessage({ id: ETranslations.global_back })}
          </Button>
        </Stack>
      </Page.Body>
    </Page>
  );
}
